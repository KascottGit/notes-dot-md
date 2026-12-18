# Story

Part of the spec; the index is [`SPEC.md`](../../SPEC.md). The plan and its open steps are in [`docs/tasks/story.md`](../tasks/story.md).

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
- **Chapters** = `# ` headings. A story needs none: tiles before the first chapter form the leading group (`columns[0]` in the parsed story, always there, with no heading). There is no Archive chapter; `# Archive` is an ordinary chapter.
- **Intro** = the text between the marker and the first heading of either level (a logline).
- **Moves only move their lines:** moving a tile (also into another chapter or before the first one), moving a chapter (never before the leading group), inserting a tile or chapter after a given tile, and deleting a chapter each change only the lines they are about. Inserting a chapter after a tile gives it the tiles that followed in that chapter; deleting a chapter removes only its heading line, so its tiles join the chapter before it (or the leading group).
- **New story** (Story in the New button's menu) creates a file with the marker and one empty tile: `<!-- notes.md:story -->`, a blank line, `##`.
- **Type on the file:** `appProperties.type = "story"`, kept in step with the marker like a board's (see "Note or board" in [`notes.md`](notes.md)). Stories have no preview line in the list.
- **View:** a story opens in the normal editor (its text) for now; the story view with tiles comes next (step 2 of the plan).
