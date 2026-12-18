# notes.md — Spec

What the app does and how it is built: features, storage, stack, milestones and what is still to do. How to work in the repo (golden rules, code layout, UI rules, testing) is in `CLAUDE.md`; setup and deployment are in `README.md`. Each topic lives in one of these files only. The details per topic are in `docs/spec/`.

## Overview

**notes.md** is a web app for writing notes in markdown, with every note stored as a plain `.md` file in the user's Google Drive. It is open source on GitHub in the repo `notes-dot-md`, and runs in the browser on phones and desktop. The golden rules in `CLAUDE.md` hold for everything below.

- Google Drive is the only storage.
- One editing mode: live preview. No toggle between editor and preview.
- GitHub-flavored markdown (GFM), including task lists.
- Notes, task boards (a Trello replacement) and stories (tiles in chapters) are all plain markdown files.

## Tech stack and architecture

The app is a static single-page app that talks to Google Drive straight from the browser. There is no server.

| Layer | Choice |
| --- | --- |
| Build | Vite + TypeScript |
| UI shell (note list, dialogs, toolbar) | Svelte 5 |
| Editor | CodeMirror 6 with `@codemirror/lang-markdown` and the GFM extension from `@lezer/markdown` |
| Code highlighting in fenced blocks | `@codemirror/language-data` |
| Auth | OAuth 2.0 redirect flow for browser apps (`response_type=token`), no library. Changed from the GIS popup token client on 2026-10-29: popups can't hand the token back in iPhone Safari |
| Storage | Google Drive REST API v3 via `fetch` |
| Hosting | GitHub Pages at https://\<username>.github.io/notes-dot-md/, deployed by a GitHub Actions workflow (see README) |

## Where things are

Read the one file your task is about, not all of them. `grep -n '^#' docs/spec/*.md` lists every section.

| File | What it covers |
| --- | --- |
| [`docs/spec/drive.md`](docs/spec/drive.md) | Storage layout, sign-in and tokens, autosave, conflicts, merging |
| [`docs/spec/editor.md`](docs/spec/editor.md) | Live preview rules, tables, paste, images in notes, find, outline; format bar buttons and shortcuts |
| [`docs/spec/notes.md`](docs/spec/notes.md) | List, search, sorting, opening and creating notes, pins, deleting; tags; export and copy |
| [`docs/spec/board.md`](docs/spec/board.md) | File format, board view, card images |
| [`docs/spec/story.md`](docs/spec/story.md) | Stories: tiles and chapters, file format |
| [`docs/spec/mobile.md`](docs/spec/mobile.md) | Phone layout, keyboard, touch |
| [`docs/spec/claude.md`](docs/spec/claude.md) | How Claude writes in the notes; the notes.md connector (M10) |
| [`docs/spec/later.md`](docs/spec/later.md) | Sharing and collaboration (M11) |

## Milestones

Built in this order. Each milestone ends with a working deployed app and its acceptance criteria checked. After M9, work continued from the To do list below. Next are the two To do items marked **(next)**, hidden tag names first, then Word import and export (decided 2026-12-18); then M10, then the To do list again; M11 comes later.

