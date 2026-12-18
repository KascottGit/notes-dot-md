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
| [`docs/spec/notes.md`](docs/spec/notes.md) | List, search, sorting, opening and creating notes, pins, deleting; tags; export and copy; importing files, folders and Word files |
| [`docs/spec/board.md`](docs/spec/board.md) | File format, board view, card images |
| [`docs/spec/story.md`](docs/spec/story.md) | Stories: tiles and chapters, file format |
| [`docs/spec/mobile.md`](docs/spec/mobile.md) | Phone layout, keyboard, touch |
| [`docs/spec/claude.md`](docs/spec/claude.md) | How Claude writes in the notes; the notes.md connector (M10) |
| [`docs/spec/later.md`](docs/spec/later.md) | Sharing and collaboration (M11) |

## Milestones

Built in this order. Each milestone ends with a working deployed app and its acceptance criteria checked. After M9, work continued from the To do list below. Next is M10, then the To do list again; M11 comes later.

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
- [ ] **M10 Claude access (next):** the notes.md connector, in the four steps under "The notes.md connector" in [`docs/spec/claude.md`](docs/spec/claude.md). *Done when* Claude can read and edit notes and boards from the Claude app on the iPhone, with every write keeping the file id, never overwriting an edit made elsewhere, and changing only its own lines.
- [ ] **Later — M11 Sharing:** steps 1–3 in [`docs/spec/later.md`](docs/spec/later.md).

## Out of scope and open questions

Out of scope: offline editing (the app needs a network connection), installing it as an app (no PWA, web manifest or service worker; decided 2026-10-30), real-time collaboration, footnotes, GitHub alerts (`> [!NOTE]`), rendering inline HTML, nested categories, and a version history view (Drive keeps revisions).

Open questions:

- [ ] Use a custom domain instead of `<username>.github.io/notes-dot-md/`?

## To do

Open work, roughly in priority order. When an item is done, describe it in the section it belongs to (`docs/spec/`) and remove it here.

- [ ] **Calmer list header**: the top of the note list keeps the app name (and the DEV badge) and puts everything else behind one account `IconButton` at the right (a new person icon in `ICONS`), opening a `Menu`: the signed-in address as its small heading, then **Recently deleted** and **Sign out** (with its unsaved-changes check, as now). The trash and sign-out icon buttons and the email beside the name go away. The same at every width ("look the same everywhere"); update "Account" and "Recently deleted" in [`docs/spec/notes.md`](docs/spec/notes.md).
- [ ] **Format bar above the keyboard on phones**: below 900px, the format bar shows only while text is being edited (a note, a board card, a story tile) and sits at the bottom of the app, directly above the iPhone keyboard (where `keyboardFit.ts` already ends the app), like Apple Notes and Bear; with the keyboard closed it is hidden and the note header stays alone at the top. Desktop keeps it under the header. A larger, risky change (the keyboard is the touchiest part on iPhone, and hidden text can upset it): first a task file from `docs/tasks/TEMPLATE.md`, built with Opus, and checked on the iPhone (typing, the caret never under the bar, lists and tables, rotating, a hardware keyboard).
- [ ] **Regrouped New menu, one file import**: the New button's menu has two groups (`Menu`'s `group` headings): **New** with Note, Board and Story, and **Import** with **From files…** and, where the browser can pick folders, **From folder…**. Each import item has a short grey hint line under its label: "Markdown, text, Word" for files (Trello added with its import), "Markdown and text, as categories" for folders. "Import Word file…" goes away: **From files…** is the one picker for every kind of file the app imports, and each picked file goes the way its contents say (`.md` / `.markdown` / `.txt` as notes, a `.docx` to the Word dialog, later a Trello `.json` to a board). Dropping files on the page does the same. Picking several files at once: the text files import together as now, and each `.docx` opens its dialog in turn after them. A file of no kind the app imports is named in the final toast like an unreadable one. On phones the menu has 4 items.
- [ ] **Import a Trello board**: in Trello, Menu → Print, export and share → Export as JSON; pick that `.json` file with "From files…" (recognized by its contents) to make a board note in the selected category, titled with the board's name. It is converted once; nothing stays linked to Trello.
  - Open lists, in Trello's order → `# ` columns; open cards, in order → `## ` cards.
  - Card description → the card body (its `#` / `##` headings moved down to `###`, as for any card body).
  - Labels → `#tags` on the metadata line (name in lower case, spaces as `-`; a label without a name uses its color); due date → `📅 YYYY-MM-DD`.
  - Checklists → task items (`- [ ]` / `- [x]`), under a `### <checklist name>` heading when a card has more than one.
  - Archived cards, and the cards of archived lists → the `# Archive` column.
  - Attachments → markdown links (Trello's own files need a Trello login to open). Comments, members, covers and stickers are left out.
- [ ] **Due soon view**: a view that collects dated cards (and open tasks with dates) from all boards, soonest first, with overdue ones on top.
- [ ] **Image captions**: a short caption under each image on a card's image board, stored as the image's alt text (`![caption](…)`).
- [ ] **More table editing:** drag rows and columns to reorder them, sort by a column, and keep the pipes aligned in the text.
