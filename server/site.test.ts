import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { searchPage } from "./search.ts";
import { choicePage, website, repositorySlug, repositories } from "./github.ts";

process.env.DATABASE_URL ??= "postgres://localhost/bloodlist";
process.env.APP_URL ??= "http://localhost:3000";
process.env.SESSION_SECRET ??=
  "a local test secret that is at least 32 characters";
process.env.GITHUB_CLIENT_ID ??= "test-client";
const { default: app } = await import("../api/index.ts");
const { session } = await import("./auth.ts");
const { page } = await import("./pages.ts");
const { normalizeIcon } = await import("./icons.ts");
const { fetchStars } = await import("./stars.ts");

test("Blood escapes project text and search input, including output larger than the initial buffer", async () => {
  const project = {
    id: "1",
    pinned: false,
    owner: "alice",
    name: "example",
    description: "<script>".repeat(30),
    website: "https://example.org/",
    icon: "/icons/1",
    stars: "3",
  };
  const html = await page("Directory", {
    screen: "home",
    projects: Array(50).fill(project),
    query: '"><script>',
  }).text();
  assert.ok(html.length > 65536);
  assert.equal(html.match(/<article>/g)?.length, 50);
  assert.ok(!html.includes("<script>"));
  assert.match(html, /&lt;script&gt;/);
});

test("Newest comes first by default and search preserves Most stars when selected", async () => {
  const home = { screen: "home", query: "music" } as const;
  const newest = await page("Directory", {
    ...home,
    alternate: "/?q=music&sort=stars#projects",
  }).text();
  assert.match(newest, /<span>Newest<\/span><a [^>]+>Most stars<\/a>/);
  assert.doesNotMatch(newest, /name="sort"/);

  const stars = await page("Directory", {
    ...home,
    popular: true,
    alternate: "/?q=music#projects",
  }).text();
  assert.match(stars, /<a [^>]+>Newest<\/a><span>Most stars<\/span>/);
  assert.match(stars, /name="sort" value="stars"/);
  assert.ok(stars.includes('href="/?sort=stars#projects"'));
});

test("pinned projects appear once above ordinary search results", async () => {
  const entries = ["earbleed", "bloodlist", "example"].map((name, index) => ({
    id: String(index + 1),
    name,
    pinned: index < 2,
    owner: "alice",
    description: "A project",
    website: "",
    stars: "0",
    icon: "/favicon.png",
  }));
  const html = await page("Directory", {
    screen: "home",
    projects: entries,
  }).text();
  assert.equal(html.match(/<article>/g)?.length, 3);
  const featured =
    html.match(/<section class="pinned".*?<\/section>/s)?.[0] || "";
  assert.match(featured, /earbleed.*bloodlist/s);
  assert.doesNotMatch(featured, /example/);
});

test("only VMBridge is labelled as the maker's own project", async () => {
  const projects = ["earbleed", "vmbridge"].map((name, index) => ({
    id: String(index + 1),
    name,
    pinned: true,
    owner: "vkpdeveloper",
    description: "A project",
    website: "",
    stars: "0",
    icon: "/favicon.png",
  }));
  const html = await page("Directory", { screen: "home", projects }).text();
  const [, earbleed, vmbridge] = html.split("<article>");
  assert.doesNotMatch(earbleed, /From the maker/);
  assert.match(vmbridge, /From the maker/);
});

test("a rejected OAuth state cannot establish a session", async () => {
  const response = await app.fetch(new Request("http://localhost/auth/login"));
  const cookie = response.headers.get("set-cookie")!.split(";")[0];
  const location = new URL(response.headers.get("location")!);
  assert.equal(location.searchParams.get("code_challenge_method"), "S256");
  assert.equal(location.searchParams.has("scope"), false);
  const callback = await app.fetch(
    new Request("http://localhost/auth/callback?state=wrong&code=test", {
      headers: { cookie },
    }),
  );
  assert.equal(callback.status, 400);
  assert.equal(callback.headers.has("set-cookie"), false);
});

