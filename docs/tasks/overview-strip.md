# Overview strip

<!-- Grew out of the colour strip in docs/tasks/story.md. Build this first; story step 3 reuses it. -->

**Goal:** a long note shows its shape beside the scroll bar: a thin strip with a mark for each heading, placed where the heading is in the note. You see where you are and jump to a section with one tap or drag, on the iPhone as well as on desktop. Stories use the same strip, with a mark per tile.

**Read:** `src/editor/outline.ts` (`outline()`, the current section, jumping and lighting the line); `docs/spec/editor.md` "Outline"; `docs/spec/notes.md` "Tags" (tag colours); `src/ui/keyboardFit.ts`.

**Touches:** new `ui/OverviewStrip.svelte`, `editor/outline.ts` (heading positions, a heading's tag), the note view in `ui/Workspace.svelte`, `app.css` (tokens if needed), `harness/sample.ts` (a long note with many headings) + `shoot.mjs` (scene), `docs/spec/editor.md`.

**Decisions:**

1. **Marks are placed by height on screen, not by line number,** so tables, images and code blocks take their real space. Positions come from CodeMirror's line heights (`lineBlockAt(pos).top / contentHeight`) and update when the layout changes. Lines that aren't drawn yet use CodeMirror's estimates, which is good enough.
2. **The mark length follows the heading level** (H1 longest, H3 and deeper the shortest) so the structure is readable without text. A heading with a `#tag` takes that tag's colour, otherwise it is neutral. The current section is in the accent colour. That is the same colour rule as story tiles (first tag decides).
3. **A translucent band shows the visible part** of the note, like a minimap.
4. **Desktop (mouse):** always shown, about 12px wide, right of the text column and next to the scroll bar. Hovering a mark shows the heading text in a small label, a click jumps there (the same jump and line highlight as the outline menu), and dragging along the strip scrolls.
5. **Touch screens:** an always-visible strip at the edge competes with text selection, so it appears while scrolling and fades out 1.5s after scrolling stops. Grabbing it (a 44px wide area while visible) turns it into a scrubber: a bubble shows the heading you're over, and letting go jumps there. Tapping without dragging does nothing, to avoid accidental jumps.
6. It is shown only once the note has two or more headings (the same rule as the outline button) and is taller than two screens. The outline menu stays; the strip is a second way in, not a replacement.
7. **Text view only decorates:** the strip reads the document and never changes it. Hidden under `prefers-reduced-motion` fades: it simply shows and hides.
8. **One component for notes and stories.** It takes a list of `{ top, level, label, color }` marks and the visible band; notes build that from headings, stories from chapters (as headings) and tiles (as tag-coloured marks).

**Steps:** *(Done.)* one commit: positions and tags in `outline.ts` with unit tests, the component, wiring into notes, harness scene, spec.

**Acceptance:**

- Unit tests: a heading's tag and level come out right; headings in code blocks don't count (already covered by `outline()`).
- Harness: long note on desktop light and dark, and phone while scrolling (`npm run shots -- --scene long`).
- By hand, desktop: hover shows names, a click jumps and lights the line, the band follows scrolling. iPhone: the strip appears while scrolling and hides after, the scrubber bubble shows headings, letting go jumps; selecting text near the right edge still works; the keyboard doesn't push it out of place.

**Out of scope:** showing words or a scaled-down copy of the text in the strip; boards (they already show their columns).
