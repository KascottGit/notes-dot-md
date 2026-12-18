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
```

Markdown, board and merge logic (`editor/commands.ts`, `editor/markdown.ts`, `editor/board.ts`, `editor/merge.ts`, `editor/tags.ts`, `editor/tableEdit.ts`) stays free of Svelte and DOM code, so it can be unit-tested and reused.

## Conventions

- New state and actions that don't belong to opening and saving the note go in their own module next to `ui/Workspace.svelte`, like `ui/savedTags.svelte.ts`, not in it.
- TypeScript strict mode; no `any` without a comment explaining why.
- All Drive access goes through `drive/client.ts`. UI code never calls `fetch` for Drive directly.
- Request only the fields you need from Drive (`fields=` parameter).
- The OAuth scope lives in one constant in `auth/google.ts`.
- Vite `base` is `/notes-dot-md/`. Use relative or `import.meta.env.BASE_URL`-based paths, never hard-coded `/` roots.

## UI and design rules

The UI must look and behave the same everywhere. Before adding any control, look for an existing component that does the job and reuse it; only add a new one when nothing fits, and then use it everywhere that kind of control appears.

**Shared components (`src/ui/`). Use these, never a one-off version:**

| Need | Use |
| --- | --- |
| Rename something (note title, category name) | `InlineName`: edit in place; Enter or leaving saves, Escape cancels. Never a dialog or a "Rename" button. With `wrap`, long names wrap instead of being cut off (board card titles). Non-editable names (General, All notes, read-only notes) use it with `readonly` so they line up. |
| An icon action (pin, delete, back, sort...) | `IconButton` (44×44). Icons come only from `ICONS` in `ui/icons.ts` (drawn by `Icon.svelte`, or `iconSvg()` in editor widgets); add new icons there. No inline `<svg>` anywhere else. |
| Ask for a new name | `NameDialog` (creating things only). |
| A short list of choices under a button (heading levels, New note or board, the note header's more menu, the outline) | `Menu`: opens under its button (above it when there is more room there, as near the bottom of the screen), closes on a tap outside or Escape. |
| Confirm a choice with consequences | `confirm()` only for bulk or hard-to-undo actions (e.g. moving all of a category's notes). |
| Feedback after an action | `Toast`, with Undo for anything undoable. Inside an open dialog, render it in the dialog (the rest of the page can't be tapped then). |
| Pick one filter from a row (categories, board tags) | `Chip` inside a `ChipRow` (wraps on desktop, scrolls sideways on phones). |
| Swipe actions on a touch screen row | `SwipeItem`: swipe left opens a Delete button to tap (never delete on release); swipe right runs the row's quick action on release: pin in the note list, move to Done on board cards. |

**Same action, same control.** Delete is always the trash `IconButton` (plus `SwipeItem` on touch screens) and offers Undo, or confirms as above. Pin is always the pin icon. If two places do the same thing, they use the same component, icon, wording and order.

**Layout.**
- Any text that can be long (note titles, category names, file names) sits in a `flex: 1; min-width: 0` box with ellipsis, and the full text in a `title` tooltip. Controls next to it are compact (icon buttons), so the text keeps the room: a note card or a 300px sidebar must show at least ~20 characters of a name.
- Buttons that only matter with a mouse show on hover, under `@media (hover: hover) and (pointer: fine)`; touch screens use swipes or another place instead. Every button that shows on hover uses the shared `.reveal` style from `app.css` (`reveal-host` on the item, `reveal` on the buttons, `mouse-only` when touch screens shouldn't show them): it sweeps in from the side, anchored at the item's top right. The text beside the buttons never rewraps or hides under them: each line of it that they reach ends early with an ellipsis, as it already wraps (`InlineName` `lineClip` for wrapping titles, `padding-right` for one-line text), and while any text in the item (a title, a card's body) has focus the buttons slide away (shared, in `.reveal`). All items with hover buttons (cards and tiles, column headers, note list rows, dialog rows, image tiles) behave alike: when you change how one of them shows its buttons, change it for all (`grep -rn reveal-host src/ui`), preferably in the shared `.reveal` style, and check each in the harness.
- Never use text-link buttons ("Rename", "Delete") for actions that have an icon; never let a row of controls squeeze its label.
- Keep it calm: no extra bars or borders when spacing does the job, one accent color for the current choice.
- Motion: interactive elements fade their hover color (`transition` ~120ms); larger moves are 180–220ms slides. `app.css` turns all motion off under `prefers-reduced-motion`.
- Colors, fonts and the scrollbar come from the tokens in `app.css`, each color with a light and a dark value; no hard-coded colors in components (white text on the colored swipe actions and on the dark image view are the exceptions). Font tokens: `--font-body` (note text), `--font-ui` / `--font-heading` (app UI), `--font-mono`.
- Touch targets are at least 44×44px; inputs and the editor use at least 16px text (smaller makes iPhone Safari zoom in on focus).

**Check every UI change visually before committing** with the harness: the real app on a fake Drive with sample notes.

- `npm run shots` takes every scene (list, note, board, both while loading, empty) at 1280, 1000 and 390px, light and dark. It fails if the page logs an error.
- Narrow it to what changed, e.g. `npm run shots -- --scene board --view phone,desktop`. `--click "<button name>"` presses something first (repeat for more). All options are at the top of `harness/shoot.mjs`.
- Look at `harness/shots/sheet.png` (all in one) first, and open a single screenshot only where something looks off.
- Something the samples don't show (a new kind of content, a longer name)? Add it to `harness/sample.ts`, or a scene to `shoot.mjs`, and keep it there. Don't make throwaway harness pages.
- `npm run harness` serves it for trying things by hand.

## Testing

- **Unit tests (Vitest)** for pure logic: format commands (wrap/unwrap, line prefixes, list switching), markdown and board helpers, and the Drive layer against `drive/fakeDrive.ts`.
- **Never call the real Google APIs in automated tests.**
- Editor commands: test by creating an `EditorState`, applying the command, and asserting on the resulting document text and selection.
- Live preview and mobile behavior need manual testing. Mobile keyboards can misbehave around hidden text, so include a phone check in the manual test steps for any editor change.
