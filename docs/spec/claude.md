# Claude access

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Claude access: letting Claude write in the notes

Notes are plain `.md` files in Drive, so there are several ways in. **Plan (owner decisions, 2026-11-10 and 2026-11-15):** the notes.md connector as the next milestone (M10), so Claude can edit notes from claude.ai, the desktop app and the Claude app on the iPhone.

| Way in | How it works | Claude can | Effort |
| --- | --- | --- | --- |
| Google Drive connector in claude.ai | The built-in connector, already available | Read notes, create new files, rename and move files. Its update tool changes metadata only (checked 2026-11-10), so it **cannot edit an existing note's text** | None |
| The notes.md connector | A small remote MCP server exposing note tools over the Drive API, added in claude.ai under Connectors | Format-aware edits (add a card, check a task, append to a note) from claude.ai, desktop and the mobile app | Medium–high |
| "Ask Claude" inside the app | The app calls the Claude API from the browser with your own API key | Rewrite, summarize or extend the open note in place | Medium; pay per use |

So every way in works, the note text is all another tool needs: what the app keeps outside it (pins, previews, tag colors, the board type) is optional, and the app merges a change made elsewhere into the open note (see "Merging edits").

"Ask Claude" would need the `anthropic-dangerous-direct-browser-access: true` header for a browser call to the Claude API, and keeps the API key in the browser, which is acceptable only for a personal app. It is not planned.

### The notes.md connector (M10)

A remote MCP server that Claude reaches as a custom connector (claude.ai → Settings → Connectors → Add custom connector; it then works in claude.ai, the desktop app and the iPhone app). It is the **one server-side part** of the project: the web app stays backend-free (golden rule 2), and the app does not depend on the connector in any way.

