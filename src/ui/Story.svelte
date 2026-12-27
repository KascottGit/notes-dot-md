<!--
  Story view (SPEC "Story view"): the note's markdown shown as one column of
  tiles, split by chapter headings. The file stays one markdown string; every
  edit, drag or rename changes only its own lines and goes out through onEdit.
  Tiles are board cards (BoardCard); the text helpers are in editor/story.ts.
-->
<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { StateCommand } from '@codemirror/state';
  import {
    cardKeys,
    filterTags,
    hasTag,
    moveCard,
    replaceBody,
    type BoardCard as Tile,
    type CardRef,
    type KeyedCard,
    type Span,
  } from '../editor/board';
  import type { Heading, Outline } from '../editor/outline';
  import type { Editor } from '../editor/setup';
  import {
    deleteChapter,
    deleteTile,
    insertChapter,
    insertTile,
    moveChapter,
    parseStory,
    renameChapter,
    renameTile,
    setTileTag,
  } from '../editor/story';
  import type { TagColors } from '../store/tagColors';
  import ActionMenu, { colorCurrent, colorItems, type ActionItem } from './ActionMenu.svelte';
  import BoardCard from './BoardCard.svelte';
  import CardBody from './CardBody.svelte';
  import Chip from './Chip.svelte';
  import ChipRow from './ChipRow.svelte';
  import IconButton from './IconButton.svelte';
  import InlineName from './InlineName.svelte';
  import OverviewStrip, { type StripMark, type StripState } from './OverviewStrip.svelte';

  interface Props {
    text: string;
    readOnly: boolean;
    /** The new text of the whole file. */
    onEdit: (text: string) => void;
    onSave: () => void;
    onToast: (message: string, undo?: () => void) => void;
    /** The story's saved tags and their colors (its Tags list). */
    tagColors: TagColors;
    /** Ask for a new tag (saved with a color); `use` gets it once it is saved. */
    onNewTag: (use: (tag: string) => void) => void;
    /** Save a tag that is in the text but has no color yet, with the next free color. */
    onSaveTag: (tag: string) => void;
    /** Open the Tags list. */
    onEditTags: () => void;
  }

  let {
    text,
    readOnly,
    onEdit,
    onSave,
    onToast,
    tagColors,
    onNewTag,
    onSaveTag,
    onEditTags,
  }: Props = $props();

  const story = $derived(parseStory(text));
  const chapters = $derived(story.columns.slice(1));

  /** A key per tile that stays with it when tiles around it come or go (see `cardKeys`). */
  let lastKeys: KeyedCard[][] = [];
  let keyCount = 0;
  const tileKey = $derived.by(() => {
    lastKeys = cardKeys(story, lastKeys, () => `tile${keyCount++}`);
    return lastKeys;
  });

  /** Where the tile with this key is now. */
  function refOf(key: string): CardRef | null {
    for (const [column, tiles] of tileKey.entries()) {
      const card = tiles.findIndex((t) => t.key === key);
      if (card >= 0) return { column, card };
    }
    return null;
  }

  // ---------------------------------------------------------- Tags and titles only

  /** Show only tiles with this tag (without `#`); null shows all. Not saved. */
  let tagFilter = $state<string | null>(null);
  const tags = $derived(filterTags(story, Object.keys(tagColors), tagFilter));
  /** Tags on tiles that have no color yet, lower case. */
  const unsavedTags = $derived([
    ...new Set(tags.map((t) => t.tag.toLowerCase()).filter((t) => !(t in tagColors))),
  ]);
  const shown = (tile: Tile) => !tagFilter || hasTag(tile, tagFilter);

  /** Every tile collapsed to its title row, for reordering a long story. Not saved. */
  let titlesOnly = $state(false);

  export function isTitlesOnly(): boolean {
    return titlesOnly;
  }

  export function toggleTitlesOnly() {
    titlesOnly = !titlesOnly;
    menu = null;
  }

  /** Which text an editor edits: the story intro, a chapter intro or a tile body (by key). */
  type Part =
    { kind: 'intro' } | { kind: 'chapterIntro'; column: number } | { kind: 'tile'; key: string };

  function spanOf(part: Part): Span | null {
    if (part.kind === 'intro') return story.intro;
    if (part.kind === 'chapterIntro') return story.columns[part.column]?.intro ?? null;
    const ref = refOf(part.key);
    return ref ? (story.columns[ref.column]?.cards[ref.card]?.body ?? null) : null;
  }

  const slice = (span: Span) => text.slice(span.from, span.to);

  function editPart(part: Part, body: string) {
    const span = spanOf(part);
    if (span) onEdit(replaceBody(text, span, body));
  }

  /** A change from a button or a drag: into the file and saved, with Undo when asked. */
  function change(next: string, message?: string, undoNote?: string) {
    if (next === text) return;
    const before = text;
    onEdit(next);
    onSave();
    if (message) {
      onToast(message, () => {
        if (text === next) {
          onEdit(before);
          onSave();
        } else onToast(undoNote ?? 'The story changed since, so this can’t be undone here.');
      });
    }
  }

  // ---------------------------------------------------------- Focus and toolbar

  let active: { editor: Editor; part: Part } | null = null;

  /** Run a format bar command in the tile that has (or last had) the cursor. */
  export function run(command: StateCommand) {
    active?.editor.run(command);
  }

  function focused(editor: Editor, part: Part) {
    active = { editor, part };
  }

  function destroyed(editor: Editor) {
    if (active?.editor === editor) active = null;
  }

  // ---------------------------------------------------------- Tiles and chapters

  /** A new tile whose title gets the cursor. */
  let newTile = $state<string | null>(null);
  const placeKey = (ref: CardRef) => `${ref.column}:${ref.card}`;

  async function addTile(column: number, after: number) {
    const added = insertTile(text, column, after);
    if (added.tile.card < 0) return;
    // While filtering, a new tile gets the tag, or it would be hidden right away.
    change(tagFilter ? setTileTag(added.text, added.tile, tagFilter) : added.text);
    await tick();
    newTile = placeKey(added.tile);
  }

  let chapterNames = $state<Record<number, InlineName | undefined>>({});
  /** The chapter whose title is being edited. */
  let editingChapter = $state<number | null>(null);

  /** Focus right away, inside the tap, so phones open the keyboard. */
  function editChapterTitle(column: number) {
    if (readOnly) return;
    editingChapter = column;
    chapterNames[column]?.focus();
  }

  async function addChapter(column: number, after: number) {
    const added = insertChapter(text, column, after);
    if (added.chapter < 0) return;
    change(added.text);
    await tick();
    editChapterTitle(added.chapter);
  }

  async function renameTileAt(ref: CardRef, title: string) {
    change(renameTile(text, ref, title));
  }

  async function renameChapterAt(column: number, title: string) {
    change(renameChapter(text, column, title));
  }

  function removeTile(ref: CardRef) {
    change(deleteTile(text, ref), 'Tile deleted');
  }

  /** Give the tile (by key, as tiles may move meanwhile) a tag as its first one: its color. */
  function colorTile(key: string, tag: string) {
    const ref = refOf(key);
    if (ref) change(setTileTag(text, ref, tag));
  }

  function removeChapter(column: number) {
    const title = story.columns[column]?.title ?? '';
    change(deleteChapter(text, column), `Heading "${title}" deleted, its tiles kept`);
  }

  // ---------------------------------------------------------- Menus

  type MenuItem = ActionItem;
  /** The one open menu, shown under the button that opened it. */
  let menu = $state<{
    label: string;
    items: MenuItem[];
    anchor: HTMLElement;
    /** Centered under its button (the `+`), else lined up on its right edge (⋯). */
    centered: boolean;
    /** The item marked as the current choice (the tile's color). */
    current?: string | undefined;
  } | null>(null);
  let stackEl = $state<HTMLDivElement>();
  const spot = $derived.by(() => {
    if (!menu || !stackEl) return null;
    const a = menu.anchor.getBoundingClientRect();
    const s = stackEl.getBoundingClientRect();
    const left = a.left - s.left;
    // `room`: from the button's left edge to the column's right edge, less its padding.
    return {
      top: a.top - s.top,
      left,
      width: a.width,
      height: a.height,
      room: s.width - 16 - left,
    };
  });
  /** The menu's width: `Menu`'s min-width, which its short items don't stretch. */
  const MENU_WIDTH = 200;
  /** A centered menu's offset from its button, kept inside the column. */
  const centeredLeft = $derived.by(() => {
    if (!spot) return 0;
    const centered = spot.width / 2 - MENU_WIDTH / 2;
    return Math.max(16 - spot.left, Math.min(centered, spot.room - MENU_WIDTH));
  });

  function openMenu(label: string, anchor: HTMLElement, items: MenuItem[], centered = false) {
    menu = menu?.anchor === anchor ? null : { label, items, anchor, centered };
  }

  /** The `+` after a tile (or in an empty chapter): a new tile or chapter right there. */
  function plusMenu(column: number, after: number, anchor: HTMLElement) {
    openMenu(
      'Add',
      anchor,
      [
        {
          id: 'chapter',
          label: 'Heading',
          icon: 'heading',
          run: () => void addChapter(column, after),
        },
        { id: 'tile', label: 'Text Tile', icon: 'text', run: () => void addTile(column, after) },
      ],
      true,
    );
  }

  function tileMenu(ref: CardRef, anchor: HTMLElement) {
    const key = tileKey[ref.column]?.[ref.card]?.key;
    openMenu('Tile', anchor, [
      ...(key
        ? [
            {
              id: 'color',
              label: 'Tag…',
              icon: 'tag' as const,
              run: () => colorMenu(key, anchor),
            },
          ]
        : []),
      ...(ref.card > 0
        ? [
            {
              id: 'top',
              label: 'Move to top',
              icon: 'toTop' as const,
              run: () => moveInChapter(key, 'top'),
            },
          ]
        : []),
      ...(ref.card < (story.columns[ref.column]?.cards.length ?? 0) - 1
        ? [
            {
              id: 'bottom',
              label: 'Move to bottom',
              icon: 'toBottom' as const,
              run: () => moveInChapter(key, 'bottom'),
            },
          ]
        : []),
      ...(key && chapters.length > 0
        ? [
            {
              id: 'move',
              label: 'Move to…',
              icon: 'forward' as const,
              run: () => moveMenu(key, anchor),
            },
          ]
        : []),
      { id: 'delete', label: 'Delete tile', icon: 'trash', run: () => removeTile(ref) },
    ]);
  }

  /** The tile's Move to… menu: the chapters (and the tiles before the first one), its own marked. */
  function moveMenu(key: string, anchor: HTMLElement) {
    const ref = refOf(key);
    menu = {
      label: 'Move to',
      anchor,
      centered: false,
      current: ref ? `chapter:${ref.column}` : undefined,
      items: story.columns.map((chapter, column) => ({
        id: `chapter:${column}`,
        label: column === 0 ? 'No heading' : chapter.title || 'Untitled',
        icon: 'text' as const,
        run: () => {
          const now = refOf(key);
          if (!now || now.column === column) return;
          const name = column === 0 ? 'the start' : chapter.title || 'Untitled';
          change(
            moveCard(text, now, { column, card: 0 }),
            `Moved to ${name}`,
            'The story changed since, so the tile stays where it is.',
          );
        },
      })),
    };
  }

  /** Move a tile (by key, as tiles may move meanwhile) to the top or bottom of its chapter. */
  function moveInChapter(key: string | undefined, where: 'top' | 'bottom') {
    const ref = key ? refOf(key) : null;
    const count = ref ? (story.columns[ref.column]?.cards.length ?? 0) : 0;
    if (!ref || count < 2) return;
    change(moveCard(text, ref, { column: ref.column, card: where === 'top' ? 0 : count - 1 }));
  }

  /** The menu item of a tile's color, its first tag (if saved). */
  function currentTag(key: string): string | undefined {
    const ref = refOf(key);
    return colorCurrent(ref ? story.columns[ref.column]?.cards[ref.card]?.tags[0] : undefined);
  }

  /** The tile's color: its first tag, picked from the saved tags, or a new one. */
  function colorMenu(key: string, anchor: HTMLElement) {
    menu = {
      label: 'Color',
      anchor,
      centered: false,
      current: currentTag(key),
      items: colorItems(
        tagColors,
        unsavedTags,
        (tag) => {
          if (!(tag in tagColors)) onSaveTag(tag);
          colorTile(key, tag);
        },
        () => onNewTag((tag) => colorTile(key, tag)),
      ),
    };
  }

  function chapterMenu(column: number, anchor: HTMLElement) {
    openMenu('Heading', anchor, [
      { id: 'delete', label: 'Delete heading', icon: 'trash', run: () => removeChapter(column) },
    ]);
  }

  /** The buttons menus open under, by place. */
  let spots = $state<Record<string, HTMLElement | undefined>>({});

  // ---------------------------------------------------------- Drag and drop

  type Item = { kind: 'tile'; ref: CardRef } | { kind: 'chapter'; column: number };

  let root = $state<HTMLDivElement>();
  /**
   * The tag filter floats over the top, outside the scroller: it doesn't follow
   * an overscroll, and scrolling down lifts it by its gap until it meets the header.
   */
  let filterHeight = $state(0);
  let lift = $state(0);
  const FILTER_GAP = 12;
  const lifted = () => (lift = Math.min(Math.max(root?.scrollTop ?? 0, 0), FILTER_GAP));
  /** Where the story shows below the tag filter. */
  const clear = () => filterHeight - lift;
  let press: {
    item: Item;
    el: HTMLElement;
    pointerId: number;
    x: number;
    y: number;
    touch: boolean;
    timer: ReturnType<typeof setTimeout> | null;
    onTap?: () => void;
  } | null = null;
  let drag: {
    item: Item;
    el: HTMLElement;
    ghost: HTMLElement;
    dx: number;
    dy: number;
    x: number;
    y: number;
    frame: number;
  } | null = null;
  /** Tile: chapter and place among its other tiles. Chapter: `to` for moveChapter. */
  let drop: CardRef | null = null;
  let dragging = $state<Item | null>(null);
  let indicator = $state<{ left: number; top: number; width: number } | null>(null);

  const HOLD_MS = 300;
  const SLOP = 8;

  function startPress(event: PointerEvent, item: Item, el: HTMLElement, onTap?: () => void) {
    if (readOnly || event.button !== 0 || press || drag) return;
    const touch = event.pointerType !== 'mouse';
    if (!touch) event.preventDefault(); // No text selection while dragging.
    press = {
      item,
      el,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      touch,
      timer: null,
      onTap,
    };
    if (touch) press.timer = setTimeout(() => press && beginDrag(press.x, press.y), HOLD_MS);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', cancel);
    window.addEventListener('touchmove', blockScroll, { passive: false });
    window.addEventListener('keydown', onKeydown);
  }

  function onPointerMove(event: PointerEvent) {
    if (drag) {
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px)`;
      updateDrop();
      return;
    }
    if (!press || event.pointerId !== press.pointerId) return;
    const moved = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (press.touch) {
      if (moved > SLOP) cancel(); // A scroll, not a hold.
    } else if (moved > 5) {
      beginDrag(press.x, press.y);
      onPointerMove(event);
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (drag) {
      finishDrag();
      return;
    }
    const tap = press && event.pointerId === press.pointerId ? press.onTap : undefined;
    cancel();
    tap?.();
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') cancel();
  }

  /** Once a drag runs, the page must not scroll under the finger. */
  function blockScroll(event: TouchEvent) {
    if (drag && event.cancelable) event.preventDefault();
  }

  function beginDrag(x: number, y: number) {
    if (!press || !root) return;
    const { item, el } = press;
    if (press.timer) clearTimeout(press.timer);
    press = null;
    menu = null;
    const rect = el.getBoundingClientRect();
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    Object.assign(ghost.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${rect.width}px`,
      height: `${Math.min(rect.height, 240)}px`,
      overflow: 'hidden',
      margin: '0',
      zIndex: '1000',
      pointerEvents: 'none',
      transform: `translate(${rect.left}px, ${rect.top}px)`,
    });
    document.body.appendChild(ghost);
    dragging = item;
    drag = { item, el, ghost, dx: x - rect.left, dy: y - rect.top, x, y, frame: 0 };
    document.getSelection()?.removeAllRanges();
    navigator.vibrate?.(10);
    updateDrop();
    drag.frame = requestAnimationFrame(autoScroll);
  }

  /** Tiles and chapter headings, top to bottom, with where each is. */
  function slots(): { el: HTMLElement; column: number; card: number }[] {
    if (!root) return [];
    return [...root.querySelectorAll<HTMLElement>('[data-slot]')].map((el) => ({
      el,
      column: Number(el.dataset.column),
      card: Number(el.dataset.card ?? -1),
    }));
  }

  function updateDrop() {
    if (!drag || !stackEl) return;
    const { y, item } = drag;
    const box = stackEl.getBoundingClientRect();
    const all = slots();
    let next: (typeof all)[number] | undefined;
    let last: (typeof all)[number] | undefined;
    if (item.kind === 'tile') {
      // Before the first tile or heading whose middle is below the pointer.
      const others = all.filter((s) => s.el !== drag!.el);
      next = others.find((s) => {
        const r = s.el.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      last = others.at(-1);
      const from = item.ref;
      let target: CardRef;
      if (!next) {
        const column = story.columns.length - 1;
        target = { column, card: story.columns[column]!.cards.length };
      } else if (next.card >= 0) {
        target = { column: next.column, card: next.card };
      } else {
        // Before a chapter heading: the end of the chapter before it.
        const column = next.column - 1;
        target = { column, card: story.columns[column]!.cards.length };
      }
      if (from.column === target.column && target.card > from.card) target.card--;
      drop = target;
    } else {
      const heads = all.filter((s) => s.card < 0 && s.el !== drag!.el);
      next = heads.find((s) => {
        const r = s.el.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      last = all.at(-1);
      const from = item.column;
      const to = next ? (next.column > from ? next.column - 1 : next.column) : chapters.length;
      drop = { column: to, card: -1 };
    }
    const top = next
      ? next.el.getBoundingClientRect().top - 5
      : (last?.el.getBoundingClientRect().bottom ?? box.top) + 3;
    indicator = { left: box.left + 16, top, width: box.width - 32 };
  }

  /** Scroll near the top and bottom while dragging. */
  function autoScroll() {
    if (!drag || !root) return;
    const r = root.getBoundingClientRect();
    const top = r.top + clear();
    const step = (distance: number) => Math.ceil(((56 - distance) / 56) * 16);
    const before = root.scrollTop;
    if (drag.y - top < 56) root.scrollTop -= step(Math.max(0, drag.y - top));
    else if (r.bottom - drag.y < 56) root.scrollTop += step(Math.max(0, r.bottom - drag.y));
    if (root.scrollTop !== before) updateDrop();
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function finishDrag() {
    const done = drag;
    const target = drop;
    cancel();
    if (!done || !target) return;
    if (done.item.kind === 'tile') change(moveCard(text, done.item.ref, target));
    else change(moveChapter(text, done.item.column, target.column));
  }

  function cancel() {
    if (press?.timer) clearTimeout(press.timer);
    press = null;
    if (drag) {
      cancelAnimationFrame(drag.frame);
      drag.ghost.remove();
      drag = null;
    }
    dragging = null;
    drop = null;
    indicator = null;
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', cancel);
    window.removeEventListener('touchmove', blockScroll);
    window.removeEventListener('keydown', onKeydown);
  }

  onDestroy(cancel);

  // ---------------------------------------------------------- Outline

  /** The chapter just jumped to, lit up for a moment. */
  let lit = $state<number | null>(null);
  let litTimer: ReturnType<typeof setTimeout> | undefined;
  const LIT_MS = 1600;

  /** The chapters, for the note header's outline; the current one is the last one scrolled to. */
  export function outline(): Outline {
    const headings: Heading[] = chapters.map((chapter, i) => ({
      level: 1,
      text: chapter.title || 'Untitled',
      from: i + 1,
      cards: chapter.cards.length,
    }));
    const top = (root?.getBoundingClientRect().top ?? 0) + 40;
    const els = root ? [...root.querySelectorAll<HTMLElement>('[data-chapter]')] : [];
    let current = -1;
    els.forEach((el, i) => {
      if (el.getBoundingClientRect().top <= top) current = i;
    });
    return { headings, current: Math.max(current, 0) };
  }

  /** Scroll a chapter heading to the top and light it up. */
  export function jumpTo(heading: Heading) {
    let column = heading.from;
    if ((story.columns[column]?.title || 'Untitled') !== heading.text) {
      column = story.columns.findIndex((c, i) => i > 0 && (c.title || 'Untitled') === heading.text);
      if (column < 1) return;
    }
    const el = root?.querySelector<HTMLElement>(`[data-chapter="${column}"]`);
    if (!el || !root) return;
    root.scrollTop +=
      el.getBoundingClientRect().top - root.getBoundingClientRect().top - clear() - 8;
    lit = null;
    clearTimeout(litTimer);
    requestAnimationFrame(() => {
      lit = column;
      litTimer = setTimeout(() => (lit = null), LIT_MS);
    });
  }

  onDestroy(() => clearTimeout(litTimer));

  // ---------------------------------------------------------- Overview strip

  /** A chapter (`card` -1) or a tile on the strip. */
  type StoryMark = StripMark & { column: number; card: number };

  /** Changes whenever what shows may have changed, for the strip to read it again. */
  let versionCount = 0;
  const stripVersion = $derived.by(() => {
    void text;
    void titlesOnly;
    void tagFilter;
    return ++versionCount;
  });

  /** Chapters as headings and each shown tile as a mark in its first tag's color, by height. */
  function readOverview(): StripState<StoryMark> {
    if (!root) return { marks: [], current: -1 };
    const base = root.getBoundingClientRect().top - root.scrollTop;
    const height = Math.max(root.scrollHeight, 1);
    const line = root.scrollTop + clear() + 40;
    const marks: StoryMark[] = [];
    let current = -1;
    for (const { el, column, card } of slots()) {
      const y = el.getBoundingClientRect().top - base;
      const at = { top: y / height, column, card };
      if (card < 0) {
        marks.push({ ...at, level: 1, label: story.columns[column]?.title || 'Untitled' });
      } else {
        const tile = story.columns[column]?.cards[card];
        if (!tile) continue;
        const tag = tile.tags[0];
        marks.push({
          ...at,
          level: 2,
          label: tile.title || 'Untitled tile',
          ...(tag === undefined ? {} : { tag }),
        });
      }
      if (y <= line) current = marks.length - 1;
    }
    return { marks, current };
  }

  /** The tile jumped to from the strip, lit up for a moment (by place). */
  let litTile = $state<string | null>(null);

  function jumpToMark(mark: StoryMark) {
    if (!root) return;
    const selector =
      mark.card < 0
        ? `[data-chapter="${mark.column}"]`
        : `.tile[data-column="${mark.column}"][data-card="${mark.card}"]`;
    const el = root.querySelector<HTMLElement>(selector);
    if (!el) return;
    root.scrollTop +=
      el.getBoundingClientRect().top - root.getBoundingClientRect().top - clear() - 8;
    lit = null;
    litTile = null;
    clearTimeout(litTimer);
    requestAnimationFrame(() => {
      if (mark.card < 0) lit = mark.column;
      else litTile = placeKey(mark);
      litTimer = setTimeout(() => {
        lit = null;
        litTile = null;
      }, LIT_MS);
    });
  }
</script>

{#snippet plus(column: number, after: number)}
  {@const at = `plus:${column}:${after}`}
  <div class="plus" bind:this={spots[at]}>
    <IconButton
      icon="plus"
      label="Add a heading or text tile here"
      title="Add"
      onclick={() => {
        const button = spots[at]?.querySelector('button');
        if (button) plusMenu(column, after, button);
      }}
    />
  </div>
{/snippet}

<div class="story-box">
  {#if tags.length > 0}
    <div
      class="filter"
      bind:offsetHeight={filterHeight}
      style:transform={lift ? `translateY(${-lift}px)` : undefined}
    >
      <ChipRow label="Filter tiles by tag" scroll center>
        <Chip label="All tiles" active={tagFilter === null} onclick={() => (tagFilter = null)} />
        {#each tags as t (t.tag.toLowerCase())}
          {@const on = tagFilter?.toLowerCase() === t.tag.toLowerCase()}
          <Chip
            label={`#${t.tag}`}
            tag={t.tag}
            count={t.count}
            active={on}
            title={on ? 'Show all tiles' : `Only tiles with #${t.tag}`}
            onclick={() => (tagFilter = on ? null : t.tag)}
          />
        {/each}
        {#if !readOnly}
          <Chip label="Edit tags" variant="add" icon="tag" onclick={onEditTags} />
        {/if}
      </ChipRow>
    </div>
  {/if}
  <div
    class="story"
    bind:this={root}
    onscroll={() => {
      menu = null;
      lifted();
    }}
  >
    <div class="stack" bind:this={stackEl}>
      {#if tags.length > 0}
        <div class="filter-space" style:height={`${filterHeight}px`}></div>
      {/if}
      {#if !readOnly || story.intro.to > story.intro.from}
        <div class="intro">
          <CardBody
            text={slice(story.intro)}
            {readOnly}
            hint="Logline"
            onChange={(t) => editPart({ kind: 'intro' }, t)}
            onFocus={(e) => focused(e, { kind: 'intro' })}
            onDestroyed={destroyed}
            {onSave}
          />
        </div>
      {/if}

      {#each story.columns as chapter, ci (ci === 0 ? 'lead' : `${ci}:${chapter.title}`)}
        {#if ci > 0}
          <!-- Tap the title to rename; press and hold (or drag with a mouse) to move the chapter. -->
          <header
            class="chapter"
            class:movable={!readOnly}
            class:editing={editingChapter === ci}
            class:dragging={dragging?.kind === 'chapter' && dragging.column === ci}
            class:jumped={lit === ci}
            data-slot
            data-chapter={ci}
            data-column={ci}
            role="presentation"
            onpointerdown={(e) => {
              const el = e.currentTarget;
              if (editingChapter === ci || (e.target as Element).closest('button')) return;
              startPress(e, { kind: 'chapter', column: ci }, el, () => editChapterTitle(ci));
            }}
            onmousedown={(e) => {
              // After a tap, the browser's own mousedown must not take focus away from the title.
              if (!(e.target as Element).closest('input, button')) e.preventDefault();
            }}
          >
            <div
              class="chapter-title"
              onfocusin={() => (editingChapter = ci)}
              onfocusout={() => (editingChapter = null)}
            >
              <InlineName
                bind:this={chapterNames[ci]}
                value={chapter.title}
                label="Heading title"
                readonly={readOnly}
                wrap
                onCommit={(title) => renameChapterAt(ci, title)}
              />
            </div>
            {#if !readOnly}
              {@const at = `chapter:${ci}`}
              <span class="chapter-more" bind:this={spots[at]}>
                <IconButton
                  icon="more"
                  label={`More for heading ${chapter.title}`}
                  title="More"
                  onclick={() => spots[at] && chapterMenu(ci, spots[at])}
                />
              </span>
            {/if}
          </header>
          {#if chapter.intro.to > chapter.intro.from}
            <div class="chapter-intro">
              <CardBody
                text={slice(chapter.intro)}
                {readOnly}
                onChange={(t) => editPart({ kind: 'chapterIntro', column: ci }, t)}
                onFocus={(e) => focused(e, { kind: 'chapterIntro', column: ci })}
                onDestroyed={destroyed}
                {onSave}
              />
            </div>
          {/if}
        {/if}

        {#each chapter.cards as card, i (tileKey[ci]?.[i]?.key ?? `${ci}:${i}`)}
          {@const ref = { column: ci, card: i }}
          {@const part = { kind: 'tile' as const, key: tileKey[ci]?.[i]?.key ?? '' }}
          {#if shown(card)}
            <div
              class="tile"
              class:jumped={litTile === placeKey(ref)}
              data-slot
              data-column={ci}
              data-card={i}
            >
              <BoardCard
                {card}
                index={i}
                body={slice(card.body)}
                noun="tile"
                optionalTitle
                colorTag={card.tags[0]}
                collapsed={titlesOnly}
                {readOnly}
                dragging={dragging?.kind === 'tile' &&
                  dragging.ref.column === ci &&
                  dragging.ref.card === i}
                focusTitle={newTile === placeKey(ref)}
                onBody={(t) => editPart(part, t)}
                onRename={(title) => renameTileAt(ref, title)}
                onTitleDone={() => {
                  if (newTile === placeKey(ref)) newTile = null;
                }}
                onDelete={() => removeTile(ref)}
                onMore={(anchor) => tileMenu(ref, anchor)}
                onPress={(e, el, onTap) => {
                  const slot = el.closest<HTMLElement>('[data-slot]') ?? el;
                  startPress(e, { kind: 'tile', ref }, slot, onTap);
                }}
                onFocus={(e) => focused(e, part)}
                onDestroyed={destroyed}
                {onSave}
              />
            </div>
            {#if !readOnly && !titlesOnly}{@render plus(ci, i)}{/if}
          {/if}
        {/each}
        <!-- An empty chapter, or a story with no tiles or chapters: somewhere to add the first one. -->
        {#if !readOnly && chapter.cards.length === 0 && (ci > 0 || story.columns.length === 1)}
          {@render plus(ci, -1)}
        {/if}
      {/each}

      {#if menu && spot}
        <div
          class="menu-spot"
          style:top="{spot.top}px"
          style:left="{spot.left}px"
          style:width="{spot.width}px"
          style:height="{spot.height}px"
        >
          <ActionMenu
            items={menu.items}
            label={menu.label}
            anchor={menu.anchor}
            current={menu.current}
            left={menu.centered ? centeredLeft : undefined}
            onClose={() => (menu = null)}
          />
        </div>
      {/if}
    </div>

    {#if indicator}
      <div
        class="drop"
        style:left="{indicator.left}px"
        style:top="{indicator.top}px"
        style:width="{indicator.width}px"
      ></div>
    {/if}
  </div>
  {#if root}
    <!-- The story's shape beside the scroll bar (SPEC "Overview strip"); it only reads. -->
    <OverviewStrip read={readOverview} scroller={root} version={stripVersion} onJump={jumpToMark} />
  {/if}
</div>

<style>
  /* Holds the overview strip beside the scroller. */
  .story-box {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .story {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  /* Floats over the top of the story, outside the scroller; the chips have no band behind them. */
  .filter {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 5;
    max-width: 1040px;
    margin: 0 auto;
    padding: 12px 16px 0;
    pointer-events: none;
  }

  .filter-space {
    flex: none;
  }

  .filter :global(.chip) {
    pointer-events: auto;
  }

  .filter :global(.chip.add:not(:hover)) {
    background: var(--bg);
  }

  /* One column, at most 1040px wide; the whole width on phones. */
  .stack {
    /* Tiles' corners, for the swipe-to-delete strip behind them (SwipeItem). */
    --swipe-radius: 10px;
    position: relative;
    display: flex;
    flex-direction: column;
    max-width: 1040px;
    margin: 0 auto;
    padding: 12px 16px 48px;
  }

  /* The last tile scrolls clear of the floating Undo and Redo (UndoPill). */
  @media (max-width: 899px) {
    .stack {
      padding-bottom: calc(76px + env(safe-area-inset-bottom));
    }
  }

  .intro {
    padding: 4px 4px 12px 12px;
  }

  .chapter {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    margin-top: 20px;
    padding: 4px 0 4px 8px;
    border-radius: 8px;
    transition: opacity 120ms ease;
    /* Press and hold to drag on touch screens: no text selection or callout. */
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .chapter.movable {
    cursor: grab;
  }

  .chapter.editing {
    cursor: auto;
  }

  .chapter.dragging {
    opacity: 0.35;
  }

  /* Lit up for a moment after a jump from the outline. */
  .chapter.jumped {
    animation: chapter-jumped 1600ms ease-out;
  }

  @keyframes chapter-jumped {
    from {
      background: color-mix(in srgb, var(--accent) 18%, transparent);
    }

    to {
      background: transparent;
    }
  }

  .chapter-title {
    flex: 1;
    min-width: 0;
    padding: 4px 0;
  }

  .chapter-title :global(.inline-name) {
    font-family: var(--font-heading);
    font-size: 1.375rem;
    font-weight: 650;
    line-height: 1.3;
  }

  /* Until tapped, the title is part of the drag handle. */
  .chapter:not(.editing) .chapter-title :global(.inline-name) {
    cursor: inherit;
    pointer-events: none;
  }

  .chapter-intro {
    padding: 0 4px 8px 12px;
    color: var(--text-muted);
  }

  /* The + between tiles: a row of its own in the gap, clear of the tiles. */
  .plus {
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    height: 44px;
    color: var(--text-muted);
  }

  .plus :global(.icon-button) {
    opacity: 0.55;
    transition: opacity 120ms ease;
  }

  .plus :global(.icon-button:hover),
  .plus :global(.icon-button:focus-visible) {
    opacity: 1;
  }

  /* The + row already gives a chapter some room above it. */
  .plus + .chapter {
    margin-top: 4px;
  }

  /* Where no + sits between them (read-only), or under a heading. */
  .tile + .tile,
  .chapter + .tile,
  .chapter-intro + .tile {
    margin-top: 8px;
  }

  .menu-spot {
    position: absolute;
    z-index: 20;
    pointer-events: none;
  }

  .menu-spot :global(.menu) {
    pointer-events: auto;
  }

  /* Lit up for a moment after a jump from the overview strip. */
  .tile.jumped {
    border-radius: 10px;
    animation: tile-jumped 1600ms ease-out;
  }

  @keyframes tile-jumped {
    from {
      box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 45%, transparent);
    }

    to {
      box-shadow: 0 0 0 3px transparent;
    }
  }

  .drop {
    position: fixed;
    z-index: 1001;
    height: 2px;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }
</style>