test("submission requires both a same-origin POST and a session", async () => {
  for (const [origin, status] of [
    ["https://example.org", 403],
    [new URL(process.env.APP_URL!).origin, 401],
  ] as const) {
    const response = await app.fetch(
      new Request("http://localhost/submit", {
        method: "POST",
        headers: { origin },
      }),
    );
    assert.equal(response.status, status);
  }
});

test("only HTTP and HTTPS links without credentials are accepted", () => {
  for (const link of [
    "javascript:alert(1)",
    "data:text/html,hello",
    "//example.org",
    "https://a:b@example.org",
  ])
    assert.equal(website(link), "");
  assert.equal(website("https://example.org"), "https://example.org/");
});

test("icon uploads are decoded and re-encoded as WebP", async () => {
  assert.equal(await normalizeIcon(Buffer.from("<svg/>")), null);
  assert.equal(await normalizeIcon(Buffer.from([255, 216, 255])), null);
  const icon = await normalizeIcon(readFileSync("public/drop.png"));
  assert.ok(icon);
  assert.equal(Buffer.from(icon, "base64").toString("ascii", 8, 12), "WEBP");
});

test("mixed-language and native Blood repos sort first across pages and get a combined mark", async () => {
  const repos = Array.from({ length: 52 }, (_, index) => ({
    id: index + 1,
    owner: { login: "alice", id: 1 },
    name: "project-" + (index + 1),
    language: index === 51 ? "Blood" : "TypeScript",
    fork: false,
  }));
  const matches = new Set([51]);
  const first = choicePage(repos, matches, 1);
  const second = choicePage(repos, matches, 2);
  assert.deepEqual(
    first.choices.slice(0, 3).map((r) => r.id),
    ["51", "52", "1"],
  );
  assert.deepEqual(
    second.choices.map((r) => r.id),
    ["49", "50"],
  );
  assert.ok(first.more && !second.more);
  const filtered = choicePage(repos, matches, 1, "ALICE/PROJECT-5");
  assert.deepEqual(
    filtered.choices.map((r) => r.id),
    ["51", "52", "5", "50"],
  );
  assert.equal(filtered.more, false);
  const html = await page("Choose a repository", {
    screen: "repos",
    choices: first.choices,
  }).text();
  assert.equal(html.match(/class="blood-repo"/g)?.length, 2);
  assert.equal(html.match(/class="github"/g)?.length, 50);
  assert.match(
    html,
    /class="blood-repo"[^>]*><svg class="github".*?<svg class="drop"/s,
  );
});

test("live search can restore the complete sorted list from a filtered page", async () => {
  const rows = [
    "alpha",
    "second",
    "third",
    "atlas",
    "omega",
    "delta",
    "last",
    "beta",
  ];
  const { items, extra, positions, limit, more } = searchPage(
    rows,
    2,
    2,
    (name) => name.includes("a"),
  );
  assert.deepEqual(items, ["omega", "delta"]);
  assert.equal(more, true);
  assert.equal(limit, "2");
  const restored = [...extra];
  positions
    .split(",")
    .forEach((index, i) => restored.splice(Number(index), 0, items[i]));
  assert.deepEqual(restored, rows);

  const choices = rows.map((name, i) => ({
    id: String(i + 1),
    owner: "alice",
    name,
    blood: false,
  }));
  const html = await page("Choose a repository", {
    screen: "repos",
    choices: choices.slice(4, 6),
    extraChoices: choices.filter((r) => extra.includes(r.name)),
    positions,
    limit,
    query: "a",
  }).text();
  const [visible, template] = html.split('<template id="more-results">');
  assert.match(visible, /src="\/search.js"/);
  assert.match(visible, /data-positions="4,5"/);
  assert.doesNotMatch(visible, /alice\/alpha/);
  assert.match(template, /alice\/alpha/);
  assert.doesNotMatch(template, /alice\/omega/);
});

test("repository search keeps the query, offers a reset, and shows an empty result", async () => {
  const html = await page("Choose a repository", {
    screen: "repos",
    query: "missing-repo",
  }).text();
  assert.match(html, /<form [^>]*action="\/submit"[^>]*role="search"/);
  assert.match(
    html,
    /<input [^>]*type="search"[^>]*name="q"[^>]*value="missing-repo"/,
  );
  assert.match(html, /No repositories match your search/);
  assert.match(html, /<a [^>]*aria-label="Clear search"[^>]*href="\/submit"/);
});