**Hosting**
- Cloudflare Workers (free tier), MCP over Streamable HTTP. Stateless: `createMcpHandler` (Cloudflare's `agents` package, with MCP SDK v2, `@modelcontextprotocol/server`) wrapped in `@cloudflare/workers-oauth-provider`'s `OAuthProvider`. No Durable Objects; the OAuth provider keeps its grants and tokens in Workers KV.
- In this repo under `connector/` (an npm workspace of the root, so `npm ci` installs it), with its own `package.json` and `wrangler.toml`. Its tests run in the root `npm test`, and its types are checked by `npm run check`.
- Served at `https://notes-dot-md-connector.kascott.workers.dev`; Claude connects to `/mcp`, and every token is bound to that URL (`MCP_RESOURCE` in `wrangler.toml`).
- Deployed by the `connector` job in `deploy.yml` from `main`, only when `connector/` or the shared code changed, with the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` repository secrets.
- Worker secrets, set once with `wrangler secret put`: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, and `CONSENT_SECRET`, which signs the cookie that remembers the consent page (without it the page shows every time).

**Auth**
- OAuth, never authless (an open URL would let anyone edit the notes). The worker is the OAuth server Claude signs in to. Claude registers itself (dynamic client registration), but only with Claude's own redirect addresses (`https://claude.ai/api/mcp/auth_callback` and `https://claude.com/api/mcp/auth_callback`); any other registration is refused with `invalid_redirect_uri`. PKCE (S256) is required. Client ID metadata documents are not enabled, so Claude uses dynamic registration.
- Before the Google sign-in, a **consent page** ("Allow Claude to open your notes?", Allow or Deny), as the MCP security rules ask of a server with dynamic registration. An approval is remembered for that client in a signed cookie for 30 days.
- The worker signs in to Google with a **new "Web application" OAuth client in the same Google Cloud project** (it needs a client secret, which the browser app's client doesn't have), with the worker's `/callback` as its redirect URI. Scopes: the same full `drive` scope as the app, so notes made by other tools show up, plus `openid email` to see which account signed in.
- Only the owner's account may sign in: the worker refuses any other Google account (an allowlist of one email, a Worker secret).
- The Google refresh token is kept with the sign-in Claude holds (the OAuth provider's grant), which the provider stores encrypted in KV. Google access tokens stay in memory, kept per refresh token for as long as the worker instance lives. The grant lives while Claude keeps renewing it (30 days idle); Google's refresh token sets the real limit. Nothing is logged except tool names and errors (never note text or tokens).
- **Google app status:** the Google Cloud app is "In production" without verification (Google's allowance for personal use, under 100 users), so sign-in shows the "unverified app" warning and refresh tokens don't end after a week, as they do in "Testing". When Google does refuse the refresh token (`invalid_grant`: access revoked in the Google account, or the token unused for months), a tool request is answered with 401; Claude then renews its token with the worker, the worker asks Google again, and on the same refusal the OAuth provider revokes the grant, so Claude asks to sign in again instead of tools failing (without the revoke, Claude would renew its token and get the same 401 in a loop).

**Where it may write**
- The worker only touches the `Notes/` folder. It finds it with `findRootFolder` and never creates, renames or moves folders; if there is no `Notes/`, tools say to open the app once.
- Every file id it is given is checked to be a note in a category under `Notes/` before anything is read or changed.

**Tools** (names as Claude sees them)

| Tool | Does |
| --- | --- |
| `list_notes` | Categories and notes (id, title, category, kind: note, board or story, modified, preview line), optional category filter |
| `search_notes` | Drive full-text search in the categories, like the app's search |
| `read_note` | The text of a note, board or story. For a board also its columns and cards (title, due date, tags, task progress); for a story its chapters and tiles (title, tag) |
| `create_note` | A note, board or story in an existing category (General by default), named like the app does (` (2)` on clashes) |
| `append_to_note` | Add text at the end of a note, or at the end of the section under a given heading |
| `replace_in_note` | Replace an exact piece of text that occurs exactly once in the note, like Claude Code's Edit. Also how a card's body is edited |
| `check_task` | Tick or untick a task item, found by its text |
| `add_card` / `move_card` / `update_card` | Board cards, found by title (the column optional): add to a column, move to a column and place (to Archive archives it), change the title, the first tag or the due date |
| `add_tile` / `move_tile` / `update_tile` / `add_chapter` | Story tiles, found by title (the chapter optional; a tile with no title by chapter and position): add to a chapter, move to a chapter and place, change the title or the first tag; add a chapter, at the end or after a tile |

The format rules Claude needs (task items, the board and story markers, `#` columns and `##` cards, `#` chapters and `##` tiles, the metadata line with tags and `📅` dates, `###` and lower headings in card bodies, the Archive column) are written once in `connector/FORMAT.md`. The worker sends it as the server's instructions, and the tool descriptions refer to it.

**Rules every write follows** (the same as the app's)
- **Edits that check their own place** (owner decision, 2026-11-15). Every write tool names what it changes (an exact piece of text, a task's text, a heading, a card or tile by its title), and the worker applies it to the note as it is in Drive now, not to the text Claude read. If that text is gone or now occurs more than once, nothing is saved and the tool tells Claude to read the note again. Edits made elsewhere since Claude read the note are never overwritten, since only the named lines change. So the worker needs no three-way merge, and Claude passes no version.
- Between reading and saving, the worker fetches the note's `version` once more. If it changed in that moment, it starts over from the new text (up to 3 times, then fails with a message to try again). Never a silent overwrite.
- The note keeps its Drive file id: content is replaced with `files.update`, never by a new file.
- Only the lines a tool is about change (board edits go through `editor/board.ts` and story edits through `editor/story.ts`, so a move changes only that card's or tile's lines).
- In card and tile bodies `#` / `##` lines become `###` / `####`, as in the app's card editor.
- How each edit finds its place (`connector/src/edits.ts`): `replace_in_note` needs its `old_text` exactly once (no trimming; a `\n` in it also matches the note's `\r\n`); in a board or story it refuses text that touches a heading line or the marker line, and any change that would alter the columns and cards (a code block left open). `append_to_note` adds after the last non-blank line of the note, or of the heading's section (up to the next heading of the same or a higher level, outside code), with a blank line before it; it refuses boards and stories. `check_task` finds the one task item outside code whose text after the checkbox matches (trimmed, any case) and changes only the `[ ]` / `[x]`; one already in that state saves nothing. Inserted text uses the note's line endings (`\r\n` if it has any). If the edit leaves the text as it was, nothing is saved.
- How the card and tile tools find their place (`connector/src/cards.ts`, on `editor/board.ts` and `editor/story.ts`): a card or tile by its title (trimmed, any case, tags in the title included), in the given column or chapter or anywhere, outside the Archive; exactly one must match, else the tool says where it occurs. A tile with no title by its chapter and position, only while it still has none. The leading group of a story is chapter `""`. New and moved items go at the end, at the top (`position: "top"`) or right after a named item. A board tool refuses a story or note, and the other way round. A note whose every line ends in `\r\n` is edited with `\n` and saved with `\r\n` again; one with mixed endings is edited as it is.
- The preview line and document type (board or story) are updated in the same request (`propertyChanges` in `drive/notes.ts`, shared with the app).
- No delete tool. Nothing is trashed or deleted by the connector.
- A note open in the app merges the connector's change in when it next checks the note (see "Merging edits"), keeping the cursor.

**Code shared with the app:** `drive/client.ts` (no browser code; the app's signed-in client is `drive/appDrive.ts`), `drive/notes.ts`, `drive/names.ts`, `editor/board.ts`, `editor/story.ts`, `editor/markdown.ts` and `editor/tags.ts` are imported as they are. Bundled for a worker they have no browser code (`drive/notes.ts` takes a plain storage type, not the DOM's) and CodeMirror is left out; the whole worker is about 290 kB gzipped, most of it the MCP SDK and zod. The tools are unit-tested against `drive/fakeDrive.ts`; automated tests never call Google or Cloudflare.

**Built in steps** (each one deployed and checked before the next)
1. (Done.) The worker with Google sign-in, the one-account allowlist and the redirect-address check, and `list_notes` and `read_note` only. *Done when* the connector is added in claude.ai and Claude lists and reads notes on desktop and the iPhone app.
2. (Built; checked by hand on the iPhone and desktop next.) Note writes and `connector/FORMAT.md`: `create_note`, `append_to_note`, `replace_in_note`, `check_task`, `search_notes`. *Done when* an edit made by Claude shows up in a note open in the app (merged, cursor kept), and an edit whose text changed since Claude read the note is refused, never applied to the wrong place or over the other edit.
3. (Built; checked by hand on the iPhone and desktop next.) Board and story tools. *Done when* Claude adds, moves and updates cards and tiles (and adds chapters) and each change is only the expected lines in the text view.
4. (Done.) Setup and deploy docs in `README.md` "Connector" (Cloudflare account, KV namespace, secrets, Google client and app status, adding the connector, looking after it).
