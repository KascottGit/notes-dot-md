# Sharing and later ideas

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Later phase: sharing and collaboration

Sharing can stay clean because Drive already handles it; real-time co-editing cannot, because it needs a server. Build it one step at a time and stop when it is good enough.

| Step | What it adds | How | Backend needed |
| --- | --- | --- | --- |
| 1. Drive-native sharing | Share a note or category with someone by email, as viewer or editor | Drive `permissions.create`. How a shared note shows up in the recipient's notes.md is decided when this is built | No |
| 2. Read-only public link | A URL anyone can open to read a note | Set the file to "anyone with the link" and open it on a `/view/<fileId>` route, read with an API key | No |
| 3. Take-turns collaboration | Two people edit the same note at different times, and non-overlapping edits merge automatically | Done (2026-11-03): see "Merging edits" in "Saving and conflict handling" | No |
| 4. Real-time co-editing | Live cursors and simultaneous typing, like Google Docs | Yjs CRDT with the `y-codemirror.next` binding and a WebSocket relay (self-hosted `y-websocket` or a hosted service). Drive keeps the saved `.md` snapshot | Yes |

Recommendation: steps 1–3 fit the no-backend design. Step 4 is only worth it if live co-editing turns out to be a real need.

What v1 should already do so this stays easy:

- Keep the text as loaded from Drive (the base) next to the edited text. Merging edits uses it.
- Do not assume the user owns every file. Read `capabilities.canEdit` and show a read-only mode when it is false.
- Keep sharing out of the note text. Permissions live in Drive, not in the markdown.
