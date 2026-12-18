# Format bar above the keyboard on phones

<!-- To do item "Format bar above the keyboard on phones" in SPEC.md. Approve, then build in a fresh session with Opus (it touches the keyboard fit and the note pane in Workspace.svelte). -->

**Goal:** on screens under 900px the format bar shows only while text is being edited (a note, a board card's body, a story tile's body) and sits at the bottom of the app, right above the iPhone keyboard, like Apple Notes and Bear. With the keyboard closed it is gone and the note header is alone at the top. Desktop (900px and up) is unchanged.

**Read:** `docs/spec/mobile.md` "Layout" and "Keyboard"; `docs/spec/editor.md` "Format bar" (Placement); `src/ui/keyboardFit.ts`; `src/ui/Toolbar.svelte` (its styles); in `src/ui/Workspace.svelte` the note pane's markup and styles around the three `<Toolbar>`s; `src/ui/Toast.svelte` (position); `src/ui/Menu.svelte` (how it opens above its button); `Board.svelte` `pickDueDate`.

**Touches:** `src/ui/Toolbar.svelte` and `src/ui/Workspace.svelte` (styles only, plus a class or attribute if needed); `src/ui/keyboardFit.ts` (one attribute, decision 5) and `keyboardFit.test.ts`; `src/ui/Toast.svelte` (decision 6); `src/app.css` if a shared token is needed; `harness/shoot.mjs` (a scene with the cursor in the note on a phone); `docs/spec/mobile.md`, `docs/spec/editor.md`, `SPEC.md` (remove the To do item).

**Decisions:**

1. **Same DOM, CSS only.** The `<Toolbar>`s stay where they are in Workspace, so nothing remounts and the editor keeps focus. Under 900px the note pane (already a flex column) puts the bar last with `order`, under the note, board or story. The app's height already ends at the keyboard (`keyboardFit` sizes the shell to the visual viewport), so "last in the pane" is "right above the keyboard"; nothing is `position: fixed`.
2. **Shown while editing, by `:has()` and `:focus-within`, no JS state.** Under 900px the bar is `display: none` unless the pane has focus in a CodeMirror editor (`.cm-editor:focus-within`: the note, a card body, a tile body, a column or chapter intro) or in the bar itself (its heading `Menu`, a button). Focus changes and style happen in the same frame, so moving from one card to the next doesn't flicker, and the bar is laid out before `keyboardFit` measures the caret (its `reveal()` forces layout). Safari has had `:has()` since iOS 15.4.
3. **Not shown** for titles (`InlineName`: note, card, column, chapter), the find bar, dialogs, or read-only notes; the format bar can't act on those. The board's due date picker (its date input) counts as editing, so the bar doesn't drop out under the date wheel.
4. **Looks:** full width, the page background, a 1px top border from the border token, buttons as now (44px targets), scrolling sideways when they don't fit, Undo/Redo first. No slide-in animation: it appears with the keyboard, which already moves.
5. **Safe area:** with the keyboard open the bar sits on it; with a hardware keyboard (no on-screen keyboard) it sits at the bottom of the screen and needs `env(safe-area-inset-bottom)` padding for the home indicator. `keyboardFit` sets `data-keyboard` on the shell while it has fitted to an on-screen keyboard; the bar takes the safe-area padding only without it. Nothing else in `keyboardFit` changes.
6. **Toasts** sit above the bar while it shows (the bar's height as a CSS variable, set on the shell under the same `:has()` rule), so Undo stays tappable. The phone New button is on the list, not the note, so it is not affected.
7. **The caret is never under the bar:** the note scroller ends where the bar begins (the bar is in the flow), so `reveal()` and CodeMirror's own scrolling already keep the caret above it. If a test on the iPhone shows otherwise, fix it in `reveal()`'s box, not with extra padding.
8. **Desktop under 900px** (a narrow Chromium window) follows the same rule: the bar shows while the cursor is in the text. No pointer-type check, so the rule stays one width.

**Acceptance:**

- Unit test: `keyboardFit` sets and clears `data-keyboard` on the shell as the keyboard opens and closes (the existing test setup).
- Harness: `npm run shots -- --view phone` shows no bar in the note, board and story scenes; a new phone scene with the cursor in the note shows the bar at the bottom; the desktop shots are unchanged.
- By hand on the iPhone: tap into a note: the bar appears right on the keyboard, with no gap and no jump; type to the bottom of a long note: the caret stays above the bar; lists (Enter continues, the move and indent buttons), a table cell, the heading menu (opens above its button) and the image button all work from there; tap Done or scroll the keyboard away: the bar goes with it; a board card and a story tile body show it, their titles don't; the due date button opens the picker and the bar stays; rotate with the keyboard open; an Undo toast shows above the bar. With a hardware keyboard the bar sits above the home indicator.
- Desktop at 1280px and 1000px: the bar under the header, as now.

**Out of scope:** any other change to the bar's buttons or order, a different layout for iPad or landscape phones, changing how `keyboardFit` measures or settles.

**Question for the owner:** on phones, after dragging a board card the cursor is in no text, so the bar (and its Undo) is hidden. A dragged card shows no toast (only a swipe to Done does), so on phones a drag could not be undone. Should a drag show a "Moved to …" toast with Undo, like the swipe, or should the bar show for a few seconds after it?
