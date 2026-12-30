# Bloodlist

A searchable directory of open source projects built with [Blood](https://blood-lang.org/).

[Blood pages](site/main.blood) use [blood-web](https://github.com/anomalyco/blood-web) to produce HTML for each request. A Node.js function runs the compiled WebAssembly module, handles GitHub OAuth and queries Neon Postgres. The directory and submission flow work without JavaScript. An optional [canvas animation](public/ink.js) scatters the ink on pointer movement or a tap and stops when it settles. It respects reduced motion.

## Local setup

1. Install Bun and run `bun install --frozen-lockfile`.
2. Copy `.env.example` to `.env`. Set `DATABASE_URL` to a pooled Neon connection string. Apply [the schema](db/schema.sql) once in the Neon SQL editor.
3. Register a GitHub OAuth app with the redirect URI `http://localhost:3000/auth/callback`. Put its client ID and secret in `.env`. Generate a private `SESSION_SECRET` with `openssl rand -hex 32`.
4. Run `bun run dev` and open [localhost:3000](http://localhost:3000).

GitHub sign-in requests public data only. The picker lists public repositories you can push to. It puts known directory projects, repositories labeled Blood, and projects found by GitHub code search for `.blood` files first. New or unindexed projects can still be selected from the remaining results, including when GitHub limits searches.

Bloodlist checks the default branch for Blood files, imports the current star count, description and homepage, and lets you edit the description and URL. Star counts reflect the time of submission. Set a positive, unique `pin_order` in Neon to place a project first in either sort order. Search still filters pinned entries.

An uploaded PNG, JPEG or WebP up to 1 MB takes priority. Otherwise Bloodlist looks for a repository icon or logo, tries Google's favicon service with the website hostname, then falls back to the owner's GitHub avatar. Custom and discovered images are stored as 128-pixel WebP files in Postgres.

## Development

Run `bun run check` and `bun test`. The tests run without a live database or GitHub account.

To change a page, edit the files in [site](site) and run `bun run build:site` with Blood 0.0.28, Clang and wasm-ld available on your PATH or in `.tools/`. Restart the dev server after rebuilding. Commit the updated [server/site.wasm](server/site.wasm) alongside its source so deployment can use it directly.

## Vercel

Import the repository as an Other project with the root directory and default build settings. Use Node.js 24 and set the five variables from [the example](.env.example). Set `APP_URL` to the canonical HTTPS origin and register its `/auth/callback` URL in the GitHub OAuth app. Use a fresh session secret for production. Keep secrets out of Git and untrusted previews.

[vercel.json](vercel.json) routes dynamic requests to the function and includes the compiled Blood module. Vercel serves the [public assets](public) directly.