test("sponsor cards use referral links and open slots share the contact dialog", async () => {
  const projects = Array.from({ length: 8 }, (_, i) => ({
    id: String(i + 1),
    pinned: i < 2,
    owner: "alice",
    name: "project-" + i,
    description: "A project",
    website: "",
    stars: "0",
    icon: "/favicon.png",
  }));
  const html = await page("Directory", { screen: "home", projects }).text();
  const groups = html.split('<aside class="sponsor-slots"');
  assert.deepEqual(
    groups.map((section) => section.match(/<article>/g)?.length),
    [2, 5, 1],
  );
  assert.equal(
    html.match(/commandfor="sponsor" command="show-modal"/g)?.length,
    2,
  );
  const cards = [...html.matchAll(/<a class="sponsor-card"[^>]*>.*?<\/a>/g)];
  const sponsors = [
    [
      "Heedeo",
      "heedeo",
      "https://heedeo.com/?utm_source=bloodlist&amp;utm_medium=sponsor",
    ],
    ["InstaBox", "instabox", "https://go.instabox.sh/vaibhav-pathak"],
    ["ComputeSDK", "computesdk", "https://computesdk.com/?ref=bloodlist"],
    ["Context.dev", "context", "https://context.dev/?ref=bloodlist"],
  ];
  assert.equal(cards.length, sponsors.length);
  for (const [i, [name, icon, url]] of sponsors.entries()) {
    const link = cards[i][0];
    assert.ok(link.includes('href="' + url + '"'));
    assert.ok(
      link.includes('src="/' + icon + '.png"') && link.endsWith(name + "</a>"),
    );
    assert.match(link, /rel="sponsored noopener noreferrer"/);
    assert.ok(readFileSync("public/" + icon + ".png").length);
  }
  assert.equal(html.match(/<dialog id="sponsor"/g)?.length, 1);
  assert.equal(html.match(/href="https:\/\/x.com\/vkpdeveloper"/g)?.length, 1);
  assert.match(html, /<dialog [^>]+>.*?Message on X.*?<\/dialog>/s);
});

