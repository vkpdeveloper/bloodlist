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

export async function repositories(token: string, n: number) {
  const params = new URLSearchParams({
    visibility: "public",
    sort: "pushed",
    per_page: "50",
    page: String(n),
  });
  const repos = await github<Repository[]>("/user/repos?" + params, token);
  return {
    projects: repos
      .filter((r) => !r.private && r.permissions?.push)
      .map(metadata),
    more: repos.length === 50,
  };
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
