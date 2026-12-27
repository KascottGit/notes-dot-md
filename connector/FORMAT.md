# notes.md format

notes.md keeps each note as a plain markdown (`.md`) file in Google Drive, under `Notes/<category>/<title>.md`. A note is identified by its id, never by its title or path. Read a note with `read_note` and use its text exactly as given.

## Notes

Ordinary markdown. A task item is a list item with a checkbox: `- [ ] to do`, `- [x] done`.

## Boards

A board is a note whose first line is `<!-- notes.md:board -->`.

- A `# ` heading is a column; a `## ` heading under it is a card; everything up to the next column or card heading is the card's body.
- A card body's first line may be a metadata line of `#tags` and a due date: `#work #urgent 📅 2026-12-31`.
- Inside a card body, headings are `###` or lower, so they never start a new column or card.
- Task items in a card body count as the card's progress.
- A `# Archive` column holds archived cards; the app hides it.

`read_note` also returns a board's columns and cards: title, due date, tags and tasks done out of total.

## Stories

A story is a note whose first line is `<!-- notes.md:story -->`.

- A `# ` heading is a chapter; a `## ` heading is a tile; a bare `##` line is a tile with no title. Tiles before the first chapter have no chapter.
- A tile's tag is its first `#tag`.
- The text between the marker and the first heading is the story's logline.

`read_note` also returns a story's chapters and tiles: title and tag.

This connector can only list and read for now.
