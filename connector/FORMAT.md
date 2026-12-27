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

## Writing

- Every edit names its place: an exact piece of text (`replace_in_note`), a task's text (`check_task`) or a heading (`append_to_note`). It is applied to the note as it is in Drive now, which may have changed since you read it; only the named lines change. Pass no version.
- If the place is missing or occurs more than once, nothing is saved. Read the note again and retry with text taken from what it says now. Never guess.
- `replace_in_note` compares `old_text` exactly, spaces and line breaks included. To insert, include the text next to the place in `old_text` and repeat it in `new_text`.
- A task is `- [ ] text` or `- [x] text` (also with `*`, `+` or `1.`); `check_task` finds it by the text after the checkbox.
- In boards and stories, `replace_in_note` and `check_task` change the text inside a card or tile only. `#` and `##` lines you write there become `###` and `####`. Columns, cards, chapters and tiles themselves (adding, moving, renaming) can't be changed with this connector yet, and `append_to_note` works on notes only.
- `create_note` needs an existing category; this connector never creates categories, and never deletes or trashes anything.
