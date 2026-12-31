[![Bloodlist. Built with Blood? List your project.](docs/bloodlist.webp)](https://bloodlist.vercel.app/submit)

<h1 align="center">Bloodlist</h1>

<p align="center">
  An open source directory of projects built with <a href="https://blood-lang.org/">Blood</a>.<br>
  The directory is written in Blood, too. <a href="https://bloodlist.vercel.app/?q=bloodlist#projects">It lists itself.</a>
</p>

<p align="center">
  <strong><a href="https://bloodlist.vercel.app/">Browse Bloodlist</a></strong> ·
  <strong><a href="https://bloodlist.vercel.app/submit">List your project</a></strong> ·
  <strong><a href="https://blood-lang.org/">blood-lang.org ↗</a></strong>
</p>

## Explore the directory

See [what’s new](https://bloodlist.vercel.app/#projects) or [sort by GitHub stars](https://bloodlist.vercel.app/?sort=stars#projects). Try a search in the live directory.

[**Music**](https://bloodlist.vercel.app/?q=music#projects) · [**Web**](https://bloodlist.vercel.app/?q=web#projects) · [**Terminal**](https://bloodlist.vercel.app/?q=terminal#projects) · [**Desktop**](https://bloodlist.vercel.app/?q=desktop#projects) · [**GPU**](https://bloodlist.vercel.app/?q=gpu#projects)

## List your project

1. [Sign in with GitHub](https://bloodlist.vercel.app/submit) and pick a public repository you can push to.
2. Check the description, add a website if you have one, and choose an icon or let Bloodlist find one.
3. Select **Submit project**. Bloodlist checks the default branch for a `.blood` file and adds your project to [Newest](https://bloodlist.vercel.app/#projects).

<details>
<summary><strong>GitHub says my project is TypeScript. Can I still list it?</strong></summary>

Yes. The picker puts known projects, repositories labeled Blood, and matches from GitHub’s `.blood` code search first. Look for the red drop on the GitHub icon. If GitHub hasn’t indexed your files yet or limits searches, you can still pick your repository further down the list.

</details>

<details>
<summary><strong>My organization’s repository is missing. How do I list it?</strong></summary>

Paste the GitHub URL into the [repository picker](https://bloodlist.vercel.app/submit) and select **Look up**. The repository must be public and GitHub must confirm that you can push to it.

Bloodlist checks public organization memberships automatically. For private memberships, open **Missing a repo?** and select **Connect organizations** to grant read-only access to organization and team memberships (`read:org`). If your organization restricts OAuth apps, use the GitHub access link there to request approval from an owner.

</details>

<details>
<summary><strong>What does Bloodlist import?</strong></summary>

By default, GitHub sign-in requests public data only. Bloodlist imports the repository description, homepage, and star count. You can edit the description and website before submitting. Star counts update once a day.

Upload a PNG, JPEG, or WebP up to 1 MB to use your own icon. Otherwise Bloodlist tries a logo in the repository, then the website’s favicon via Google, then the owner’s GitHub avatar. It stores uploaded and discovered icons as 128-pixel WebP images in Postgres.

</details>

## Built with Blood

Inspired by the [official Blood website](https://blood-lang.org/) and [its source](https://github.com/anomalyco/blood/tree/dev/site), Bloodlist renders each page on the server with [blood-web](https://github.com/anomalyco/blood-web).

<details>
<summary><strong>See the Blood code that renders this directory</strong></summary>

```blood
fn directory(mut v: web.View<()>, page: Page) {
    hero(mut v)
    controls(mut v, page)
    v.div(class: "directory") { v =>
        v.div(class: "results") { v => results(mut v, page) }
        v.aside(class: "sponsors", label: "Sponsorships") { v =>
            sponsor_slots(mut v)
            sponsor_slots(mut v)
        }
    }
    sponsor_dialog(mut v)
}
```

The [Node.js function](api/index.ts) handles GitHub OAuth and reads projects from [Neon Postgres](server/db.ts). It [runs the compiled WebAssembly module](server/render.ts) to turn [Blood views](site/directory.blood) into [complete HTML pages](site/main.blood).

Search and submission work without JavaScript. On the [homepage](https://bloodlist.vercel.app/), move your pointer over the red ink or tap it to scatter the dots. The [animation](public/ink.js) stops when the ink settles and respects reduced motion.

</details>

<details>
<summary><strong>Run Bloodlist locally</strong></summary>

```sh
git clone https://github.com/vkpdeveloper/bloodlist.git
cd bloodlist
bun install --frozen-lockfile
cp .env.example .env
openssl rand -hex 32
```

1. Use the generated value for `SESSION_SECRET` in `.env`. Keep it private.
2. Set `DATABASE_URL` to a pooled Neon connection string and run [the schema](db/schema.sql) once in the Neon SQL editor.
3. Register a GitHub OAuth app with the callback URL `http://localhost:3000/auth/callback`. Set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `.env`. Keep `APP_URL=http://localhost:3000`.
4. Run `bun run dev` and open [localhost:3000](http://localhost:3000).

To pin a project above both sort orders, give it a unique positive `pin_order` in Neon. Search filters pinned projects too.

</details>

<details>
<summary><strong>Edit the Blood pages and run tests</strong></summary>

The repository includes [the compiled renderer](server/site.wasm). To change the [page source](site), install Blood 0.0.28, Clang, and `wasm-ld` on your `PATH` or in `.tools/`.

```sh
bun run build:site
bun run check
bun test
```

Restart the dev server after rebuilding. Commit the updated `server/site.wasm` with the source changes. The tests run without a live database or GitHub account.

</details>

<details>
<summary><strong>Deploy to Vercel</strong></summary>

Import the repository with the **Other** framework preset, the repository root, default build settings, and Node.js 24. Set all six [environment variables](.env.example). Use the canonical HTTPS origin for `APP_URL` and register its `/auth/callback` URL in the GitHub OAuth app. Generate fresh production values for `SESSION_SECRET` and `CRON_SECRET`, and keep secrets out of Git and untrusted previews.

[Vercel’s configuration](vercel.json) routes dynamic requests to the function and includes the compiled Blood module. Vercel serves the [public assets](public) directly. A daily cron job calls `/cron/stars` with `CRON_SECRET` to update star counts.

</details>
