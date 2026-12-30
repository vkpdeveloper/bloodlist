import { createHash, randomBytes } from "node:crypto";
import { getIronSession } from "iron-session";
import { page } from "./pages.ts";

interface Session {
  pending?: { state: string; verifier: string; expires: number };
  token?: string;
  bloodIds?: number[];
  organizations?: boolean;
}

export const origin = new URL(process.env.APP_URL!).origin;
const callback = origin + "/auth/callback";
const clientId = process.env.GITHUB_CLIENT_ID!;

export const githubSettings =
  "https://github.com/settings/connections/applications/" + clientId;

export function session(request: Request, response: Response) {
  return getIronSession<Session>(request, response, {
    cookieName: "bloodlist",
    password: process.env.SESSION_SECRET!,
    ttl: 3600,
    cookieOptions: {
      secure: origin.startsWith("https:"),
      sameSite: "lax",
      httpOnly: true,
      path: "/",
    },
  });
}

export async function auth(request: Request, url: URL) {
  const response = new Response(null, {
    status: 303,
    headers: {
      Location: "/submit",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  const data = await session(request, response);
  if (url.pathname === "/auth/logout" && request.method === "POST") {
    data.destroy();
    response.headers.set("Location", "/");
    return response;
  }
  if (url.pathname === "/auth/login" && request.method === "GET") {
    const state = randomBytes(32).toString("base64url");
    const verifier = randomBytes(32).toString("base64url");
    data.pending = { state, verifier, expires: Date.now() + 600000 };
    await data.save();
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      state,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    if (url.searchParams.get("orgs") === "1") params.set("scope", "read:org");
    response.headers.set(
      "Location",
      "https://github.com/login/oauth/authorize?" + params,
    );
    return response;
  }
  if (url.pathname !== "/auth/callback" || request.method !== "GET")
    return new Response(null, { status: 404 });
  const code = url.searchParams.get("code");
  if (
    !code ||
    !data.pending ||
    data.pending.expires < Date.now() ||
    data.pending.state !== url.searchParams.get("state")
  ) {
    return page(
      "Sign in again",
      { screen: "login", message: "GitHub sign-in was cancelled or expired." },
      400,
    );
  }
  const result = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: process.env.GITHUB_CLIENT_SECRET!,
      code,
      redirect_uri: callback,
      code_verifier: data.pending.verifier,
    }),
    signal: AbortSignal.timeout(10000),
  });
  const body = await result.json();
  if (!result.ok || typeof body.access_token !== "string") {
    return page(
      "Sign in again",
      {
        screen: "login",
        message: "GitHub could not complete sign-in. Please try again.",
      },
      401,
    );
  }
  delete data.pending;
  delete data.bloodIds;
  data.organizations =
    typeof body.scope === "string" &&
    body.scope.split(/[, ]+/).includes("read:org");
  data.token = body.access_token;
  await data.save();
  return response;
}
