import { session, origin } from "./auth.ts";
import {
  account,
  GithubError,
  repositories,
  repository,
  website,
} from "./github.ts";
import { page, pageNumber } from "./pages.ts";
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
    const form = request.method === "POST" ? await request.formData() : null;
    const id = String(form?.get("repo") ?? url.searchParams.get("repo") ?? "");
    const { project, ownerId } = await repository(token, id);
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
    const user = await account(token);
    const inserted =
      await sql`insert into projects(github_id,owner_id,owner,name,description,website,stars,submitted_by)
 values(${id},${ownerId},${project.owner},${project.name},${description},${website(link) || null},${project.stars},${user.id}) on conflict do nothing returning github_id`;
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
