import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { searchPage } from "./search.ts";
import { choicePage, website } from "./github.ts";

process.env.DATABASE_URL ??= "postgres://localhost/bloodlist";
process.env.APP_URL ??= "http://localhost:3000";
process.env.SESSION_SECRET ??=
  "a local test secret that is at least 32 characters";
process.env.GITHUB_CLIENT_ID ??= "test-client";
const { default: app } = await import("../api/index.ts");
const { page } = await import("./pages.ts");
const { normalizeIcon } = await import("./icons.ts");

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

test("all six sponsor spots open one dialog before leaving for X", async () => {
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
    6,
  );
  assert.equal(html.match(/<dialog id="sponsor"/g)?.length, 1);
  assert.equal(html.match(/href="https:\/\/x.com\/vkpdeveloper"/g)?.length, 1);
  assert.match(html, /<dialog [^>]+>.*?Message on X.*?<\/dialog>/s);
});
