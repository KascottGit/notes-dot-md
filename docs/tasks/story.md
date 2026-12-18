# Story

<!-- From Cameron's "StoryStack" slides (Drive, 2026-12-17), adapted to notes.md. Approve, then build step by step in fresh sessions. -->

**Goal:** a third document type next to Note and Board. A story is a vertical stack of tiles (beats, scenes or shots) split into chapters. You write in each tile and reorder tiles and chapters by dragging, on the iPhone as well as on desktop. The file stays plain markdown that reads top to bottom as the story.

**Read:** `docs/spec/board.md`; `src/editor/board.ts` (`parseBoard`, `moveCard`, `moveColumn`, `addCard`); `src/ui/Board.svelte` and `BoardCard.svelte` (drag, card editor); `docs/spec/notes.md` "Tags"; `newNote` in `src/ui/Workspace.svelte`.

**Touches:** `editor/board.ts` (generalize), new `editor/story.ts` + test, new `ui/Story.svelte`, `ui/BoardCard.svelte` (if it needs props), `ui/Workspace.svelte`, `ui/NoteList.svelte` (New menu, list icon), `ui/icons.ts`, `drive/notes.ts` (`type: 'story'`), `harness/sample.ts` + `shoot.mjs`, `docs/spec/story.md` (new), `SPEC.md`.

**Decisions:**

1. File format, the same shape as a board so its parser and moves are reused:
   ```markdown
   <!-- notes.md:story -->
   A logline or synopsis: shown unboxed at the top.

   ## Opening image
   #setup The empty town at dawn.

   # Act two

   ## The tower leans
   #conflict ...
   ```
   `#` is a chapter heading, `##` a tile, and `###` and deeper are free inside a tile. A tile runs until the next `#` or `##`. Tiles before the first chapter are allowed (a story needs no chapters). A tile with no title is a bare `##` line, and its card shows no heading. The document's title is the note title, as everywhere else.
2. `parseBoard` gets an optional leading group for cards before the first `#` (with no heading), instead of a second parser. Boards keep their current behaviour; `story.ts` is a thin layer (`isStory`, `NEW_STORY_TEXT`, insert tile or chapter after a given one). The archive column is a board feature only.
3. **A tile's colour is its first tag's colour.** The colour palette and saved tags already exist per document, and the text stays plain markdown. A colour then means something (a plot line, character or act), and the tag chips filter by it. The tile's ⋯ menu has "Colour", which lists the saved tags in their colours plus "New tag…", and sets the tile's first tag.
4. The right-click menu becomes the shared ⋯ `IconButton` + `Menu` on every tile and chapter (Colour, Delete; chapters: Rename, Delete chapter). It works the same with touch and a mouse.
5. Delete: the trash item in that menu, plus `SwipeItem` swipe left on touch screens. It shows an Undo toast instead of a confirmation dialog, which is the app's rule. Deleting a chapter keeps its tiles and joins them to the chapter before it.
6. A `+` below each tile opens a `Menu`: "Tile" or "Chapter", inserted right there. A new story is a title and one empty tile, as on the slides.
7. File menu: New is the existing New menu (Note, Board, Story), Save is autosave to Drive, Save As is Duplicate, Export is the existing `.md` export, and Open is the list. There is no separate menu bar.
8. Like a board, a story has a text view (the plain markdown editor) under the same header toggle.

**Steps:**

1. *(Done.)* Format and creation: generalized parser, `story.ts` with unit tests (parsing, untitled tiles, moves across chapters and before the first one, insert tile/chapter, delete chapter). "Story" in the New menu and the list's icon, `type: 'story'`, opens in the text view for now.
2. *(Done.)* Story view: tiles reuse the board card editor, in one column 640–720px wide (full width on phones). Chapters are unboxed headings. Drag handles reorder tiles (also into another chapter) and chapters. Add the `+` and ⋯ menus, delete with Undo, and add harness scenes.
3. *(Done.)* Overview: tag colours on tiles, the tag filter chip row, "Titles only" (collapse every tile to its title, for reordering long stories on the phone) and the overview strip from `docs/tasks/overview-strip.md` (build that first), with chapters as headings and each tile as a mark in its tag's colour.

**Acceptance:**

- Unit tests: a story round-trips byte for byte; moving a tile or chapter only moves its text block; boards parse exactly as before (existing tests pass unchanged).
- By hand, iPhone and desktop: create a story, write three tiles, add a chapter, drag a tile into it and back, delete and undo, colour a tile with a new tag, filter by it, use "Titles only" and the overview strip. Open the file in the text view and check it reads in story order.

**Out of scope (later, ask first):** `.docx` import and export (Drive can convert Google Docs to and from markdown; to check), selecting several tiles to move together, font and font size preferences, more than one chapter level, a colour palette apart from tags.
