import { neon } from "@neondatabase/serverless";

export const sql = neon(process.env.DATABASE_URL!);

export interface Project {
  id: string;
  owner: string;
  name: string;
  description: string;
  website: string;
  stars: string;
  pinned: boolean;
  icon: string;
}

export async function listProjects(popular: boolean) {
  const rows = await sql`
    select github_id::text as id, owner, name, description, coalesce(website, '') as website,
      pin_order is not null as pinned,
      stars::text as stars, case when icon is null
        then 'https://avatars.githubusercontent.com/u/' || owner_id || '?s=96'
        else '/icons/' || github_id end as icon
    from projects
    order by pin_order nulls last, case when ${popular} then projects.stars end desc, created_at desc, github_id
  `;
  return rows as Project[];
}
