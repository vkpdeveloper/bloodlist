import { sql } from "./db.ts";

// The app's own credentials get a higher rate limit than anonymous requests,
// and repository IDs keep working after a rename or transfer.
export async function fetchStars(ids: string[]) {
  const authorization =
    "Basic " +
    btoa(process.env.GITHUB_CLIENT_ID + ":" + process.env.GITHUB_CLIENT_SECRET);
  const found: { id: string; stars: number }[] = [];
  for (let i = 0; i < ids.length; i += 10) {
    await Promise.all(
      ids.slice(i, i + 10).map(async (id) => {
        try {
          const response = await fetch(
            "https://api.github.com/repositories/" + id,
            {
              headers: {
                Authorization: authorization,
                Accept: "application/vnd.github+json",
                "User-Agent": "bloodlist",
              },
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!response.ok) return;
          const repo: { stargazers_count: number } = await response.json();
          found.push({ id, stars: repo.stargazers_count });
        } catch {
          /* Keep the last known count and try again tomorrow. */
        }
      }),
    );
  }
  return found;
}

// Vercel Cron sends CRON_SECRET as a bearer token. See vercel.json.
export async function refreshStars(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== "Bearer " + secret)
    return new Response(null, { status: 401 });
  const projects = await sql`select github_id::text as id from projects`;
  const found = await fetchStars(projects.map((p) => p.id));
  const updated = await sql`
    update projects set stars = fresh.stars
    from unnest(${found.map((r) => r.id)}::bigint[], ${found.map((r) => r.stars)}::integer[]) as fresh(id, stars)
    where projects.github_id = fresh.id and projects.stars <> fresh.stars
    returning projects.github_id
  `;
  const result = {
    projects: projects.length,
    checked: found.length,
    updated: updated.length,
  };
  console.log("Star refresh", result);
  // A failed status makes a GitHub outage visible in Vercel's cron logs.
  return Response.json(result, {
    status: projects.length && !found.length ? 502 : 200,
    headers: { "Cache-Control": "no-store" },
  });
}
