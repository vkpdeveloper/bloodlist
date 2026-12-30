import { searchPage } from "./search.ts";
import type { Project } from "./db.ts";

export class GithubError extends Error {
  readonly status: number;
  constructor(
    status: number,
    readonly restricted = false,
  ) {
    super("GitHub request failed");
    this.status = status;
  }
}

async function github<T>(
  path: string,
  token: string,
  signal = AbortSignal.timeout(12000),
): Promise<T> {
  const response = await fetch("https://api.github.com" + path, {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "User-Agent": "bloodlist",
    },
    signal,
    redirect: "error",
  });
  if (!response.ok) {
    const restricted =
      response.status === 403 &&
      (response.headers.has("x-github-sso") ||
        /oauth app access restrictions|saml|organization approval/i.test(
          await response.text(),
        ));
    throw new GithubError(response.status, restricted);
  }
  return response.json();
}

interface Repository {
  id: number;
  name: string;
  private: boolean;
  visibility: string;
  language: string | null;
  fork: boolean;
  description: string | null;
  homepage: string | null;
  owner: { login: string; id: number };
  stargazers_count: number;
  default_branch: string;
  permissions?: { push: boolean };
}

export function website(value: string) {
  if (!value.trim()) return "";
  try {
    const url = new URL(value);
    if (
      ["https:", "http:"].includes(url.protocol) &&
      !url.username &&
      !url.password &&
      url.href.length <= 2048
    )
      return url.href;
  } catch {}
  return "";
}

function metadata(repo: Repository): Project {
  return {
    id: String(repo.id),
    pinned: false,
    owner: repo.owner.login,
    name: repo.name,
    description: Array.from(repo.description || "")
      .slice(0, 240)
      .join(""),
    website: website(repo.homepage || ""),
    stars: String(repo.stargazers_count),
    icon: "https://avatars.githubusercontent.com/u/" + repo.owner.id + "?s=96",
  };
}

type Candidate = Pick<
  Repository,
  "id" | "owner" | "name" | "language" | "fork"
>;

export interface RepoChoice {
  id: string;
  owner: string;
  name: string;
  blood: boolean;
}

async function pages<T>(token: string, path: string, signal?: AbortSignal) {
  const prefix = path + (path.includes("?") ? "&" : "?") + "per_page=100&page=";
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const batch = await github<T[]>(prefix + page, token, signal);
    rows.push(...batch);
    if (batch.length < 100) return rows;
  }
}

function canSubmit(repo: Repository) {
  return (
    repo.visibility === "public" &&
    !repo.private &&
    repo.permissions?.push === true
  );
}

// A public-only OAuth token can omit org repositories from /user/repos even
// when GitHub confirms push access on the organization's own listing.
async function organizationRepos(token: string, connected: boolean) {
  // Large organizations should not block the picker or the URL fallback.
  const signal = AbortSignal.timeout(6000);
  const path = connected
    ? "/user/orgs"
    : "/users/" + (await account(token, signal)).login + "/orgs";
  const orgs = await pages<{ login: string }>(token, path, signal);
  const repos: Repository[] = [];
  let incomplete = false;
  for (let i = 0; i < orgs.length; i += 3) {
    if (signal.aborted) {
      incomplete = true;
      break;
    }
    const batch = await Promise.all(
      orgs.slice(i, i + 3).map(async ({ login }) => {
        try {
          return (
            await pages<Repository>(
              token,
              "/orgs/" + login + "/repos?type=public&sort=pushed",
              signal,
            )
          ).filter(canSubmit);
        } catch (error) {
          if (error instanceof GithubError && error.status === 401) throw error;
          incomplete = true;
          return [];
        }
      }),
    );
    repos.push(...batch.flat());
  }
  return { repos, incomplete };
}

export async function repositories(token: string, connected = false) {
  const [personal, orgs] = await Promise.all([
    pages<Repository>(token, "/user/repos?visibility=public&sort=pushed"),
    organizationRepos(token, connected).catch((error) => {
      if (error instanceof GithubError && error.status === 401) throw error;
      return { repos: [], incomplete: true };
    }),
  ]);
  const eligible = new Map<number, Candidate>();
  for (const repo of [...personal, ...orgs.repos]) {
    if (canSubmit(repo)) eligible.set(repo.id, repo);
  }
  return { repos: [...eligible.values()], incomplete: orgs.incomplete };
}

