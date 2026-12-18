# Google Drive, saving and conflicts

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Google Drive storage and auth

Notes live in a `Notes/` folder in My Drive, one `.md` file per note and one subfolder per category. The app uses the full `drive` scope (`https://www.googleapis.com/auth/drive`), so notes created by other tools show up. It is a restricted scope, which works for personal use in testing mode but shows an "unverified app" warning. The app only reads and writes the `Notes/` folder.

```
My Drive/
  Notes/                 app root, created on first sign-in
    General/             default category (called Inbox before 2026-10-30)
    School/
    Projects/
      Drive layer.md
```

Storage rules:

- A note is one file. Filename = `<title>.md`, mimeType `text/markdown`.
- A category is a direct subfolder of `Notes/`. One level only in v1.
- Tag every file and folder the app creates with `appProperties: { app: "mdnotes" }`.
- Find the root on start with `name='Notes' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`. Cache its id in `localStorage`.
- Sanitize filenames: strip `/ \ : * ? " < > |`, and add `  (2) ` on duplicates.

Token handling:

- Sign in by redirecting to Google's OAuth page (`response_type=token`). Google sends the user back with the token in the URL fragment; read it, check the `state` value, and remove it from the URL right away. Tokens last about an hour.
- A returning user (remembered login hint) is signed in automatically on page load with one `prompt=none` redirect, which has no UI. If Google needs a click, show the sign-in button. That first page load only fetches a small entry script (a few kB) that starts the redirect; the app itself is loaded when the page stays (after Google sends the user back, or when there is no remembered account).
- On a 401 or an expired token, requests wait and a "Session expired · Continue" banner appears. Renewing is a `prompt=none` redirect; it also happens on its own when the user returns to the app with less than 5 minutes left on the token.
- Before any redirect, keep the open note and unsaved text in `sessionStorage` and restore it afterwards (also done when the page is hidden, since iOS may discard background tabs).

Because the full scope is used, `Notes/` can contain files the app did not create: `.md` files uploaded by hand or written by other tools, and also non-markdown files and shortcuts. The note list shows only markdown files and ignores the rest.

## Saving and conflict handling

The app autosaves. These rules carry out golden rule 3 (never lose text, never silently overwrite a newer version).

- **Autosave** 2 seconds after the last keystroke, plus on Ctrl+S, on editor blur, and when the page becomes hidden (`visibilitychange`).
- **Save status** in the note header, under the title next to the category: Saved · Saving… · Unsaved changes · Couldn't save.
- **Word count**: after the save status, e.g. "Saved · 312 words", for notes (not boards). It counts words as read: markdown markers, checkboxes, link and image addresses and comments are left out. Updated once typing pauses (300 ms).
- **Conflict check:** store the file's `version` from the last load or save, and the text as loaded or saved (the base). Before each save, fetch `fields=version,modifiedTime`. If the version changed and the content did too (a rename alone also bumps it), merge the edits before saving.
- **Merging edits** (added 2026-11-03; step 3 of sharing): a three-way merge of the base, mine and theirs (`editor/merge.ts`, no library), line by line. Edits to different lines are both kept, even on neighboring lines (two devices ticking off two tasks next to each other). Where both changed the same lines, it compares the words in them: edits to different words with at least one unchanged word or space between them are both kept. The editor then shows the merged text, changing only the words that differ, so the cursor stays where it was and Undo doesn't take the other device's edits back. The version is checked once more and the merged text saved. The same applies to boards (two devices moving different cards).
- **Conflict dialog:** only when the edits overlap (the same word, words right next to each other, both adding text at the same place, or one deleting a line the other edited), nothing is saved and a dialog says both changed the same lines and offers three choices: Load theirs (Undo brings mine back), Keep mine (overwrite), Save mine as a copy.
- **On window focus,** re-check the open note. If it changed elsewhere and there are no unsaved local edits, reload it silently.
- **Network errors:** retry with backoff (2 s, 5 s, 15 s), then show "Couldn't save" with a retry button.
- **Leaving the page** with unsaved changes triggers the browser's `beforeunload` warning.
