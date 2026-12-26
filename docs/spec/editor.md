# Editor and format bar

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Editor: live preview

There is one editing mode. The document is markdown text in CodeMirror 6, and a decoration plugin draws it as formatted text (like Obsidian's live preview). Typing ` - [ ]  ` turns into a checkbox right away, and copying it still gives ` - [ ]  `.

Implementation:

- A `ViewPlugin` walks the syntax tree for the visible ranges and builds a `DecorationSet`. Rebuild on `docChanged`, `viewportChanged` and `selectionSet`.
- `Decoration.mark` styles text (bold, heading size). `Decoration.replace` hides syntax markers. `Decoration.replace` with a `WidgetType` draws checkboxes, bullets and rules.
- **Reveal rule:** markers are hidden except on the line(s) the cursor or selection touches. There they show as dimmed text so the user can edit them. Checkboxes are the exception and always render as checkboxes.

Rendering rules:

| Element | Markdown | Rendered as | Markers on active line |
| --- | --- | --- | --- |
| Heading 1–6 | ` #  ` … ` ######  ` | Bold, larger text, size per level | Shown dimmed |
| Bold | `**text**` | Bold | Shown dimmed |
| Italic | `*text*` or `_text_` | Italic | Shown dimmed |
| Strikethrough | `~~text~~` | Struck through | Shown dimmed |
| Inline code | `` `code` `` | Monospace with a tinted background | Shown dimmed |
| Link | `[text](url)`, `[text][label]`, `[label]` | Link-colored text; Ctrl+click or tap opens it. A reference link needs a matching `[label]: url`; otherwise it is plain text in brackets | Shown dimmed |
| Bare URL | `https://…`, `www.…`, `me@example.com` | Link; `www.` opens over https, emails as `mailto:` | Always visible |
| Link definition | `[label]: url` | Small, muted monospace | Always visible |
| Image | `![alt](url)` or `![alt][label]` | The image (http/https only, at most 24em tall). Images in Drive (`https://drive.google.com/file/d/<id>/view`) aren't public, so they are loaded through the Drive API, like card images. No usable source or a failed load shows the alt text in a dashed box | Source shown dimmed, image after it |
| Escape | `\*` | The character, without the backslash | Shown dimmed |
| Entity | `&amp;`, `&#169;` | The character | Shown as typed |
| Tag | `#school`, `#work/notes` (after a space or at a line start; letters, digits, `_ - /`, not only digits) | A label in its saved color (see Tags), else the accent color, in notes and on board cards. Not in code, URLs or HTML | Always the same |
| Bullet list | ` -  ` or ` *  ` | Bullet dot widget | Shown dimmed |
| Numbered list | ` 1.  ` | Number kept, styled | Always visible |
| Task | ` - [ ]  ` / ` - [x]  ` | Clickable checkbox; checked items dimmed and struck | Never: always a checkbox |
| Quote | ` >  ` | Left border, muted text | Shown dimmed |
| Fenced code | ```` ``` ```` | Monospace block, syntax highlighting | Fences dimmed |
| Horizontal rule | `---` | Line widget | Shown dimmed |
| Table | GFM table | Always a table: header row, column alignment from `:--` / `:-:` / `--:`, inline formatting in cells; scrolls sideways when wide. Edited cell by cell (see Tables below) | Monospace text only after "Edit as text", until the cursor leaves it |
| Frontmatter | `---` YAML block at top | Small, muted, foldable | Always visible |

Behavior:

- **Checkbox click:** dispatch a change that swaps `[ ]` and `[x]`. The cursor does not move and the keyboard does not open on mobile.
- **Enter in a list** continues it, including tasks (new line starts with ` - [ ]  `). Use `insertNewlineContinueMarkup`. Enter on an empty item ends the list.
- **Tab / Shift+Tab** indents and outdents list items.
- **Alt+↑ / Alt+↓** move the current list item one line up or down, together with its children. Children are the lines right below the item that are indented further; a blank or unindented line ends them. Blank lines and plain text are passed one line at a time. Moving up from under another item's children jumps above that item; moving down onto an item with children jumps past them. Numbered lists are renumbered. Outside lists the keys move the selected lines. On phones the same moves are format bar buttons. (Added 2026-10-30. Touch-and-hold dragging of list markers was tried and dropped: Safari on iPhone starts selecting text instead.)
- **Shorthand:** typing `[]` right after a list marker expands to ` [ ]  `, and a line starting `-[ ]` is normalized to ` - [ ]  `.
- **Copy and cut** use CodeMirror's default behavior, which copies the document text. Do not add a custom HTML clipboard handler. Copying a rendered checklist must paste as `- [ ] item`.
- **Tables** (like Obsidian, added 2026-10-31) stay tables while editing. Tapping or clicking a cell turns it into a text box with that cell's markdown, and every keystroke writes it back into the cell's place in the line (a `|` typed in a cell is saved as `\|`). Tab / Shift+Tab go to the next / previous cell (Tab in the last cell adds a row), Enter goes to the cell below (a new row from the bottom row), ↑ / ↓ go to the row above or below and out of the table at its edges, Escape goes back to the text after the table. A "+" bar to the right adds a column and one below adds a row (shown on hover with a mouse, and while a cell is being edited). While editing, a tool row adds a row below or a column to the right, deletes the row or column (never the header row or the only column), sets the column's alignment (left / center / right, written as `:--` / `:-:` / `--:`; pressing the current one goes back to the default, since markdown aligns whole columns, not single cells), or shows the table as markdown text ("Edit as text") until the cursor leaves it. A cell's column grows as you type, up to about 20em, then the text wraps. Each change rewrites only the table lines it is about.
- **Text under a table stays text.** In markdown a table runs on until a blank line, so a line typed right under it would become a row. Typing at the table's start or end goes above or below it instead, typing on the line right under it first keeps a blank line, and Enter at the end of a table starts a new paragraph below a blank line.
- **Tapping below the last line** starts a new line there, with the cursor on it, instead of putting the cursor at the end of the last line. After a list, quote or table a blank line goes in between, so the new line is plain text. An empty last line is used as it is.
- **Paste** inserts plain text. An image copied from a web page (Copy Image; the clipboard holds HTML with only `<img>`) pastes as `![alt](url)`. A web address (`http://` or `https://`, nothing else on the clipboard) pasted over selected text makes that text a link, `[text](url)`, with the cursor after it; not when the selection spans lines, has brackets, is in code, or is a link or an address already: then the paste replaces it as usual. Converting other pasted HTML to markdown is a later nice-to-have.
- **Images in notes**: pasting or dropping image files (screenshots, photos, images copied on iPhone, which come without a URL), or picking them with the format bar's image button, uploads them like card images (to `Notes/.attachments/`, scaled down the same way) and puts `![](https://drive.google.com/file/d/<fileId>/view)` on a line of its own where the cursor was. That spot moves along with any typing while the upload runs. A toast says "Adding the image…" until it is in.
- **Find in note**: Ctrl+F (⌘F), or "Find in note" in the note header's more menu, opens a find bar above the text: a field, the number of matches ("2 of 9"), previous and next buttons and a close button. Matches are highlighted as you type (any case, the text as typed, not a pattern) and the first one from the cursor on is shown; Enter / Shift+Enter (also F3 and Ctrl+G) step through them, Escape closes the bar. It only finds; there is no replace. The browser's own find can't be used, since the editor only draws the lines near the screen. For notes and boards opened as text; not in board view.
- **Outline**: jump to a heading in a long note. The note header gets an outline button once the note has two or more headings, in the place the pin button had (the pin moved into the more menu); Ctrl+Shift+O (⌘⇧O) opens it from the text. It lists the headings in order as one line each (ellipsis, the whole heading in a tooltip), as plain text without markers, indented by level from the highest one in the note; the highest level is bold. A heading with a `#tag` is in the first tag's saved color, as in the overview strip. The section at the top of the screen is marked in the accent color and scrolled into view. Picking a heading scrolls it to the top of the note and lights its line up for a moment. With a mouse the cursor goes to the end of the heading, ready to type; on touch screens the cursor stays and the keyboard stays closed. ↑ / ↓ move through the list, Enter jumps, Escape goes back to the text. Lines in code blocks and `#tags` are not headings; headings in quotes and lists are. For notes and boards opened as text (columns and cards are headings there); in board view the same button lists the columns instead (see "Board view").
- **Overview strip**: a note shows its shape beside the scroll bar: a thin strip with a mark for each heading, placed by its height on screen (so tables, images and code take their real room; lines not drawn yet use the editor's estimate); the scroll bar beside it shows the part on screen. A mark's length follows the heading level (H1 longest, H3 and deeper shortest). A heading with a `#tag` takes the first tag's saved color, others are gray, and the current section's mark keeps its color but is thicker and longer. Always shown once the note has a heading; the outline button stays. It only reads the text.
  - **With a mouse:** always shown, about 12px wide. Hovering a mark names its heading in a label colored like the mark, a click jumps there (the same jump and lit line as the outline), and clicking or dragging elsewhere on the strip scrolls there.
  - **Touch screens:** always shown. Grabbing it (a 24px wide area at the edge, narrow so it takes little of the text) scrubs: a bubble names the section under the finger, colored like its mark, and letting go jumps there. A tap without dragging does nothing, so text near the edge can still be selected.
  - `ui/OverviewStrip.svelte` takes a list of marks (`top` 0–1, level, label, tag); the story view gives it its chapters and tiles (see "Story view" in [`story.md`](story.md)), and the board view on phones its columns and cards.
- **No comment shortcut:** CodeMirror's Ctrl+/ (toggle comment, `<!-- -->`) is removed. On Nordic and German keyboards Ctrl+Shift+7 arrives as Ctrl+/, and must make a numbered list.
- **Theme** follows `prefers-color-scheme`, with light and dark styles.
- **Fonts:** note text in a gentle serif (Source Serif 4), headings and app UI in a matching sans (Inter), code in JetBrains Mono (the locally installed JetBrainsMono Nerd Font is preferred when present). Fonts are bundled with the app.

## Format bar

The format bar edits the markdown text through the same commands as the keyboard shortcuts (`editor/commands.ts`, and `editor/lists.ts` for moving and indenting). Every format button toggles.

| Button | Type | Shortcut |
| --- | --- | --- |
| Undo / Redo | First in the bar at 900px and wider. Below that they float over the text instead (see Mobile, "Undo and Redo on phones"). Same history as the keys | Ctrl+Z / Ctrl+Y (⌘Z / ⌘⇧Z) |
| Bold | Wrap `**` | Ctrl+B |
| Italic | Wrap `*` | Ctrl+I |
| Strikethrough | Wrap `~~` | Ctrl+Shift+X |
| Inline code | Wrap `` ` `` | Ctrl+E |
| Link | Wrap as `[text](url)`, cursor placed in `url` | Ctrl+K |
| Heading (H1/H2/H3 menu) | Line prefix ` #  ` / ` ##  ` / ` ###  ` | Ctrl+Alt+1/2/3 |
| Bullet list | Line prefix ` -  ` | Ctrl+Shift+8 |
| Numbered list | Line prefix ` 1.  `, ` 2.  `, … | Ctrl+Shift+7 |
| Checklist | Line prefix ` - [ ]  ` | Ctrl+Shift+9 |
| Quote | Line prefix ` >  ` | Ctrl+Shift+. |
| Code block | Wrap lines in ```` ``` ```` fences | Ctrl+Alt+C |
| Table | Insert an empty table (header row and one row, two columns) on its own lines, with blank lines around it; its first cell opens for typing. Not a toggle | Ctrl+Alt+T |
| Image (notes only) | Pick photos or image files; each goes in at the cursor (see "Images in notes") | — |
| Move up / Move down | Move the list item with its children, or the selected lines | Alt+↑ / Alt+↓ |
| Outdent / Indent | Un-nest or nest a list item; indent other lines | Shift+Tab / Tab |

Toggle behavior:

- **Wrap commands:** wrap the selection. If it is already wrapped, unwrap it. With an empty selection, insert the markers and put the cursor between them.
- **Line prefix commands:** apply to every line the selection touches. If all of them already have that prefix, remove it.
- **Switching list type** replaces the existing prefix. For example, a bullet list becomes a checklist instead of getting both markers. Numbered lists are renumbered in order.
- Buttons call `preventDefault` on `mousedown`/`pointerdown` so the editor keeps focus and the selection.

Placement: at 900px and wider, under the note title. Below 900px, at the bottom of the app right above the keyboard, and only while text is being edited (see Mobile, "Format bar below 900px"). Horizontally scrollable when the buttons don't fit.