test("star refresh needs the cron secret and skips repositories GitHub cannot return", async () => {
  const original = globalThis.fetch;
  const secret = process.env.CRON_SECRET;
  let requests = 0;
  globalThis.fetch = async (input) => {
    requests++;
    const id = Number(new URL(String(input)).pathname.split("/").pop());
    if (id === 2) return new Response(null, { status: 404 });
    if (id === 3) throw new TypeError("network error");
    return Response.json({ stargazers_count: id * 10 });
  };
  try {
    const refresh = (authorization: string) =>
      app.fetch(
        new Request("http://localhost/cron/stars", {
          headers: { authorization },
        }),
      );
    delete process.env.CRON_SECRET;
    assert.equal((await refresh("Bearer undefined")).status, 401);
    process.env.CRON_SECRET = "right";
    assert.equal((await refresh("Bearer wrong")).status, 401);
    assert.equal(requests, 0);

    const ids = Array.from({ length: 12 }, (_, i) => String(i + 1));
    const found = new Map(
      (await fetchStars(ids)).map(({ id, stars }) => [id, stars]),
    );
    assert.equal(found.size, 10);
    assert.equal(found.get("12"), 120);
    assert.ok(!found.has("2") && !found.has("3"));
  } finally {
    globalThis.fetch = original;
    if (secret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = secret;
  }
});

test("organization access is opt-in and asks only for read:org", async () => {
  const response = await app.fetch(
    new Request("http://localhost/auth/login?orgs=1"),
  );
  assert.equal(
    new URL(response.headers.get("location")!).searchParams.get("scope"),
    "read:org",
  );
});

test("repository lookup accepts GitHub URLs or slugs and rejects other destinations", () => {
  for (const value of [
    "acme/tool",
    "https://github.com/acme/tool.git",
    "github.com/acme/tool/?tab=readme",
    " https://www.github.com/acme/tool#source ",
  ]) {
    assert.equal(repositorySlug(value), "acme/tool");
  }
  for (const value of [
    "https://github.com.evil.test/acme/tool",
    "https://github.com@evil.test/acme/tool",
    "acme/..",
    "acme/%2Ffoo",
    "acme/project/tree/main",
    "file:///acme/project",
    "https://github.com/acme",
    "1234",
  ]) {
    assert.equal(repositorySlug(value), null);
  }
});

test("organization discovery merges pages, deduplicates and keeps public pushable repos if one org is blocked", async () => {
  const original = globalThis.fetch;
  const repo = {
    id: 1,
    name: "editor",
    owner: { login: "team", id: 9 },
    private: false,
    visibility: "public",
    permissions: { push: true },
  };
  const paths: string[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    paths.push(url.pathname);
    switch (url.pathname) {
      case "/user":
        return Response.json({ login: "alice" });
      case "/user/repos":
        return Response.json([repo]);
      case "/users/alice/orgs":
      case "/user/orgs":
        return Response.json([{ login: "team" }, { login: "blocked" }]);
      case "/orgs/blocked/repos":
        return new Response(null, { status: 403 });
      case "/orgs/team/repos":
        if (url.searchParams.get("page") === "1")
          return Response.json(Array(100).fill(repo));
        return Response.json([
          { ...repo, id: 2 },
          { ...repo, id: 3, permissions: { push: false } },
          { ...repo, id: 4, private: true },
          { ...repo, id: 5, visibility: "internal" },
          { ...repo, id: 6, permissions: undefined },
        ]);
      default:
        throw new Error("Unexpected request");
    }
  };
  try {
    for (const connected of [false, true]) {
      paths.length = 0;
      const result = await repositories("test", connected);
      assert.deepEqual(
        result.repos.map((r) => r.id),
        [1, 2],
      );
      assert.equal(result.incomplete, true);
      assert.ok(paths.includes(connected ? "/user/orgs" : "/users/alice/orgs"));
    }
  } finally {
    globalThis.fetch = original;
  }
});

test("pasted organization URLs open the editor and submission checks push access again", async () => {
  const original = globalThis.fetch;
  const origin = new URL(process.env.APP_URL!).origin;
  const login = new Response();
  const data = await session(new Request(origin), login);
  data.token = "test";
  await data.save();
  const cookie = login.headers.get("set-cookie")!.split(";")[0];
  const repo = {
    id: 17,
    name: "demo",
    owner: { id: 2, login: "acme" },
    private: false,
    visibility: "public",
    permissions: { push: true },
    description: "Example",
    homepage: "",
    stargazers_count: 2,
    default_branch: "main",
  };
  globalThis.fetch = async (input) => {
    const { pathname } = new URL(String(input));
    if (pathname === "/repos/acme/demo") return Response.json(repo);
    if (pathname === "/repositories/17")
      return Response.json({ ...repo, permissions: { push: false } });
    if (pathname === "/repos/acme/locked")
      return new Response(null, {
        status: 403,
        headers: { "x-github-sso": "required" },
      });
    if (pathname === "/repos/acme/private")
      return Response.json({ ...repo, private: true, visibility: "private" });
    throw new Error("Unexpected request");
  };
  try {
    const lookup = (name: string) =>
      app.fetch(
        new Request(origin + "/submit?lookup=https://github.com/acme/" + name, {
          headers: { cookie },
        }),
      );
    const response = await lookup("demo");
    assert.equal(response.status, 200);
    assert.match(await response.text(), /name="repo" value="17"/);
    const denied = await app.fetch(
      new Request(origin + "/submit", {
        method: "POST",
        headers: { origin, cookie },
        body: new URLSearchParams({ repo: "17", description: "test" }),
      }),
    );
    assert.equal(denied.status, 403);
    assert.match(await denied.text(), /request access on GitHub/);
    assert.equal((await lookup("private")).status, 404);
    assert.equal((await lookup("locked")).status, 403);
  } finally {
    globalThis.fetch = original;
  }
});
