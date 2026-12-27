# notes.md

How to work in this repo. **What to build is in `SPEC.md`, an index to one file per topic in `docs/spec/`: before starting any work, read only the file (or section) your task is about.** Comments that say `SPEC "Some section"` mean a heading or bold term in there; find it with `grep -rn 'Some section' SPEC.md docs/spec`. Setup, commands and deployment are in `README.md`. Each topic lives in one of these files only; when something changes, change it there and nowhere else.

## Golden rules

1. **The document is always plain markdown.** The live-preview editor only *decorates* text (CodeMirror decorations). Never transform, normalize or re-serialize the document text to render it. Copy, export and Drive all see the exact same string.
2. **No backend.** Everything runs in the browser. Do not add a server, database or serverless function without asking. The one approved exception is the notes.md connector planned in `docs/spec/claude.md` (M10): a separate worker the app never depends on.
3. **Never lose user text.** On any save or auth failure, keep the text in the editor and show an error state. Never overwrite a newer Drive version silently (see "Saving and conflict handling" in `docs/spec/drive.md`).
4. **Never hard-delete.** Deleting a note, category, card image or other file moves it to the Drive trash (`trashed: true`). The app never deletes a file for good, not even from the trash (owner decision, 2026-11-03): that is done in Drive.
5. **Access tokens stay in memory.** Never write tokens to `localStorage`, `sessionStorage`, cookies or logs.
6. **Notes are identified by Drive file id**, never by path or title.

## Workflow

