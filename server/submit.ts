import { session, origin } from "./auth.ts";
import {
  account,
  inspectProject,
  GithubError,
  repositories,
  repository,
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
  try {
    if (request.method === "GET" && !url.searchParams.has("repo")) {
      const n = pageNumber(url.searchParams);
      const { projects, more } = await repositories(token, n);
      return page("Choose a repository", {
        screen: "repos",
        projects,
        previous: n > 1 ? "/submit?page=" + (n - 1) : "",
        next: more ? "/submit?page=" + (n + 1) : "",
      });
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
    const id = String(form?.get("repo") ?? url.searchParams.get("repo") ?? "");
    const { project, ownerId, branch } = await repository(token, id);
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
    if (error.status === 404)
      return page(
        "Repository unavailable",
        {
          screen: "retry",
          message: "Choose a public repository you can push to.",
        },
        404,
      );
    return page(
      "GitHub unavailable",
      { screen: "retry", message: "Please try again in a few minutes." },
      503,
    );
  }
}
