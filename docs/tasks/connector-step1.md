# Connector step 1: sign-in, list and read

<!-- M10 step 1 from docs/spec/claude.md "The notes.md connector". Approve, then build in a fresh session (Opus: it touches drive/). -->

**Goal:** the owner adds the notes.md connector in claude.ai (Settings → Connectors → Add custom connector), signs in with their Google account, and Claude can list and read notes and boards from claude.ai, the desktop app and the Claude app on the iPhone. Nothing can be written yet.

**Read:** `docs/spec/claude.md` "The notes.md connector (M10)"; `src/drive/client.ts`; in `src/drive/notes.ts`: `findRootFolder`, `listCategoriesAndNotes`, `getNote`, `readNote`, `noteKind`, `notePreview`; `src/editor/board.ts` `parseBoard` and the card metadata helpers; `src/editor/story.ts` `isStory`, `parseStory`; `.github/workflows/deploy.yml` and `ci.yml`.

**Touches:** new `connector/` (`package.json`, `wrangler.toml`, `tsconfig.json`, `src/index.ts` (worker entry and OAuth wiring), `src/google.ts` (Google sign-in, allowlist, token refresh), `src/tools.ts` (the two tools, no Cloudflare code), `src/tools.test.ts`, `src/google.test.ts`, `FORMAT.md` (only what reading needs for now)); root `package.json` (`check` and `test` include `connector/`), `vitest.config` / `eslint.config.js` if needed; `.github/workflows/deploy.yml` (a `connector` job); `docs/spec/claude.md`; `README.md` (a short "Connector" section: the secrets and the one-time setup, so step 1 can be checked; the full setup docs are step 4).

**Decisions:**

1. **Check before building:** the current API of `agents` (`createMcpHandler`) and `@cloudflare/workers-oauth-provider`, and Claude's current OAuth redirect addresses for custom connectors, in their docs. If they differ from this file or the spec, stop and ask.
2. **Packages:** `@cloudflare/workers-oauth-provider` (OAuth server, grants in KV), `agents` (`createMcpHandler`, stateless Streamable HTTP at `/mcp`), `@modelcontextprotocol/sdk` and `zod` for tool schemas, `wrangler` as a dev dependency. All in `connector/package.json`, so the app's bundle is unchanged.
3. **Shared code is imported, not copied:** `../src/drive/client.ts`, `notes.ts`, `names.ts`, `editor/board.ts`, `editor/story.ts`. If any of them pulls in browser code (`localStorage`, `window`) when bundled for the worker, stop and fix it in the shared file, not with a shim.
4. **Tools take a `DriveClient`** and are plain functions, so they are tested against `drive/fakeDrive.ts` without Cloudflare. The worker only builds the client from the grant's Google refresh token.
5. **Registration check:** the OAuth provider's client registration is wrapped so a client whose redirect URIs are not exactly `https://claude.ai/api/mcp/auth_callback` or `https://claude.com/api/mcp/auth_callback` gets `400 invalid_redirect_uri`. PKCE S256 required, plain refused.
6. **Allowlist:** after Google's callback the worker reads the email from the ID token (`email_verified` must be true) and compares it, case-insensitively, with the `ALLOWED_EMAIL` secret. Anyone else gets a plain "This connector is private" page, and no grant is made.
7. **Tokens:** the Google refresh token lives only in the grant's encrypted props. Access tokens are cached in memory per request. A refresh Google refuses (`invalid_grant`) revokes the grant in the OAuth provider and makes the tool call answer 401. Revoking matters: otherwise Claude renews its own token with the worker, which still works, and gets the same 401 again in a loop; with the grant gone its renewal fails and it starts a fresh sign-in. Logs: tool name, status and error kind only.
8. **`list_notes`** (optional `category`, matched by name, any case): categories, then notes with id, title, category, kind (note, board, story), modified time and preview line. **`read_note`** (`id`): checks the id is a `text/markdown` file whose parent is a category under `Notes/` (otherwise "not a note"), returns the text exactly, and for a board also its columns and cards (title, due date, tags, tasks done/total), for a story its chapters and tiles (title, tag). The kind comes from the text's marker, like the app. No `Notes/` folder: both say to open the app once.
9. **Deploy:** a `connector` job in `deploy.yml`, run on `main` only when `connector/` or the shared files changed, with `wrangler deploy` and a `CLOUDFLARE_API_TOKEN` repository secret. The KV namespace id goes in `wrangler.toml` (not a secret).

**Acceptance:**

- Unit tests: `list_notes` lists categories and notes and filters by category; `read_note` returns the text byte for byte, a board's cards, a story's chapters and tiles, and refuses an id outside `Notes/`, a folder, and a trashed file; registration with any other redirect URI is refused; an email not on the allowlist (or unverified) gets no grant; `invalid_grant` revokes the grant and turns into a 401.
- `npm run check`, `npm run lint` and `npm test` cover `connector/`; the app's build output is unchanged.
- By hand (the owner, after setting the secrets and the Google "Web application" client): add the connector in claude.ai on desktop, sign in, ask Claude to list notes and read a note, a board and a story; then do the same in the Claude app on the iPhone. Signing in with another Google account is refused. After a Google refusal (or revoking the app's access in the Google account settings), Claude asks to sign in again instead of failing repeatedly. Then try the "In production" setting described under "Limit to know".

**Out of scope:** every write tool and `search_notes` (step 2), board and story tools (step 3), the full setup docs (step 4), any change to the web app.

**Owner to provide before the build session:** a Cloudflare account and API token (as the repository secret), and the new Google "Web application" OAuth client (its id and secret are set with `wrangler secret put` by the owner, never pasted into the chat).
