# Connector step 4: setup and deploy docs

<!-- M10 step 4 from docs/spec/claude.md "The notes.md connector". Approve, then build in a fresh session (Sonnet is enough: docs only). -->

**Goal:** someone with this repository, a Google account and a Cloudflare account can set up, deploy, add and look after the notes.md connector from `README.md` alone, without reading the code or the spec. This is the owner setting it up again or someone running their own copy.

**Read:** `README.md` "Connector"; `docs/spec/claude.md` "The notes.md connector (M10)" (**Hosting**, **Auth**); `connector/wrangler.toml`; the `connector` job in `.github/workflows/deploy.yml`; in `connector/src/auth.ts` the names of the secrets and the redirect addresses it accepts.

**Touches:** `README.md` ("Connector" only); `docs/spec/claude.md` (step 4 marked done, and the line on `README.md` if needed); `SPEC.md` (M10 ticked only once steps 2 and 3 are checked by hand). No code, no `wrangler.toml` changes.

**Decisions:**

1. **One section, in setup order.** "Connector" in `README.md` stays the one place for the setup (CLAUDE.md: each topic in one file). The spec keeps the why; the README has the steps. No new docs file.
2. **Written for this deployment, with what to change for another one.** The steps use the real names (`notes-dot-md-connector`, `kascott.workers.dev`). A short list says what someone running their own copy changes: the worker URL in `MCP_RESOURCE` and the Google redirect URI, the KV namespace id in `wrangler.toml`, and their own secrets.
3. **The steps** (each a short numbered item, as now):
   1. A Cloudflare account and its `workers.dev` subdomain.
   2. The KV namespace: `npx wrangler kv namespace create OAUTH_KV`, and its id in `wrangler.toml`.
   3. The repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` (as now).
   4. Google Cloud: the Web application OAuth client and its redirect URI (as now); the scopes on the consent screen (`drive`, `openid`, `email`); and the app set to **In production**, with a note that sign-in then shows the "unverified app" warning, which is expected for this personal app.
   5. The first deploy (a push to `main`, or `npx wrangler deploy` from `connector/`), then the Worker secrets (as now).
   6. Adding the connector in Claude, and that it then works in claude.ai, the desktop app and the iPhone app. The first use shows the consent page, then Google sign-in with the allowed account.
4. **Looking after it**, a short list after the steps:
   - Deploys happen by themselves from `main` when `connector/` or the shared code changes (the paths in `deploy.yml`).
   - Logs: `npx wrangler tail` from `connector/` shows tool names, status and error kinds only (never note text or tokens).
   - When Google access ends (revoked, or unused for months), Claude asks to sign in again; nothing else is needed.
   - To cut Claude off: remove the connector in Claude, and remove the app's access in the Google account's third-party connections.
   - Changing `ALLOWED_EMAIL` or `CONSENT_SECRET` takes effect on the next request; changing the Google client means updating both its secrets.
5. **Fix the first line**, which says the connector lets Claude "read" the notes: it reads and edits them.
6. **Check names before writing them.** Menu names and commands (Cloudflare dashboard, `wrangler`, Google Cloud console, Claude's Connectors settings) are checked against the current docs of each, not written from memory. Anything that can't be checked is left as it is in the README now, and listed in the summary.
7. **No secret values, account emails or ids** other than those already in the repository (the KV id and the worker URL).

**Acceptance:**

- `npm run lint` passes (Prettier on the markdown).
- Every command in the section runs as written (checked with `--help` where it can't be run for real), and every file, secret and binding name matches `wrangler.toml`, `deploy.yml` and `auth.ts`.
- By hand: the owner reads the section top to bottom and finds nothing missing or wrong for the setup that is live now.

**Out of scope:** changing the connector or the deploy workflow; a custom domain; scripts that automate the setup; docs for the web app's own Google setup beyond what the README has now; Google app verification.
