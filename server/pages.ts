import { listProjects, type Project } from "./db.ts";
import type { RepoChoice } from "./github.ts";
import { searchPage } from "./search.ts";
import { render } from "./render.ts";

export function page(
  title: string,
  data: {
    screen?: string;
    projects?: Project[];
    choices?: RepoChoice[];
    extraProjects?: Project[];
    extraChoices?: RepoChoice[];
    positions?: string;
    limit?: string;
    query?: string;
    popular?: boolean;
    previous?: string;
    next?: string;
    alternate?: string;
    message?: string;
    connected?: boolean;
    settings?: string;
  },
  status = 200,
) {
  const html = render(
    JSON.stringify({
      title,
      screen: "message",
      projects: [],
      choices: [],
      extraProjects: [],
      extraChoices: [],
      positions: "",
      limit: "",
      query: "",
      popular: false,
      alternate: "",
      previous: "",
      next: "",
      message: "",
      connected: false,
      settings: "",
      ...data,
    }),
  );
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy":
        "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' https://avatars.githubusercontent.com; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function directory(params: URLSearchParams) {
  const query = (params.get("q") || "").trim().slice(0, 100);
  const popular = params.get("sort") === "stars";
  const number = pageNumber(params);
  const all = await listProjects(popular);
  const needle = query.toLowerCase();
  const {
    items: projects,
    extra: extraProjects,
    more,
    positions,
    limit,
  } = searchPage(
    all,
    number,
    24,
    (p) =>
      !needle ||
      (p.owner + "/" + p.name + " " + p.description)
        .toLowerCase()
        .includes(needle),
  );
  function url(n: number, stars = popular) {
    const p = new URLSearchParams();
    if (query) p.set("q", query);
    if (stars) p.set("sort", "stars");
    if (n > 1) p.set("page", String(n));
    return p.size ? "/?" + p + "#projects" : "/#projects";
  }
  return page("Bloodlist | Projects built with Blood", {
    screen: "home",
    projects,
    extraProjects,
    positions,
    limit,
    query,
    popular,
    alternate: url(1, !popular),
    previous: number > 1 ? url(number - 1) : "",
    next: more ? url(number + 1) : "",
  });
}

export function pageNumber(params: URLSearchParams) {
  const n = Number(params.get("page"));
  return Number.isInteger(n) && n > 0 && n <= 10000 ? n : 1;
}
