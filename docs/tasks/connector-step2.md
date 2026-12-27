# Connector step 2: note writes and search

<!-- M10 step 2 from docs/spec/claude.md "The notes.md connector". Approve, then build in a fresh session (Opus, and a second look at the diff by a fresh sub-agent: it writes notes in Drive). -->

**Goal:** from claude.ai, the desktop app or the Claude app on the iPhone, Claude can search notes, create a note, board or story, add text to a note, replace a piece of text and tick tasks. Every edit lands only where Claude meant it, never over an edit made elsewhere, and a note open in the app merges it in.

**Read:** `docs/spec/claude.md` "The notes.md connector (M10)" ("Tools", "Rules every write follows"); `docs/spec/drive.md` "Merging edits"; `connector/src/tools.ts`, `index.ts`, `FORMAT.md`; in `src/drive/notes.ts`: `createNote`, `saveNote`, `getNoteVersion`, `propertyChanges`, `typeProperties`, `documentPreview`, `searchNoteText`, `listNotesIn`, `DEFAULT_FOLDER_NAME`; in `src/editor/board.ts`: `documentMarker`, `headingFixes`, `NEW_BOARD_TEXT`; `src/editor/story.ts` `NEW_STORY_TEXT`; `src/drive/fakeDrive.ts`.

**Touches:** new `connector/src/edits.ts` (the text edits, pure functions, no Drive) and `edits.test.ts`; `connector/src/tools.ts` and `tools.test.ts` (the five tools and the save loop); `connector/src/index.ts` (registering them); `connector/FORMAT.md` (the writing rules); `src/drive/fakeDrive.ts` only if a request the tools make isn't supported yet; `docs/spec/claude.md`; `SPEC.md` only if M10's line changes.

**Decisions:**

1. **One save loop for every write** (in `tools.ts`): check the id (`checkNote`), read the text and version, apply the edit to that text, fetch the version again (`getNoteVersion`); if it changed, start over from the new text, up to 3 times, then fail with "The note is changing right now; try again." Save with `saveNote` and `propertyChanges` in the same request, so the file id, preview and type stay right. If the edit leaves the text unchanged, nothing is saved.
2. **Edits find their own place** (`edits.ts`), on the text as it is in Drive now. If the place is missing or occurs more than once, nothing is saved and the tool says which, and to read the note again. Claude passes no version.
   - `replace_in_note(id, old_text, new_text)`: `old_text` must occur exactly once, compared exactly (no trimming). Empty `old_text` is refused.
   - `append_to_note(id, text, heading?)`: without `heading`, at the end of the note; with it, at the end of that section, which runs to the next heading of the same or a higher level. `heading` is the heading's text without the `#`s, any case, and must match exactly one heading outside code. The added text starts on its own line, with a blank line before it when the note doesn't end in one.
   - `check_task(id, task, done)`: the task item whose text after the checkbox equals `task` (trimmed, any case), outside code; exactly one must match. Only the `[ ]` / `[x]` changes. Already in that state: "already done/open", nothing saved.
3. **Boards and stories:** `check_task` and `replace_in_note` work on them, so Claude can tick a card's task or edit a card's body. In a board or story, `replace_in_note` refuses an `old_text` that holds a `#` or `##` heading line (columns, cards, chapters, tiles are for the step 3 tools), and the `new_text`'s `#` / `##` lines become `###` / `####` (`headingFixes`, as in the card editor). `append_to_note` refuses boards and stories ("use the card tools", step 3).
4. **Line endings:** inserted text uses the note's line endings (`\r\n` if the note has any).
5. **`create_note(title, category?, kind?, text?)`:** the category by name, any case, `General` by default; it must exist (the connector never creates folders). `kind` is note (default), board or story. A board or story with no `text` starts as `NEW_BOARD_TEXT` / `NEW_STORY_TEXT`; with `text`, the marker line is added on top if missing. Named like the app (`createNote`, ` (2)` on clashes), with the `type` and `preview` app properties set. Returns the new note as `list_notes` lists it.
6. **`search_notes(query, category?)`:** Drive full-text search in the categories (`searchNoteText`), the results listed like `list_notes` (newest first). No matches is an empty list, not an error.
7. **Results:** write tools return the note's id, title, kind and new modified time, and say what changed in one line (for example "Ticked: buy milk"). They do not return the whole text.
8. **Tool hints:** writes are `destructiveHint: false`; `check_task` is `idempotentHint: true`. No delete or trash tool.
9. **`FORMAT.md`:** add the writing rules: edits name their place and are applied to the note as it is now; read again after a refusal; task syntax; headings in card bodies; that boards and stories are changed structurally only in step 3. Drop the "can only list and read" line.

**Acceptance:**

- Unit tests (`edits.test.ts`): each edit on notes with `\n` and `\r\n`, in code blocks and outside; missing and repeated places refused; sections end at the right heading; a card body's `#` lines become `###`; a board's heading lines refused for `replace_in_note`; `append_to_note` refused on a board.
- Unit tests (`tools.test.ts`, against `fakeDrive`): a write keeps the file id and changes only the named lines; preview and type are updated in the same request; a version change between reading and saving makes the loop start over and apply the edit to the new text; three changes in a row fail with nothing saved; an id outside `Notes/` is refused before anything is read; `create_note` names clashes ` (2)`, refuses an unknown category and makes no folder; `search_notes` finds by text and filters by category.
- `npm run check`, `npm run lint` and `npm test` pass; the app's build output is unchanged.
- By hand, on the iPhone (Claude app) and desktop: open a note in the app, ask Claude to append to it and to tick a task in it; both show up in the open note within the app's check interval, with the cursor where it was. Ask Claude to replace text you have just changed in the app (so its read is stale): it is refused and Claude reads again. Create a note, a board and a story with Claude and open them in the app. Tick a card's task on a board and check the text view shows only that line changed.

**Out of scope:** board and story tools (`add_card`, `move_card`, `update_card`, tile and chapter tools: step 3); renaming, moving, trashing or deleting notes; creating categories; images; the full setup docs (step 4); any change to the web app.
