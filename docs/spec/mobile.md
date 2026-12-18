# Mobile

Part of the spec; the index is [`SPEC.md`](../../SPEC.md).

## Mobile

The app must feel good in a phone browser and on a Linux desktop.

- **Viewport:** `<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, interactive-widget=resizes-content">`.
- **No zoom:** pinch and double-tap zoom are turned off (owner decision, 2026-10-29): `touch-action: pan-x pan-y`, plus cancelling Safari's gesture events, since iPhone Safari ignores `user-scalable=no`.
- **Layout:** two panes (list + editor) at ≥ 900px wide, one pane below that. The note header (title, category · status, actions) and the format bar form one block above the note. The header spans the whole width; the format bar is as wide as its buttons and centered, the same for notes and boards. The header ends in a more menu (`⋯`, the shared `Menu`) for what has no button of its own (Find in note, Duplicate, Pin note, and on boards "Open as text" / "Open as board", moved there 2026-11-10 as it is seldom needed). On screens under 600px wide, Export, Export as Word and Delete move from the header into it too, so the title keeps its room next to Tags and the outline (added 2026-11-03; pin and outline swapped 2026-11-10); read-only notes keep Export as `.md` in the header (Export as Word goes in the menu there too). On phones the note slides in from the right and the list from the left.
- **Keyboard (iPhone):** the header and format bar stay at the top while typing, and the note area shrinks to fit above the keyboard with the tapped line in view, like Apple Notes (`ui/keyboardFit.ts`, confirmed 2026-11-02). The app never follows Safari's page panning: after the viewport has been still for 120 ms it sizes itself to the visual viewport, scrolls the caret into view inside its scroller (32px above the keyboard) and undoes Safari's pan with `scrollTo(0, 0)`, so nothing loops. The keyboard height is remembered per orientation (`localStorage`), so from the second time the app shrinks on focus, before the keyboard arrives. (Two earlier tries were dropped: following `offsetTop` hid the tapped line, and scrolling after every resize flickered.)
- **Icons:** ".md" in Source Serif 4, the note text font (changed 2026-11-02; drawn as outlines by `scripts/make-icons.py`). `favicon.svg` is just the text, dark, and light in dark mode; the 32px PNG fallback and the 180px `apple-touch-icon.png` (Safari bookmarks and favorites, square corners) show it on a white tile. The app name "notes.md" (note list, sign-in screen) is in the same serif.
- **Test targets:** a mobile browser on a phone (currently Safari on iPhone); Chromium and Firefox on Linux (Wayland/Hyprland). On Hyprland the app can also run as `chromium --app=<url>`.
