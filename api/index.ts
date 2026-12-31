import { auth, origin } from "../server/auth.ts";
import { serveIcon } from "../server/icons.ts";
import { refreshStars } from "../server/stars.ts";
import { submit } from "../server/submit.ts";
import { directory, page } from "../server/pages.ts";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (request.method === "POST" && request.headers.get("origin") !== origin)
        return new Response(null, { status: 403 });
      if (!["GET", "POST", "HEAD"].includes(request.method))
        return new Response(null, { status: 405 });
      if (url.pathname.startsWith("/auth/")) return await auth(request, url);
      if (url.pathname === "/submit" && request.method !== "HEAD")
        return await submit(request, url);
      if (url.pathname === "/cron/stars" && request.method === "GET")
        return await refreshStars(request);
      const icon = url.pathname.match(/^\/icons\/(\d{1,15})$/);
      if (icon) return await serveIcon(icon[1]);
      if (url.pathname === "/") return await directory(url.searchParams);
      return page(
        "Page not found",
        { message: "This page does not exist." },
        404,
      );
    } catch (error) {
      console.error(error instanceof Error ? error.name : "Request failed");
      return page(
        "Something went wrong",
        { message: "Please try again in a moment." },
        500,
      );
    }
  },
};
