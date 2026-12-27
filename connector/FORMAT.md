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

- Every edit names its place: an exact piece of text (`replace_in_note`), a task's text (`check_task`), a heading (`append_to_note`) or a card or tile (below). It is applied to the note as it is in Drive now, which may have changed since you read it; only the named lines change. Pass no version.
- If the place is missing or occurs more than once, nothing is saved. Read the note again and retry with text taken from what it says now. Never guess.
- `replace_in_note` compares `old_text` exactly, spaces and line breaks included. To insert, include the text next to the place in `old_text` and repeat it in `new_text`.
- A task is `- [ ] text` or `- [x] text` (also with `*`, `+` or `1.`); `check_task` finds it by the text after the checkbox.
- In boards and stories, `replace_in_note` and `check_task` change the text inside a card or tile only. `#` and `##` lines you write there become `###` and `####`. `append_to_note` works on notes only.
- `create_note` needs an existing category; this connector never creates categories, and never deletes or trashes anything.

## Cards and tiles

- `add_card`, `move_card` and `update_card` work on boards; `add_tile`, `move_tile`, `update_tile` and `add_chapter` on stories.
- A card or tile is found by its title as `read_note` gives it, tags in the title included, in any case. The `column` or `chapter` is optional and only narrows the search; exactly one must match, else nothing is saved and the tool says where the title occurs.
- A tile with no title is found by its `chapter` and its position in it, from 1 (`position` in `update_tile`, `tile_position` in `move_tile`), only while it still has no title. A tag given to a tile with no title becomes its title (`## #tag`), as in the app.
- In the tools, chapter `""` is the tiles before the first chapter. `add_tile` adds there when no chapter is given.
- New and moved cards and tiles go at the end of the column or chapter. `position: "top"` puts them first; `after` (a title) right after that card or tile in the target.
- Moving a card to `Archive` archives it, as the app's Delete does. Cards can't be added to Archive, and archived cards can't be changed here.
- `update_card` and `update_tile` change the title and the first tag (in the title; it sets the color), and `update_card` the due date (`YYYY-MM-DD`, or `""` to remove it). Other tags and the body are changed with `replace_in_note`.
- `add_chapter` adds an empty chapter at the end, or, with `after` (a tile title), right after that tile: the tiles after it in its chapter then belong to the new chapter.
- Columns can't be added, renamed or moved, and chapters can't be renamed or moved, with this connector.