- Build **one milestone or to-do item at a time**, in the order listed in SPEC.md.
- A larger feature (more than a session's worth, or several new files) first gets a one-page task file from `docs/tasks/TEMPLATE.md`, approved by the owner, and is then built in a fresh session.
- When it is done: run `npm run -s check && npm run -s lint && npm run -s test` and fix any failure (a behavior change often breaks tests elsewhere that assert the old behavior), then commit, push, and merge into `main` (fast-forward) so it deploys and the owner can test it (owner decision, 2026-11-10). Then **stop**. Summarize what changed and list the manual test steps for its acceptance criteria. Do not start the next one until asked.
- Update the spec in the same commit when behavior changes: describe it in the section it belongs to in `docs/spec/`, and tick it off in the milestones or to-do list in SPEC.md. Describe how it works now; dates and what it was before are in git, unless the reason matters.
- If the spec is unclear or seems wrong, ask instead of guessing. Do not add features that are not in the spec; suggest them instead.
- Do what was asked. List other problems you notice at the end instead of fixing them.
- Keep changes small and focused. Prefer editing existing modules over adding new layers of abstraction.
- **Keep it token-light.** One session per task. Find code with `grep` and read the range you need, not whole large files. While working, run only the tests you touch (`npx vitest run <file>`). A stop hook (`.claude/hooks/checks.sh`) runs the type check, lint and all tests when you finish, but that is after the merge, so run them yourself once before merging.
- Sonnet is enough for most tasks. Use Opus, and a second look at the diff by a fresh sub-agent, for what can lose text: `store/noteSession.ts`, `editor/merge.ts`, `drive/`, and the opening, creating and saving in `ui/Workspace.svelte`.
- Commits: Conventional Commits (`feat:`, `fix:`, `refactor:`, `test:`, `docs:`, `chore:`). The owner is the author (set by the SessionStart hook `.claude/hooks/git-author.sh`). No Co-Authored-By or other Claude attribution lines in commit messages (owner decision, 2026-12-18).

## Code layout

```
src/
  auth/google.ts         redirect sign-in, getToken(), renewal
  drive/client.ts        fetch wrapper: auth header, retries, 401 handling (no browser code)
  drive/appDrive.ts      the app's Drive client, signed in with auth/google.ts
  drive/notes.ts         notes, categories and images in Drive; folder bootstrap
  drive/names.ts         file names and query quoting
  drive/fakeDrive.ts     an in-memory Drive for tests (and visual checks)
  editor/setup.ts        CodeMirror configuration and keymaps
  editor/livePreview.ts  decoration plugin (rendering rules)
  editor/widgets.ts      checkbox, bullet, rule and image widgets
  editor/tableEdit.ts    table cells, rows and columns as text changes (no DOM)
  editor/tableWidget.ts  the editable table widget
  editor/markdown.ts     markdown helpers: links, inline content, tables, previews (no DOM)
  editor/merge.ts        three-way merge of note text, small text edits (no DOM)
  editor/commands.ts     format commands, shared by toolbar and shortcuts
  editor/lists.ts        moving and indenting list items
  editor/find.ts         find in note: the find bar and its keys
  editor/outline.ts      the note's headings, and jumping to one
  editor/tags.ts         finding #tags in text
  editor/tagComplete.ts  tag autocomplete
  editor/board.ts        task boards: parse columns/cards, move/add/rename/archive, attachments (no DOM)
  editor/story.ts        stories: chapters and tiles, on the board's parsing (no DOM)
  editor/cardRules.ts    card editor rules: no # / ## lines, date chips
  editor/wordExport.ts   note text as blocks and runs for a Word file (no DOM)
  editor/wordImport.ts   a Word file's document tree as markdown; as a board or story (no DOM)
  store/noteSession.ts   one open note: autosave, conflict check, app properties
  store/noteList.ts      list filtering, search results, sorting
  store/route.ts         the note in the URL
  store/tagColors.ts     each document's saved tags and their colors (app properties)
  store/fileImport.ts    importing markdown files and folders: the plan and creating the notes
  ui/                    Svelte components
  ui/Workspace.svelte    ties them together: the list, the open note (open, create, save), the URL
  ui/savedTags.svelte.ts, recentlyDeleted.svelte.ts, noteSearch.svelte.ts, categoryActions.ts, noteImages.ts,
  ui/wordImport.svelte.ts, fileImport.svelte.ts
                         parts of Workspace, each with a small host interface to what it needs from there
  ui/messages.ts         toast type, error text
  ui/keyboardFit.ts      fitting the app above the iPhone keyboard
  ui/images.ts           preparing and showing card images
  ui/wordFiles.ts        Word files: the only module that loads the docx and mammoth libraries (on first use)
  app.css                theme tokens and shared styles
scripts/make-icons.py    draws the app icons
harness/                 the app on a fake Drive with sample notes, and screenshots of it
connector/               the notes.md connector (Cloudflare Worker, M10): src/tools.ts (no Cloudflare code),
                         src/google.ts, src/auth.ts (sign-in pages), src/index.ts (wiring), FORMAT.md
```

Markdown, board and merge logic (`editor/commands.ts`, `editor/markdown.ts`, `editor/board.ts`, `editor/story.ts`, `editor/merge.ts`, `editor/tags.ts`, `editor/tableEdit.ts`) stays free of Svelte and DOM code, so it can be unit-tested and reused.

## Conventions

- New state and actions that don't belong to opening and saving the note go in their own module next to `ui/Workspace.svelte`, like `ui/savedTags.svelte.ts`, not in it.
- TypeScript strict mode; no `any` without a comment explaining why.
- All Drive access goes through `drive/client.ts`. UI code never calls `fetch` for Drive directly.
- Request only the fields you need from Drive (`fields=` parameter).
- The OAuth scope lives in one constant in `auth/google.ts`.
- Vite `base` is `/notes-dot-md/`. Use relative or `import.meta.env.BASE_URL`-based paths, never hard-coded `/` roots.

## UI and design rules

In `.claude/rules/ui.md`: shared components, layout, and the visual check with the harness that every UI change needs before it is committed. It loads by itself when a UI file is read or edited; when planning UI work, read it first.

## Testing

- **Unit tests (Vitest)** for pure logic: format commands (wrap/unwrap, line prefixes, list switching), markdown and board helpers, and the Drive layer against `drive/fakeDrive.ts`.
- **Never call the real Google APIs in automated tests.**
- Editor commands: test by creating an `EditorState`, applying the command, and asserting on the resulting document text and selection.
- Live preview and mobile behavior need manual testing. Mobile keyboards can misbehave around hidden text, so include a phone check in the manual test steps for any editor change.