- [x] **M0 Project setup:** Vite + Svelte + TypeScript, ESLint and Prettier, GitHub Actions deploy to GitHub Pages under /notes-dot-md/. *Done when* an empty app shell is live at the Pages URL.
- [x] **M1 Sign-in:** redirect sign-in, sign in and sign out, token renewal. *Done when* sign-in works on desktop and mobile, and a save made more than an hour after sign-in still succeeds.
- [x] **M2 Drive layer:** `drive/notes.ts` with list, read, create, save, rename, move and trash; `Notes/` and the default category folder created on first run. *Done when* a note created in the app appears in Drive as a `.md` file and survives a round trip.
- [x] **M3 Plain editor and saving:** CodeMirror without rendering rules, autosave, save status, conflict dialog. *Done when* edits reach Drive within 3 seconds, and editing the same note on two devices shows the conflict dialog (since 2026-11-03 only when the edits overlap; otherwise they merge).
- [x] **M4 Live preview:** every rendering rule in the editor table, checkbox widgets, list continuation, the `[]` shorthand. *Done when* all rules render, markers reappear on the active line, checkboxes toggle, and a copied checklist pastes into GitHub as `- [ ]` lines. Tested on a phone.
- [x] **M5 Format bar:** all buttons and shortcuts with toggle behavior. *Done when* each button applies and removes its format and the selection survives a tap.
- [x] **M6 Organization:** category filter and management, move note, sort, title search. *Done when* folders in Drive match categories in the app and the sort choice survives a reload.
- [x] **M7 Export and GFM rendering:** export button; rendered tables and images, reference links, escapes and entities (copy stays native, no button). *Done when* the exported file opens unchanged in another editor, and tables and images render in the editor while their text stays plain markdown.
- [x] **M8 Polish:** responsive layout and dark mode pass, favicon. No PWA. *Done when* the app looks and works right in Safari on iPhone and in Chromium and Firefox on Linux, at every width.
- [x] **M9 Task board:** board view for files starting with `<!-- notes.md:board -->`. *Done when* cards can be edited, renamed, added, deleted (to Archive) and dragged between columns on desktop and phone, and every change shows up as the expected lines in the text view.
- [ ] **M10 Claude access (after the two (next) To do items):** the notes.md connector, in the four steps under "The notes.md connector" in [`docs/spec/claude.md`](docs/spec/claude.md). *Done when* Claude can read and edit notes and boards from the Claude app on the iPhone, with every write keeping the file id, never overwriting an edit made elsewhere, and changing only its own lines.
- [ ] **Later — M11 Sharing:** steps 1–3 in [`docs/spec/later.md`](docs/spec/later.md).

## Out of scope and open questions

Out of scope: offline editing (the app needs a network connection), installing it as an app (no PWA, web manifest or service worker; decided 2026-10-30), real-time collaboration, footnotes, GitHub alerts (`> [!NOTE]`), rendering inline HTML, nested categories, and a version history view (Drive keeps revisions).

Open questions:

- [ ] Use a custom domain instead of `<username>.github.io/notes-dot-md/`?

## To do

Open work, roughly in priority order. When an item is done, describe it in the section it belongs to (`docs/spec/`) and remove it here.

- [ ] **Hidden tag names on cards and tiles (next)**: to declutter boards and stories, a card's or tile's tags show as colored dots instead of their `#names`.
  - **Dots:** each card and story tile gets a row of small dots (about 8px) at the right end of its title row, before the ⋯ button: one per distinct tag it has (title or body, not in code), in the order they first appear, in the tag's saved color (the accent color for a tag that isn't saved). More than five show as five dots and "+n". Hovering or long-pressing the row shows the names in a tooltip (`title`). The dots are not buttons. They show in "Titles only" too.
  - **The text is hidden, not changed** (golden rule 1): the `#tag` text in titles and bodies is hidden by a decoration, along with the space after it. A metadata line with only tags takes no room; one with a date shows only the date chip. The reveal rule applies: on the body line with the cursor, and while a title is being edited, the tags show as text. Autocomplete, "Color…", filtering and copy work as now. The left color stripe stays.
  - **Switch:** "Show tag names" in the note header's more menu on boards and stories brings back today's look ("Hide tag names" switches back). Hidden is the default; the choice is remembered on this device (`localStorage`) for all boards and stories. Notes are not affected, and the tag filter chips keep their names.
  - Phone check: typing on a card line next to a hidden tag, and on a line that is only tags (mobile keyboards can misbehave around hidden text).