// GitHub often reports the host language for mixed projects. Search public
// source by owner in batches instead of fetching a recursive tree for every repo.
export async function bloodMatches(token: string, repos: Candidate[]) {
  const owners = [...new Set(repos.map((repo) => repo.owner.login))];
  const eligible = new Set(repos.map((repo) => repo.id));
  const matches = new Set<number>();
  const forkOwners = new Set(
    repos.filter((repo) => repo.fork).map((repo) => repo.owner.login),
  );

  for (let start = 0; start < owners.length; start += 5) {
    const batch = owners.slice(start, start + 5);
    const scope = batch.map((owner) => "user:" + owner).join(" ");
    const filters = ["extension:blood"];
    if (batch.some((owner) => forkOwners.has(owner)))
      filters.push("extension:blood fork:true");
    for (const filter of filters) {
      const q = encodeURIComponent(filter + " " + scope);
      try {
        const result = await github<{
          items: { repository: { id: number } }[];
        }>("/search/code?per_page=100&q=" + q, token);
        for (const item of result.items)
          if (eligible.has(item.repository.id)) matches.add(item.repository.id);
      } catch (error) {
        // Search has a separate rate limit. Keep the repository picker usable.
        if (error instanceof GithubError && error.status === 401) throw error;
        return matches;
      }
    }
  }
  return matches;
}

export function choicePage(
  repos: Candidate[],
  matches: Set<number>,
  page: number,
  query = "",
) {
  const needle = query.toLowerCase();
  const choices = repos.map(
    (repo): RepoChoice => ({
      id: String(repo.id),
      owner: repo.owner.login,
      name: repo.name,
      blood: repo.language?.toLowerCase() === "blood" || matches.has(repo.id),
    }),
  );
  // Sort before slicing so an older Blood project can move onto the first page.
  choices.sort((a, b) => Number(b.blood) - Number(a.blood));
  const { items, ...rest } = searchPage(
    choices,
    page,
    50,
    (r) => !needle || (r.owner + "/" + r.name).toLowerCase().includes(needle),
  );
  return { choices: items, ...rest };
}

export function repositorySlug(value: string) {
  // Only send a validated owner/name to GitHub. Never fetch a pasted URL.
  const match =
    /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([a-z0-9][a-z0-9-]{0,38})\/([a-z0-9_.-]{1,104})\/?(?:[?#].*)?$/i.exec(
      value.trim(),
    );
  if (!match) return null;
  const name = match[2].replace(/\.git$/i, "");
  if (!name || name.length > 100 || name === "." || name === "..") return null;
  return match[1] + "/" + name;
}

export async function repository(token: string, id: string, slug?: string) {
  if (!slug && !/^[1-9]\d{0,14}$/.test(id)) throw new GithubError(404);
  const repo = await github<Repository>(
    slug ? "/repos/" + slug : "/repositories/" + id,
    token,
  );
  if (
    repo.private ||
    repo.visibility !== "public" ||
    (!slug && String(repo.id) !== id)
  )
    throw new GithubError(404);
  if (!canSubmit(repo)) throw new GithubError(403, true);
  return {
    project: metadata(repo),
    ownerId: repo.owner.id,
    branch: repo.default_branch,
  };
}

export function account(token: string, signal?: AbortSignal) {
  return github<{ id: number; login: string }>("/user", token, signal);
}

interface FileEntry {
  path: string;
  size: number;
}

export async function inspectProject(
  token: string,
  project: Project,
  branch: string,
) {
  const repo = project.owner + "/" + project.name;
  const { tree, sha, truncated } = await github<{
    tree: FileEntry[];
    sha: string;
    truncated: boolean;
  }>(
    "/repos/" +
      repo +
      "/git/trees/" +
      encodeURIComponent(branch) +
      "?recursive=1",
    token,
  );
  const image = tree
    .filter(
      (file) =>
        file.size <= 1048576 &&
        /(^|\/)(apple-touch-icon|appicon|icon|logo|favicon)(-\d+)?\.(png|jpe?g|webp)$/i.test(
          file.path,
        ),
    )
    .sort((a, b) => a.path.length - b.path.length)[0];
  return {
    blood: truncated || tree.some((file) => file.path.endsWith(".blood")),
    icon: image
      ? "https://raw.githubusercontent.com/" +
        repo +
        "/" +
        sha +
        "/" +
        image.path.split("/").map(encodeURIComponent).join("/")
      : undefined,
  };
}
