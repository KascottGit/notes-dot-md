# notes.md

A markdown note-taking app for phone and desktop browsers that keeps every note as a plain `.md` file in your own Google Drive. What it does and how it is built is in [`SPEC.md`](SPEC.md).

Live app: https://kascottgit.github.io/notes-dot-md/

## Docs

Each topic lives in one place:

- **This README:** setting up, developing and deploying.
- [`SPEC.md`](SPEC.md): what the app does and how it is built: overview, stack, milestones, to do, and an index to the details per topic in `docs/spec/`.
- [`docs/tasks/TEMPLATE.md`](docs/tasks/TEMPLATE.md): the one-page plan for a larger feature.
- [`CLAUDE.md`](CLAUDE.md): how to work in this repo (rules, code layout, conventions, testing), with the UI rules in [`.claude/rules/ui.md`](.claude/rules/ui.md). Used by Claude Code.

## Development

### Prerequisites

- Node.js (current LTS) and npm
- A Google Cloud project with an OAuth client ID (see below)

### Google Cloud setup

1. Create a Google Cloud project and enable the **Google Drive API**.
2. Configure the OAuth consent screen as **External**, in testing mode, and add yourself as a test user. Under **Data access**, add the scope `https://www.googleapis.com/auth/drive`. It is a restricted scope, so Google shows an "unverified app" warning at sign-in; that is expected for a personal app in testing mode.
3. Create an OAuth client ID of type **Web application**.
4. Add these authorized JavaScript origins (domain only, no path):
   - `http://localhost:5173`
   - `https://<username>.github.io`
5. Add these authorized redirect URIs (with the path and the trailing slash):
   - `http://localhost:5173/notes-dot-md/`
   - `https://<username>.github.io/notes-dot-md/`
6. Copy `.env.example` to `.env` and set `VITE_GOOGLE_CLIENT_ID`. The client ID is not secret, but `.env` stays out of git.
7. For the deployed site, add the same value as a repository variable: **Settings → Secrets and variables → Actions → Variables → New repository variable**, named `VITE_GOOGLE_CLIENT_ID`. The deploy workflow passes it to the build.

### Commands

```sh
npm install
npm run dev       # dev server at http://localhost:5173/notes-dot-md/
npm run build     # production build to dist/
npm run preview   # serve the production build
npm run check     # svelte-check + tsc
npm run lint      # eslint + prettier --check
npm test          # vitest
npm run harness   # the app on a fake Drive with sample notes, no Google needed
npm run shots     # screenshots of it in harness/shots/ (needs Chromium or Chrome)
```

The app icons are drawn by `scripts/make-icons.py`; how to run it is at the top of that file.

### Deployment

Every push to `main` runs `.github/workflows/deploy.yml`: check, lint, test, build, then deploy to GitHub Pages. Pull requests run the same checks (`ci.yml`) without deploying. One-time setup: in **Settings → Pages**, set **Source** to **GitHub Actions**.

### Connector

`connector/` is the notes.md connector, a Cloudflare Worker that lets Claude read the notes (see "The notes.md connector" in `docs/spec/claude.md`). The same deploy workflow deploys it with `wrangler deploy` when `connector/` or the shared code it imports changed. Its tests and types are part of `npm test` and `npm run check`.

One-time setup:

1. Repository secrets `CLOUDFLARE_API_TOKEN` ("Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`.
2. In the same Google Cloud project, an OAuth client of type **Web application** with the redirect URI `https://notes-dot-md-connector.kascott.workers.dev/callback`.
3. After the first deploy, the Worker secrets, from `connector/` (each command asks for the value; never paste them anywhere else):
   ```sh
   npx wrangler secret put GOOGLE_CLIENT_ID
   npx wrangler secret put GOOGLE_CLIENT_SECRET
   npx wrangler secret put ALLOWED_EMAIL     # the one Google account that may sign in
   npx wrangler secret put CONSENT_SECRET    # 32+ random characters, e.g. from: openssl rand -base64 32
   ```
4. In Claude: **Settings → Connectors → Add custom connector**, URL `https://notes-dot-md-connector.kascott.workers.dev/mcp`.

`MCP_RESOURCE` in `connector/wrangler.toml` must be that same URL.

## License

[MIT](LICENSE)
