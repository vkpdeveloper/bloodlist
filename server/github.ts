import type { Project } from "./db.ts";

export class GithubError extends Error {
  readonly status: number;
  constructor(status: number) {
    super("GitHub request failed");
    this.status = status;
  }
}

async function github<T>(path: string, token: string): Promise<T> {
  const response = await fetch("https://api.github.com" + path, {
    headers: {
      Authorization: "Bearer " + token,
      Accept: "application/vnd.github+json",
      "User-Agent": "bloodlist",
    },
    signal: AbortSignal.timeout(12000),
    redirect: "error",
  });
  if (!response.ok) throw new GithubError(response.status);
  return response.json();
}

interface Repository {
  id: number;
  name: string;
  private: boolean;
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

export async function repositories(token: string) {
  const eligible = new Map<number, Candidate>();
  for (let page = 1; ; page++) {
    const repos = await github<Repository[]>(
      "/user/repos?visibility=public&sort=pushed&per_page=100&page=" + page,
      token,
    );
    for (const repo of repos) {
      if (!repo.private && repo.permissions?.push) eligible.set(repo.id, repo);
    }
    if (repos.length < 100) break;
  }
  return [...eligible.values()];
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
  const choices = repos
    .filter(
      (repo) =>
        !needle ||
        (repo.owner.login + "/" + repo.name).toLowerCase().includes(needle),
    )
    .map(
      (repo): RepoChoice => ({
        id: String(repo.id),
        owner: repo.owner.login,
        name: repo.name,
        blood: repo.language?.toLowerCase() === "blood" || matches.has(repo.id),
      }),
    );
  // Sort before slicing so an older Blood project can move onto the first page.
  choices.sort((a, b) => Number(b.blood) - Number(a.blood));
  const end = page * 50;
  return { choices: choices.slice(end - 50, end), more: choices.length > end };
}

export async function repository(token: string, id: string) {
  if (!/^[1-9]\d{0,14}$/.test(id)) throw new GithubError(404);
  const repo = await github<Repository>("/repositories/" + id, token);
  if (repo.private || !repo.permissions?.push || String(repo.id) !== id)
    throw new GithubError(404);
  return {
    project: metadata(repo),
    ownerId: repo.owner.id,
    branch: repo.default_branch,
  };
}

export function account(token: string) {
  return github<{ id: number }>("/user", token);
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
