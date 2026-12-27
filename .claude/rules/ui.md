---
paths:
  - "src/ui/**"
  - "src/app.css"
  - "src/editor/widgets.ts"
  - "src/editor/tableWidget.ts"
  - "src/editor/livePreview.ts"
  - "harness/**"
---

# UI and design rules

The UI must look and behave the same everywhere. Before adding any control, look for an existing component that does the job and reuse it; only add a new one when nothing fits, and then use it everywhere that kind of control appears.

**Shared components (`src/ui/`). Use these, never a one-off version:**

| Need | Use |
| --- | --- |
| Rename something (note title, category name) | `InlineName`: edit in place; Enter or leaving saves, Escape cancels. Never a dialog or a "Rename" button. With `wrap`, long names wrap instead of being cut off (board card titles). Non-editable names (General, All notes, read-only notes) use it with `readonly` so they line up. |
| An icon action (pin, delete, back, sort...) | `IconButton` (44×44). Icons come only from `ICONS` in `ui/icons.ts` (drawn by `Icon.svelte`, or `iconSvg()` in editor widgets); add new icons there. No inline `<svg>` anywhere else. |
| Ask for a new name | `NameDialog` (creating things only). |
| A short list of choices under a button (heading levels, New note or board, the note header's more menu, the outline) | `Menu`: opens under its button (above it when there is more room there, as near the bottom of the screen), closes on a tap outside or Escape. |
| Confirm a choice with consequences | `confirm()` only for bulk or hard-to-undo actions (e.g. moving all of a category's notes). |
| Feedback after an action | `Toast`, with Undo for anything undoable. Inside an open dialog, render it in the dialog (the rest of the page can't be tapped then). |
| Pick one filter from a row (categories, board tags) | `Chip` inside a `ChipRow` (wraps on desktop, scrolls sideways on phones). A board's or story's tag filter is `TagFilter`, under the note header, above what scrolls. |
| Swipe actions on a touch screen row | `SwipeItem`: swipe left opens a Delete button to tap (never delete on release); swipe right runs the row's quick action on release: pin in the note list, move to Done on board cards. |

**Same action, same control.** Delete is always the trash `IconButton` (plus `SwipeItem` on touch screens) and offers Undo, or confirms as above. Pin is always the pin icon. If two places do the same thing, they use the same component, icon, wording and order.

**Layout.**
- Any text that can be long (note titles, category names, file names) sits in a `flex: 1; min-width: 0` box with ellipsis, and the full text in a `title` tooltip. Controls next to it are compact (icon buttons), so the text keeps the room: a note card or a 300px sidebar must show at least ~20 characters of a name.
- Buttons that only matter with a mouse show on hover, under `@media (hover: hover) and (pointer: fine)`; touch screens use swipes or another place instead. Every button that shows on hover uses the shared `.reveal` style from `app.css` (`reveal-host` on the item, `reveal` on the buttons, `mouse-only` when touch screens shouldn't show them): it sweeps in from the side, anchored at the item's top right. The text beside the buttons never rewraps or hides under them: each line of it that they reach ends early with an ellipsis, as it already wraps (`InlineName` `lineClip` for wrapping titles, `padding-right` for one-line text), and while any text in the item (a title, a card's body) has focus the buttons slide away (shared, in `.reveal`). All items with hover buttons (cards and tiles, column headers, note list rows, dialog rows, image tiles) behave alike: when you change how one of them shows its buttons, change it for all (`grep -rn reveal-host src/ui`), preferably in the shared `.reveal` style, and check each in the harness.
- Never use text-link buttons ("Rename", "Delete") for actions that have an icon; never let a row of controls squeeze its label.
- Keep it calm: no extra bars or borders when spacing does the job, one accent color for the current choice.
- Motion: interactive elements fade their hover color (`transition` ~120ms); larger moves are 180–220ms slides. `app.css` turns all motion off under `prefers-reduced-motion`.
- Colors, fonts and the scrollbar come from the tokens in `app.css`, each color with a light and a dark value; no hard-coded colors in components (white text on the colored swipe actions and on the dark image view are the exceptions). Font tokens: `--font-body` (note text), `--font-ui` / `--font-heading` (app UI), `--font-mono`.
- Touch targets are at least 44×44px; inputs and the editor use at least 16px text (smaller makes iPhone Safari zoom in on focus).

**Check every UI change visually before committing** with the harness: the real app on a fake Drive with sample notes.

- `npm run shots` takes every scene (list, note, board, story, loading, empty and more) at 1280, 1000 and 390px, light and dark. It fails if the page logs an error.
- Narrow it to what changed, e.g. `npm run shots -- --scene board --view phone,desktop`. `--click "<button name>"` presses something first (repeat for more). All options are at the top of `harness/shoot.mjs`.
- Shoot only the scenes the change affects. Two rounds at most, then list what still looks off.
- Look at `harness/shots/sheet.png` (all in one) first, and open a single screenshot only where something looks off.
- Something the samples don't show (a new kind of content, a longer name)? Add it to `harness/sample.ts`, or a scene to `shoot.mjs`, and keep it there. Don't make throwaway harness pages.
- `npm run harness` serves it for trying things by hand.
