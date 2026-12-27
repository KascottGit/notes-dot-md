# Connector step 3: board and story tools

<!-- M10 step 3 from docs/spec/claude.md "The notes.md connector". Approve, then build in a fresh session (Opus, and a second look at the diff by a fresh sub-agent: it writes notes in Drive). -->

**Goal:** from claude.ai, the desktop app or the Claude app on the iPhone, Claude can add, move and update cards on a board, and tiles and chapters in a story. Each change is only that card's, tile's or chapter's lines, never over an edit made elsewhere.

**Read:** `docs/spec/claude.md` "The notes.md connector (M10)"; `docs/spec/board.md` "Task board" (the format, **Metadata line**, **Card colors**) and `docs/spec/story.md` "Story" (the format); `connector/src/tools.ts` (`editNote`, `checkNote`), `edits.ts`, `index.ts`, `FORMAT.md`; in `src/editor/board.ts`: `parseBoard`, `addCard`, `moveCard`, `renameCard`, `setCardTag`, `setDueDate`, `replaceBody`, `headingFixes`, `cleanTitle`, `isReservedTitle`; in `src/editor/story.ts`: `insertTile`, `insertChapter`, `renameTile`.

**Touches:** new `connector/src/cards.ts` (finding cards and tiles by title, and the edits, on `board.ts` / `story.ts`; pure, no Drive) and `cards.test.ts`; `connector/src/tools.ts` and `tools.test.ts`; `connector/src/index.ts`; `connector/FORMAT.md`; `docs/spec/claude.md`. Not `board.ts` or `story.ts`: if a needed edit is missing there, stop and ask.

**Decisions:**

1. **The same save loop** as step 2 (`editNote`): every tool is an edit function on the note's current text, so the version check, the 3 tries, the file id, preview and type work as they do now. A board tool on a story (or the other way round), or on a plain note, is refused: "This note is a story; use the tile tools."
2. **Finding a card or tile:** by its title (trimmed, any case, tags in the title included as written), anywhere in the board or story. `column` / `chapter` (by title, any case) is optional and narrows the search. Exactly one must match, else nothing is saved and the tool says which (missing, or in which columns it occurs) and to read the note again. A tile with no title is found by `position` (1-based in its chapter), only if the tile there still has no title.
3. **The leading group** (tiles before a story's first chapter) is chapter `""` in the tools, and where tiles are added when no chapter is given.
4. **Places:** new and moved cards and tiles go to the end of the column or chapter by default; `position: "top"` puts them first, `after: "<title>"` right after that card or tile in the target (found like decision 2). `add_chapter(title, after?)` adds an empty chapter at the end of the story; with `after` (a tile title), the tiles after that tile in its chapter move to the new chapter, as in the app.
5. **The tools:**
   - `add_card(id, column, title, body?, tag?, due?, position?, after?)` and `add_tile(id, chapter?, title?, body?, tag?, position?, after?)`: the body's `#` / `##` lines become `###` / `####` (`headingFixes`, as in the card editor). Adding to the Archive column is refused.
   - `move_card(id, card, column?, to_column, position?, after?)` and `move_tile(id, tile, chapter?, to_chapter, position?, after?)` (`moveCard`). Moving a card to `Archive` archives it, as the app's Delete does; nothing is ever removed from the text.
   - `update_card(id, card, column?, new_title?, tag?, due?)` and `update_tile(id, tile, chapter?, position?, new_title?, tag?)`: `new_title` with `renameCard` / `renameTile` (a column or tile can't be renamed `Archive`); `tag` makes that tag the first one, in the title, like the app's Tag… menu (`setCardTag`); `due` is `YYYY-MM-DD`, or `""` to remove it (`setDueDate` on the card body). Other tags and the body are changed with `replace_in_note`, which FORMAT.md says.
   - `add_chapter(id, title, after?)` (`insertChapter`).
6. **Spec change:** the tools table now says `update_card` sets a card's first tag (`tag`), not its whole tag list, and that cards and tiles are found by title with the column or chapter optional. `claude.md` is updated to say so.
7. **Line endings:** `board.ts` and `story.ts` insert `\n` lines. If the note's every line ends in `\r\n`, the edit works on it with `\n` and the result goes back to `\r\n`; a note with mixed endings is edited as it is.
8. **Results** like step 2: id, title, kind, modified, and one line ("Moved: Write intro → Done, at the top"). Hints: writes are `destructiveHint: false`; none are idempotent. Still no delete, trash, column or chapter removal.
9. **`FORMAT.md`:** the new tools, how cards and tiles are found and placed, the leading group, Archive by moving there; drop the "can't be changed with this connector yet" line.

**Acceptance:**

- Unit tests (`cards.test.ts`): each tool on a board and a story, with `\n` and `\r\n`; a card found with and without its column; a missing or repeated title refused, saying where; an untitled tile found by position, refused once it has a title; top, bottom and `after` places; moving into Archive; adding to Archive refused; due set, changed and removed, a bad date refused; the body's `#` lines become `###`; a board tool on a story refused; each change leaves every other line as it was (compare the text outside the changed lines).
- Unit tests (`tools.test.ts`, against `fakeDrive`): a card move is one save, keeps the file id and updates the preview's column counts; a version change before saving starts over on the new text.
- `npm run check`, `npm run lint` and `npm test` pass; the app's build output is unchanged.
- By hand, on the iPhone (Claude app) and desktop: with a board open in the app, ask Claude to add a card with a due date, move one to Done, give one a tag, and rename one; with a story open, add a tile after another, move a tile to another chapter, and add a chapter. Each shows up in the open document; the text view shows only those lines changed.

**Out of scope:** adding, renaming, moving or deleting board columns; deleting or reordering chapters; restoring archived cards; card images; the setup docs (step 4); any change to the web app.
