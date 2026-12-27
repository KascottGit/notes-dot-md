# Task board

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Task board (Trello replacement)

A board is just another markdown note, shown as columns of cards. The same file still opens in the normal editor, and Claude or any other tool can edit it as text. Every card holds full markdown: text, subtasks, images, code, tables. (Format decided 2026-10-31.)

File format:

```markdown
<!-- notes.md:board -->

# Todo

## Write internship report
#school 📅 2026-11-03

Description of the task.

- [ ] Outline
- [ ] First draft

More details.

## Email supervisor
#school

# Ongoing

# Done
```

- **Board marker:** a file whose first line is `<!-- notes.md:board -->` opens in board view by default; "Open as text" in the note header's more menu shows it as text. The board's name is the note title (the filename), as for any note.
- **Columns** = `# ` headings, in file order. Empty columns are allowed. A space must follow the hashes (as in `# Todo`), so `#tag` is never a column or card.
- **Cards** = `## ` headings under a column. The card title is the heading text.
- **Card body** = every line after the card heading up to the next `#` or `##` heading. Any markdown is allowed, with no indentation needed. Headings inside a card start at `###`.
- **Metadata line (optional):** the first non-empty line of the body, if it holds only `#tag` labels and a due date `📅 YYYY-MM-DD`. Tags get the tag style (as everywhere); the due date shows as a chip: red when overdue, amber when due today (by the device's date), gray otherwise and for cards in the done column. The date picker in the app inserts the `📅` date, so nobody has to type the emoji.
- **Done** = the card is in the board's last column (not counting `# Archive`). Cards have no checkbox of their own; task items inside the body are normal checkboxes. The card shows their progress, e.g. "1/2".
- **Text outside cards** (between the marker and the first column, or between a column heading and its first card) is kept as it is and shown at the top of the board or column.
- **New board** (Board in the New button's menu) creates a file with Todo / Ongoing / Done columns.
- **Images:** uploaded to a card's image board (see "Image attachments on cards" below), or any image URL, as in notes.

### Board view

A board file opens in its own view, not the note editor, with the rules below. The file is still one markdown string: every edit, drag or rename changes only the lines it touches and saves the whole file with the usual conflict check. The "open as text" toggle shows the same file in the normal editor, where any edit is allowed.

**Cards**
- Each card is a box with the title on top and the body below. The body is rendered as markdown with the same live preview as notes (its own small CodeMirror view on the card's lines), so checkboxes toggle and the reveal rule applies. A card's editor is made when the card comes within about a screen of what shows (until then its text shows as it is), and a card keeps its editor when other cards are added, moved or archived, so large boards open and change quickly.
- **Editing in place:** tapping or clicking the body puts the cursor there. Edits go straight back into the card's lines in the file. The format bar sits under the header as for notes and acts on the card that has (or last had) the cursor. On boards it offers headings 3–6 and adds a due date button.
- **Copy and paste** work as in the normal editor: copying gives the markdown text, and pasting inserts plain text.
- **Undo and redo**: a board has one history for the whole file, not one per card. The format bar's Undo and Redo, and Ctrl+Z / Ctrl+Y (⌘Z / ⌘⇧Z) in a card or with no text field focused, take back the last change to the board whatever it was: typing in any card, a drag, an archive, a rename, a new card or column. A run of typing is one step; every other change is a step of its own. Edits merged in from another device are not undone. On phones, Undo and Redo float over the board instead of sitting in the format bar (see Mobile, "Undo and Redo on phones").
- **Title:** edited with `InlineName` (one line). Enter or leaving saves, Escape cancels. It writes only the text after `## `. `#tags` in a title count as the card's tags but are not shown, nor the space after each (the card's color stripe and the tag filter still use them); they show as plain text while the title is being edited. Tags in the body always show as tags in their colors. Tapping a title selects all of it; a second tap or click puts the cursor there.
- **Card colors:** a card's color is its first tag's saved color, shown as a stripe down its left edge; a card without a tag, or whose first tag isn't saved, has none. "Tag…" in the card's ⋯ menu lists the saved tags in their colors (the current one marked), then the board's tags with no color yet (an empty ring; picking one also saves it with the next free color), and "New tag…". Picking one makes it the card's first tag by putting it in the title (tags in the title come first): it replaces the title's first tag, or goes at the end of the title (a tile with no title gets `## #tag`). Tags in the body are left alone, so a card with a body tag keeps it as a second tag. Only that tag's text changes. Story tiles work the same way.
- **Card actions:** a ⋯ `IconButton` on each card (on hover with a mouse, always on touch screens) opens its menu: Tag…, Move to top and Move to bottom (within its column; each left out when the card is already there), Move to… (lists the columns, its own marked; picking another moves the card to the top of that column, with an Undo toast) and Delete card. With a mouse, the hover buttons never rewrap the title: the title lines beside them end early with an ellipsis, each line on its own (the lines below stay whole), and the task count moves aside to make room for them. While the card's title or body has focus, they slide away, so nothing is cut short while typing. Delete moves the card's lines into a hidden `# Archive` column at the end of the file, with Undo: from that menu, or on touch screens a swipe left that opens a Delete button to tap (`SwipeItem`, as in the note list; added 2026-11-03; not while the card is being dragged); on touch screens, a swipe from left to right past the threshold moves the card to the top of the last column (Done), with Undo, like pinning in the note list (a green action with a check and the column's name; not for cards already there), and new card (at the bottom of each column; its title field gets focus).
- **Titles only** (in the note header's more menu; "Show whole cards" switches back): every card shows only its title row (with its task count and images button), so a long board fits on a few screens for reordering on the phone. Not saved; it resets when the board is opened again. Stories have the same switch (see story.md).
- **Archive**: when the Archive column has cards, an "Archive (n)" button after "Add column" opens a dialog listing them (title and first line, oldest first). Each has a restore `IconButton` that moves the card's lines to the end of the board's first column, with an Undo toast inside the dialog. A card can also be deleted for good: the trash `IconButton` on hover with a mouse, or swipe left on touch screens (`SwipeItem`). Its lines leave the file and its card images go to the Drive trash, with Undo (the lines and images come back).

**No headings that split a card.** A `#` or `##` line inside a card body would start a new column or card, so the card editor never creates one:
- Typing `# ` or `## ` at the start of a line turns into `### `, and so does a line that is just `##` (a tile with no title in a story). Pasted text has its headings moved down two levels (`#` → `###`, `##` → `####`, capped at `######`). Lines inside fenced code blocks are left alone, because they are not headings.
- The heading buttons in the card's format bar offer levels 3–6 only.
- A newline typed or pasted into the title field ends the edit instead of entering the title.
- This is the one place where the app changes text as it is entered. Rendering still never changes the text (golden rule 1).
- Other tools editing a board should follow the same rule (see "Claude access").

**Drag and drop**
- A card is dragged by its title row (on touch, press and hold for about 300ms, so scrolling still works). The body is for editing, not dragging.
- Dropping moves the card's exact lines (heading + body) to the new place, then saves. Nothing else in the file changes.
- While dragging, the board scrolls when the card nears an edge.
- Columns are dragged by their heading to reorder them, with a mouse or (press and hold) on touch: sideways on desktop, up and down on phones where they are stacked. This moves the column's lines.

**Columns**
- **Rename:** tap or click the column title (`InlineName`). It writes only the text after `# `. "Archive" is refused, since that name hides a column.
- **Add:** "Add column" after the last column adds `# Untitled` before the hidden Archive and puts the cursor in its title.
- **Jump to a column**: the outline button in the note header (shown with two or more columns; Ctrl+Shift+O, also from inside a card) lists the columns in order, the Archive left out, each with its number of cards shown (the tag filter counts). The first column in view is marked. Picking one scrolls it to the start of the board, sideways on desktop and down on phones, and rings it in the accent color for a moment. Columns only, not cards.
- **Delete:** the trash `IconButton` in the column header (on hover with a mouse, always on touch). The column's cards move to the Archive column in order, and any text between its heading and first card becomes an archived card with the column's title, so no text is lost. A column with cards asks to confirm first; either way there is an Undo toast.

**Image attachments on cards**
- Each card has an attachment (paperclip) `IconButton` next to its ⋯ button. With images it always shows, with their count; without, it shows on hover with a mouse and always on touch screens. It opens the card's image board: a dialog titled with the card's title.
- **The image board** shows the card's images as a tidy grid in their order. Images are added by pasting (Ctrl+V; on iPhone, long-press and Paste), by dropping image files on it, or with an "Add photo" button (the photo library or camera on phones, a file picker on desktop). Several at once is fine; each shows as a placeholder tile while it uploads. Drag a tile to reorder (with a mouse, just drag; on touch, press and hold first). Images only (PNG, JPEG, GIF, WebP). Captions are not part of this step.
- **Viewing large**: tapping (or clicking) a tile, without dragging, shows the image as large as fits on a dark full-screen view inside the dialog, with "2 / 5", previous and next buttons (and the arrow keys), the trash button and a close button. Escape closes the large view first, then the dialog.
- **Removing**: the trash `IconButton` in the large view, and on each tile on hover with a mouse. It removes the image line from the card and moves the file to the Drive trash, with an Undo toast (shown inside the dialog) that takes the file back out and puts the image back in its place. After a removal the large view shows the next image, or closes when none are left.
- **Files:** images are uploaded to `Notes/.attachments/` in Drive (created when first needed; folders whose name starts with `.` are never categories). Each image file is marked with the note or board it was added to (`appProperties.note = <its file id>`, since 2026-11-10), in notes and on cards alike, so it can follow that note to the trash. Photos larger than 2048px on the long side, or over 2 MB, are scaled down and saved as JPEG (quality 0.85) before uploading; smaller images are uploaded as they are.
- **In the markdown:** each image is one line at the end of the card body, `![](https://drive.google.com/file/d/<fileId>/view)`, after a blank line. So attachments move and archive with their card, the order is the line order, and Claude or other tools can see them. The card's body editor doesn't show these lines (the board splits them off and puts them back when the body changes); the text view shows them as they are.
- **Showing images:** Drive images are not public, so the app downloads each one through the Drive API with the user's token and shows it from memory (kept for the session).

**Filter by tag**
- When cards use `#tags` (in the title or body, not in code), a centered row of chips above the columns shows "All cards" and each tag with how many cards have it, most used first, then the board's saved tags that no card uses yet (with 0), and last an "Edit tags" chip (not on read-only boards) that opens the Tags list (see "Tags" in [`notes.md`](notes.md)). Choosing a tag shows only the cards that have it (any case); choosing it again or "All cards" shows all. Column counts show the cards shown.
- On phones, where the columns are stacked and the page scrolls, the row floats over the top, outside what scrolls: its chips sit over the cards with no band behind them, scrolling down moves them up by their margin until they meet the note header, and they don't follow an overscroll; and jumps to a column or card land below it. On desktop the board doesn't scroll down, so it stays there anyway.
- The filter is not saved; it resets when the board is opened again.
- A card added while filtering gets the tag as its first line, so it doesn't vanish.
- Drag and drop still works while filtering: a card dropped between shown cards lands between them in the file, with hidden cards kept in place.

**Layout**
- **Desktop (≥ 900px):** like Trello. Columns side by side, about 280px wide, and the board scrolls sideways. Each column scrolls on its own when it is taller than the screen. Cards show their full body.
- **Phone (< 900px):** vertical. Columns are stacked top to bottom as sections, each with its heading and then its cards, full width. The whole page scrolls as one list.
- **Overview strip (phones):** where the columns are stacked, the strip from a long note (see "Overview strip" in [`editor.md`](editor.md)) shows each column as a long mark and each shown card as a shorter mark in its first tag's color; jumping to a card lights it up. On desktop the board scrolls sideways and the board doesn't scroll down, so it doesn't show.
