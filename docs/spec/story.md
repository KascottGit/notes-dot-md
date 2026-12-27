# Story

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Story

A story is a vertical stack of tiles (beats, scenes or shots) split into chapters: a third kind of document next to notes and boards. It is a plain markdown file that reads top to bottom as the story, with the same shape as a board, so `editor/board.ts` parses and edits both and `editor/story.ts` adds what only stories need.

File format:

```markdown
<!-- notes.md:story -->
A logline or synopsis: shown unboxed at the top.

## Opening image
#setup The empty town at dawn.

##
A tile with no title.

# Act two

## The tower leans
#conflict ...
```

- **Story marker:** a file whose first line is `<!-- notes.md:story -->`. The story's title is the note title (the filename), as for any note.
- **Tiles** = `## ` headings; the title is the heading text. A bare `##` line is a tile with no title. A tile runs until the next `#` or `##` heading; `###` and deeper are free inside it. Headings in fenced code don't count.
- **Chapters** = `# ` headings, called **headings** everywhere in the app (menus, buttons, toasts). A story needs none: tiles before the first chapter form the leading group (`columns[0]` in the parsed story, always there, with no heading). There is no Archive chapter; `# Archive` is an ordinary chapter.
- **Intro** = the text between the marker and the first heading of either level (a logline).
- **Moves only move their lines:** moving a tile (also into another chapter or before the first one), moving a chapter (never before the leading group), inserting a tile or chapter after a given tile, and deleting a chapter each change only the lines they are about. Inserting a chapter after a tile gives it the tiles that followed in that chapter; deleting a chapter removes only its heading line, so its tiles join the chapter before it (or the leading group).
- **New story** (Story in the New button's menu) creates a file with the marker and one empty tile: `<!-- notes.md:story -->`, a blank line, `##`.
- **Type on the file:** `appProperties.type = "story"`, kept in step with the marker like a board's (see "Note or board" in [`notes.md`](notes.md)). The list's preview line shows the intro (logline).

### Story view

A story file opens in its own view, with the same rules as the board view (see "Board view" in [`board.md`](board.md)): the file stays one markdown string, every edit, drag or rename changes only its own lines and is saved with the usual conflict check, and "Open as text" in the note header's more menu shows the same file in the normal editor ("Open as story" switches back). Undo and Redo work on the whole file, as on a board.

- **One column**, at most 1040px wide and centred; the whole width on phones. The intro (logline) shows unboxed at the top, edited in place like a tile body. A story without one still shows its place there, with a muted "Logline" hint (not on read-only stories), so there is always room above the first chapter or tile to write one; typing puts it between the marker and the first heading, and clearing it takes those lines out again.
- **Tiles** are board cards: the title on top and the body below it, edited in place with the card editor (the same live preview, the format bar acting on the tile with the cursor, headings 3–6 only, no `#` / `##` lines). A tile with no title shows an empty title row until it is tapped; clearing a title leaves a bare `##` line. Tiles have no images button and no Done swipe.
- **Chapters** are unboxed headings between the tiles. Tapping one renames it (`InlineName`); text under a chapter heading before its first tile shows in muted text.
- **Moving:** press and hold a tile's title row (or drag it with a mouse) to move it anywhere, also into another chapter or before the first one; the same on a chapter heading moves the chapter with its tiles. What you move follows the finger or pointer freely, as on a board; a line shows where it will go.
- **`+` between tiles** (after each tile, and in an empty chapter or an empty story) opens a menu: Heading (a new chapter) or Text Tile (a new tile), inserted right there. A new tile's title gets the cursor; a new chapter (`Untitled`, which takes the tiles that followed in that chapter) gets its title field.
- **⋯ on each tile and chapter** (on a tile, on hover with a mouse): Tag…, Move to top and Move to bottom (within its chapter; each left out when the tile is already there), Move to… (once the story has a chapter: lists "No heading" for the tiles before the first chapter and every chapter, its own marked; picking another moves the tile to the top of that chapter, with an Undo toast) and Delete tile; Delete heading. On touch screens a tile can also be swiped left to open a Delete button (`SwipeItem`). Deleting shows an Undo toast; deleting a chapter keeps its tiles, which join the chapter before it.
- **Outline:** the header's outline button (Headings) lists the chapters (from two on) and jumps to one.
- **Tile colors** work as card colors on a board (see "Card colors" in [`board.md`](board.md)): a stripe in the first tag's saved color, set with "Tag…" in the tile's ⋯ menu. Tags in a tile's title are hidden until it is edited, and tags in its body show, as on cards.
- **Filter by tag:** when tiles use `#tags`, a row of chips above the story shows "All tiles" and each tag with how many tiles have it, then unused saved tags and "Edit tags", as on a board (see "Filter by tag" in [`board.md`](board.md)). Chapters always show; a tile added while filtering gets the tag. Not saved. The row (`ui/TagFilter.svelte`, shared with boards) floats over the top of the story, outside what scrolls, always at the same place: the text scrolls under the chips with no band behind them, an overscroll (the bounce at the top on iPhone) leaves them in place, and taps beside the chips reach the text; and jumps to a chapter or tile land below it.
- **Titles only** (in the note header's more menu; "Show whole tiles" switches back): every tile shows only its title row, and the `+` between tiles is hidden, so a long story fits on a few screens for reordering on the phone. An untitled tile says "Untitled tile". Not saved; it resets when the story is opened again.
- **Overview strip:** the same strip as in a long note (see "Overview strip" in [`editor.md`](editor.md)), with each chapter as a long mark and each shown tile as a shorter mark in its first tag's color; a tap or scrub jumps to it and lights it up.