- [ ] **Word import and export (next)**: bring a `.docx` file in as a note, board or story, and save any document as `.docx`. Conversion runs in the browser (no backend), with its libraries loaded only when used, so the app's start stays as fast. Larger feature: gets a task file first (`docs/tasks/`).
  - **Import:** "Import Word file…" in the New button's menu opens a picker for `.docx` (on iPhone, the Files app). Then a dialog (`NameDialog` with a chip row) asks for the title (the file name without `.docx`, editable, ` (2)` on clashes) and the type: **Note** (default), **Board** or **Story**. Import creates it in the selected category (General under "All notes"), sets its type property and preview line as for any new document, and opens it. A toast says "Importing…", then "Imported" with Undo, which moves the note and its images to the Drive trash. Once "Import from the device" exists, a `.docx` picked or dropped there opens the same dialog.
  - **What converts:** headings 1–6 → `#` to `######`; bold, italic, strikethrough, inline code, links; bulleted and numbered lists, nested, and Word checkboxes → `- [ ]` / `- [x]`; tables → GFM tables (first row as the header, merged cells split, line breaks inside a cell as spaces); images → uploaded to `Notes/.attachments/` and scaled down like pasted images, each on a line of its own; tracked changes as accepted; footnotes → numbered paragraphs after a `---` at the end. Comments, headers and footers, page breaks, fonts, colors and alignment are left out. A file that can't be read (password-protected, old `.doc`) gives an error and creates nothing. Files over 20 MB are refused.
  - **As a board:** the marker line goes on top; Heading 1 → columns, Heading 2 → cards, deeper headings stay inside cards. Text before the first Heading 1 stays as the board's top text; Heading 2s before any Heading 1 get a `# Todo` column put in front of them. A document with no Heading 2 becomes one column per Heading 1 with its text as column text.
  - **As a story:** the story marker on top; Heading 1 → chapters, Heading 2 → tiles; text before the first heading is the intro.
  - **Export:** "Export as Word" next to the `.md` export (a document icon in the header; in the more menu on phones, with Export) on notes, boards and stories, read-only ones too. It downloads `<title>.docx` built from the editor text (unsaved edits included): headings as Word's Heading 1–6 styles (so a re-import gives the same structure), lists, task items as ☐ / ☑, tables, code in a monospace font, links, and images (Drive images fetched through the Drive API; one that fails shows its alt text). Boards and stories leave out the marker line; columns and chapters are Heading 1, cards and tiles Heading 2; a board's Archive column is left out. Tags and due dates stay as plain text. The `.md` file stays the only exact copy (golden rule 1): Word export is a one-way copy for sharing and printing.

- [ ] **Import from the device**: bring markdown files from the phone or computer into the app.
  - **How:** the New menu gets "Import files…" (a file picker for `.md`, `.markdown` and `.txt`, several at once; on iPhone it opens the Files app, iCloud included) and, where the browser can pick folders (desktop Chromium, Firefox, Safari; not iPhone), "Import folder…". Dropping such files on the note list does the same.
  - **Each file becomes a note** with its text exactly as it is (golden rule 1), titled after the file name without the extension (sanitized, ` (2)` on clashes like any note), in the selected category (General under "All notes"). A file whose first line is the board marker becomes a board. Its preview line and board mark are set when it is created.
  - **Folders** (e.g. an Obsidian vault): each top-level subfolder becomes a category (an existing one with the same name, any case, is used); files in deeper folders go into their top-level folder's category; files at the folder's root go to the selected category. Hidden folders (`.obsidian`, `.git`) and other files (images, PDFs) are skipped, so relative image links in imported notes won't show; `[[wiki links]]` stay plain text.
  - **Progress and undo:** a toast counts "Importing 12 of 40…", then says "Imported 40 notes" with Undo, which moves them all to the Drive trash (new categories too, if empty). Files are created a few at a time; one that fails is reported by name, the rest carry on. Files over 1 MB are skipped and named.
- [ ] **Import a Trello board**: in Trello, Menu → Print, export and share → Export as JSON; pick that `.json` file with "Import files…" (recognized by its contents) to make a board note in the selected category, titled with the board's name. It is converted once; nothing stays linked to Trello.
  - Open lists, in Trello's order → `# ` columns; open cards, in order → `## ` cards.
  - Card description → the card body (its `#` / `##` headings moved down to `###`, as for any card body).
  - Labels → `#tags` on the metadata line (name in lower case, spaces as `-`; a label without a name uses its color); due date → `📅 YYYY-MM-DD`.
  - Checklists → task items (`- [ ]` / `- [x]`), under a `### <checklist name>` heading when a card has more than one.
  - Archived cards, and the cards of archived lists → the `# Archive` column.
  - Attachments → markdown links (Trello's own files need a Trello login to open). Comments, members, covers and stickers are left out.
- [ ] **Due soon view**: a view that collects dated cards (and open tasks with dates) from all boards, soonest first, with overdue ones on top.
- [ ] **Image captions**: a short caption under each image on a card's image board, stored as the image's alt text (`![caption](…)`).
- [ ] **More table editing:** drag rows and columns to reorder them, sort by a column, and keep the pipes aligned in the text.
