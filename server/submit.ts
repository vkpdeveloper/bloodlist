import { session, origin, githubSettings } from "./auth.ts";
import {
  account,
  bloodMatches,
  choicePage,
  inspectProject,
  GithubError,
  repositories,
  repository,
  repositorySlug,
  website,
} from "./github.ts";
import { page, pageNumber } from "./pages.ts";
import { maxBytes, normalizeIcon, automaticIcon } from "./icons.ts";
import { sql } from "./db.ts";

export async function submit(request: Request, url: URL) {
  const login = page(
    "Submit a project",
    {
      screen: "login",
      message: "Sign in with GitHub to choose a public repository.",
    },
    request.method === "POST" ? 401 : 200,
  );
  const data = await session(request, login);
  if (!data.token) return login;
  const token = data.token;
  const access = { settings: githubSettings, connected: !!data.organizations };
  const lookup =
    request.method === "GET" ? url.searchParams.get("lookup") : null;
  const retryLookup = (message: string, status: number) =>
    page(
      "Find a repository",
      {
        screen: "lookup",
        message,
        query: lookup?.slice(0, 256) ?? "",
        ...access,
      },
      status,
    );
  try {
    if (
      request.method === "GET" &&
      !url.searchParams.has("repo") &&
      lookup === null
    ) {
      const n = pageNumber(url.searchParams);
      const query = (url.searchParams.get("q") || "").trim().slice(0, 140);
      const { repos, incomplete } = await repositories(token, access.connected);
      // Carry matches between pages so search throttling cannot reorder the list.
      // The GitHub permission check above still runs on every request.
      const cached =
        url.searchParams.has("page") || url.searchParams.has("q")
          ? data.bloodIds
          : undefined;
      let matches: Set<number>;
      if (cached) {
        matches = new Set(cached);
      } else {
        const [found, listed] = await Promise.all([
          bloodMatches(token, repos),
          sql`select github_id from projects where github_id = any(${repos.map((r) => r.id)}::bigint[])`,
        ]);
        for (const row of listed) found.add(Number(row.github_id));
        matches = found;
      }
      const {
        choices,
        more,
        extra: extraChoices,
        positions,
        limit,
      } = choicePage(repos, matches, n, query);
      function pageUrl(number: number) {
        const params = new URLSearchParams({ page: String(number) });
        if (query) params.set("q", query);
        return "/submit?" + params;
      }
      const response = page("Choose a repository", {
        screen: "repos",
        ...access,
        message: incomplete
          ? "Some organizations couldn’t load. Paste a repository URL to check it directly."
          : "",
        choices,
        extraChoices,
        positions,
        limit,
        query,
        previous: n > 1 ? pageUrl(n - 1) : "",
        next: more ? pageUrl(n + 1) : "",
      });
      if (!cached) {
        // Bound the sealed cookie even for large organizations.
        data.bloodIds = matches.size <= 100 ? [...matches] : undefined;
        await data.save();
        for (const cookie of login.headers.getSetCookie())
          response.headers.append("Set-Cookie", cookie);
      }
      return response;
    }
    if (Number(request.headers.get("content-length")) > maxBytes + 65536)
      return page(
        "Icon too large",
        { screen: "retry", message: "Please choose an image under 1 MB." },
        413,
      );
    const form =
      request.method === "POST"
        ? await request.formData().catch(() => null)
        : null;
    if (request.method === "POST" && !form)
      return new Response(null, { status: 400 });
    const slug = lookup === null ? undefined : repositorySlug(lookup);
    if (slug === null)
      return retryLookup(
        "Enter a GitHub repository URL or owner/repository.",
        422,
      );
    const { project, ownerId, branch } = await repository(
      token,
      String(form?.get("repo") ?? url.searchParams.get("repo") ?? ""),
      slug,
    );
    const id = project.id;
    const edit = (message = "", status = 200) =>
      page(
        "Submit project",
        { screen: "edit", projects: [project], message },
        status,
      );
    if (!form) return edit();
    const link = String(form.get("website") || "").trim();
    const description = String(form.get("description") || "").trim();
    project.description = description;
    project.website = link;
    if (
      !description ||
      Array.from(description).length > 240 ||
      description.includes("\0")
    )
      return edit("Add a description of up to 240 characters.", 422);
    if (link && !website(link))
      return edit("Enter an HTTP or HTTPS website URL.", 422);
    const upload = form.get("icon");
    const custom = upload instanceof File && upload.size > 0;
    if (custom && upload.size > maxBytes)
      return edit("Choose an image under 1 MB.", 422);
    const image = custom
      ? await normalizeIcon(Buffer.from(await upload.arrayBuffer()))
      : null;
    if (custom && !image)
      return edit("Choose a valid PNG, JPEG or WebP image.", 422);
    const [user, info] = await Promise.all([
      account(token),
      inspectProject(token, project, branch),
    ]);
    if (!info.blood)
      return edit("We couldn’t find a .blood file on the default branch.", 422);
    const icon = image ?? (await automaticIcon(website(link), info.icon));
    const inserted =
      await sql`insert into projects(github_id,owner_id,owner,name,description,website,stars,submitted_by,icon)
 values(${id},${ownerId},${project.owner},${project.name},${description},${website(link) || null},${project.stars},${user.id},decode(${icon},'base64')) on conflict do nothing returning github_id`;
    if (!inserted.length)
      return edit("This repository is already listed.", 409);
    return Response.redirect(origin + "/?sort=new#projects", 303);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    if (error.status === 401) {
      data.destroy();
      return login;
    }
    if (error.restricted)
      return retryLookup(
        "GitHub couldn’t confirm push access. Check your repository role and organization access.",
        403,
      );
    if (error.status === 404)
      return retryLookup(
        "Repository unavailable. Check the URL and make sure the repository is public.",
        404,
      );
    return page(
      "GitHub unavailable",
      { screen: "retry", message: "Please try again in a few minutes." },
      503,
    );
  }
}
