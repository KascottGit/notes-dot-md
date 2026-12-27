<!--
  Board view (SPEC "Board view"): the note's markdown shown as columns of
  cards. The file stays one markdown string; every edit, drag or rename
  changes only its own lines and goes out through onEdit.
  Desktop: columns side by side like Trello. Phones: columns stacked.
-->
<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import type { StateCommand } from '@codemirror/state';
  import {
    addCard,
    addColumn,
    archiveCard,
    cardKeys,
    filterTags,
    deleteColumn,
    doneColumnIndex,
    hasTag,
    isReservedTitle,
    moveCard,
    moveColumn,
    parseBoard,
    renameCard,
    renameColumn,
    joinAttachments,
    replaceBody,
    restoreCard,
    setCardTag,
    deleteArchivedCard,
    setAttachments,
    setDueDate,
    splitAttachments,
    visibleColumns,
    type Attachment,
    type Board,
    type CardRef,
    type KeyedCard,
    type Span,
  } from '../editor/board';
  import type { Heading, Outline } from '../editor/outline';
  import type { Editor } from '../editor/setup';
  import { drive } from '../drive/appDrive';
  import { setTrashed } from '../drive/notes';
  import type { TagColors } from '../store/tagColors';
  import ActionMenu, { colorCurrent, colorItems, type ActionItem } from './ActionMenu.svelte';
  import ArchiveDialog from './ArchiveDialog.svelte';
  import AttachmentsDialog from './AttachmentsDialog.svelte';
  import BoardCard from './BoardCard.svelte';
  import CardBody from './CardBody.svelte';
  import Chip from './Chip.svelte';
  import ChipRow from './ChipRow.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import InlineName from './InlineName.svelte';
  import OverviewStrip, { type StripMark, type StripState } from './OverviewStrip.svelte';
  import { uploadImageFile } from './images';
  import { errorText } from './messages';
  import Toast from './Toast.svelte';

  interface Props {
    text: string;
    readOnly: boolean;
    /** The new text of the whole file. */
    onEdit: (text: string) => void;
    onSave: () => void;
    onToast: (message: string, undo?: () => void) => void;
    /** The board's Drive file id: its card images are marked as belonging to it. */
    noteId: string;
    /** The Drive folder card images go to (created when first needed). */
    imagesFolder: () => Promise<string>;
    /** The board's saved tags and their colors (its Tags list). */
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
    noteId,
    onEdit,
    onSave,
    onToast,
    imagesFolder,
    tagColors,
    onNewTag,
    onSaveTag,
    onEditTags,
  }: Props = $props();

  const board = $derived(parseBoard(text));
  const columns = $derived(visibleColumns(board));

  // ---------------------------------------------------------- Tag filter

  /** Show only cards with this tag (without `#`); null shows all. */
  let tagFilter = $state<string | null>(null);
  const tags = $derived(filterTags(board, Object.keys(tagColors), tagFilter));
  /** Tags on cards that have no color yet, lower case. */
  const unsavedTags = $derived([
    ...new Set(tags.map((t) => t.tag.toLowerCase()).filter((t) => !(t in tagColors))),
  ]);
  const shown = (card: Board['columns'][number]['cards'][number]) =>
    !tagFilter || hasTag(card, tagFilter);

  /** Every card collapsed to its title row, for reordering a long board. Not saved. */
  let titlesOnly = $state(false);

  export function isTitlesOnly(): boolean {
    return titlesOnly;
  }

  export function toggleTitlesOnly() {
    titlesOnly = !titlesOnly;
    menu = null;
  }

  /**
   * A key per card that stays with it when cards above it come or go, so a
   * card (and its editor) is moved, not built again (see `cardKeys`).
   */
  let lastKeys: KeyedCard[][] = [];
  let keyCount = 0;
  const cardKey = $derived.by(() => {
    lastKeys = cardKeys(board, lastKeys, () => `card${keyCount++}`);
    return lastKeys;
  });

  /** Where the card with this key is now. */
  function refOf(cardKeyValue: string): CardRef | null {
    for (const [column, cards] of cardKey.entries()) {
      const card = cards.findIndex((c) => c.key === cardKeyValue);
      if (card >= 0) return { column, card };
    }
    return null;
  }

  /**
   * Which text an editor edits: the board intro, a column intro or a card
   * body. A card is named by its key, since it can move while its editor stays.
   */
  type Part =
    { kind: 'intro' } | { kind: 'columnIntro'; column: number } | { kind: 'card'; key: string };

  function cardOf(b: Board, part: Part) {
    const ref = part.kind === 'card' ? refOf(part.key) : null;
    return ref ? (b.columns[ref.column]?.cards[ref.card] ?? null) : null;
  }

  function spanOf(b: Board, part: Part): Span | null {
    if (part.kind === 'intro') return b.intro;
    if (part.kind === 'columnIntro') return b.columns[part.column]?.intro ?? null;
    return cardOf(b, part)?.body ?? null;
  }

  const slice = (span: Span) => text.slice(span.from, span.to);

  function editPart(part: Part, body: string) {
    const span = spanOf(board, part);
    if (span) onEdit(replaceBody(text, span, body));
  }

  // ---------------------------------------------------------- Card images

  /** The card whose image board is open. */
  let imagesFor = $state<CardRef | null>(null);
  const imagesCard = $derived(
    imagesFor ? (board.columns[imagesFor.column]?.cards[imagesFor.card] ?? null) : null,
  );
  let uploading = $state(0);
  let imageError = $state<string | null>(null);

  const cardAt = (ref: CardRef) => parseBoard(text).columns[ref.column]?.cards[ref.card];

  function openImages(ref: CardRef) {
    imageError = null;
    imagesFor = ref;
  }

  /** Upload images one by one, adding each to the card when it's in Drive. */
  async function addImages(files: File[]) {
    const ref = imagesFor;
    if (!ref) return;
    imageError = null;
    uploading += files.length;
    let folder: string;
    try {
      folder = await imagesFolder();
    } catch (err) {
      uploading -= files.length;
      imageError = `Couldn't add images: ${errorText(err)}`;
      return;
    }
    for (const file of files) {
      try {
        const id = await uploadImageFile(
          folder,
          file,
          cardAt(ref)?.title ?? 'Image',
          noteId || undefined,
        );
        const card = cardAt(ref);
        if (card) onEdit(setAttachments(text, ref, [...card.attachments, { id, alt: '' }]));
      } catch (err) {
        imageError = `Couldn't add an image: ${errorText(err)}`;
      } finally {
        uploading--;
      }
    }
    onSave();
  }

  /** Feedback inside the image board (a toast outside it can't be tapped while it's open). */
  let imageToast = $state<{ message: string; undo?: () => void } | null>(null);

  /** Remove an image from the card and move its file to the Drive trash, with Undo. */
  async function removeImage(index: number) {
    const ref = imagesFor;
    const card = ref ? cardAt(ref) : undefined;
    const removed = card?.attachments[index];
    if (!ref || !card || !removed) return;
    onEdit(setAttachments(text, ref, card.attachments.toSpliced(index, 1)));
    onSave();
    try {
      await setTrashed(drive, removed.id, true);
      imageToast = {
        message: 'Image moved to trash',
        undo: () => void restoreImage(ref, index, removed),
      };
    } catch (err) {
      imageToast = {
        message: `Removed from the card, but couldn't move the file to the Drive trash: ${errorText(err)}`,
      };
    }
  }

  /** Undo: take the file back out of the trash and put it back in its place. */
  async function restoreImage(ref: CardRef, index: number, image: Attachment) {
    try {
      await setTrashed(drive, image.id, false);
      const card = cardAt(ref);
      if (!card) return;
      onEdit(setAttachments(text, ref, card.attachments.toSpliced(index, 0, image)));
      onSave();
    } catch (err) {
      imageToast = {
        message: `Couldn't restore the image. It is in the Google Drive trash. (${errorText(err)})`,
      };
    }
  }

  function reorderImages(next: Attachment[]) {
    if (!imagesFor) return;
    onEdit(setAttachments(text, imagesFor, next));
    onSave();
  }

  // ---------------------------------------------------------- Focus and toolbar

  let active: { editor: Editor; part: Part } | null = null;
  /** A new card whose title gets the cursor. */
  let newCardKey = $state<string | null>(null);
  const key = (ref: CardRef) => `${ref.column}:${ref.card}`;

  /** Run a format bar command in the card that has (or last had) the cursor. */
  export function run(command: StateCommand) {
    active?.editor.run(command);
  }

  let dateInput = $state<HTMLInputElement>();

  /** The format bar's due date button: open the date picker for the current card. */
  export function pickDueDate() {
    const part = active?.part;
    if (!part || part.kind !== 'card' || !dateInput) {
      onToast('Put the cursor in a card first.');
      return;
    }
    dateInput.value = cardOf(board, part)?.meta.due ?? '';
    try {
      dateInput.showPicker();
    } catch {
      dateInput.focus();
    }
  }

  function onDatePicked() {
    const part = active?.part;
    if (!part || part.kind !== 'card' || !dateInput) return;
    const span = spanOf(board, part);
    if (!span) return;
    editPart(part, setDueDate(slice(span), dateInput.value || null));
    onSave();
  }

  function focused(editor: Editor, part: Part) {
    active = { editor, part };
  }

  function destroyed(editor: Editor) {
    if (active?.editor === editor) active = null;
  }

  // ---------------------------------------------------------- Card actions

  async function newCard(column: number) {
    const added = addCard(text, column);
    let next = added.text;
    // While filtering, a new card gets the tag, or it would be hidden right away.
    const card = parseBoard(next).columns[column]?.cards[added.card.card];
    if (tagFilter && card) next = replaceBody(next, card.body, `#${tagFilter}`);
    onEdit(next);
    await tick();
    newCardKey = key(added.card);
  }

  // ---------------------------------------------------------- Column actions

  let columnNames = $state<Record<number, InlineName | undefined>>({});
  /** The column whose title is being edited. */
  let editingColumn = $state<number | null>(null);

  /** Focus right away, inside the tap, so phones open the keyboard. */
  function editColumnTitle(column: number) {
    if (readOnly) return;
    editingColumn = column;
    columnNames[column]?.focus();
  }

  async function newColumn() {
    const added = addColumn(text);
    onEdit(added.text);
    onSave();
    await tick();
    editColumnTitle(added.column);
  }

  async function renameCol(column: number, title: string) {
    if (isReservedTitle(title)) {
      onToast('"Archive" is kept for deleted cards. Pick another name.');
      return;
    }
    onEdit(renameColumn(text, column, title));
    onSave();
  }

  function removeColumn(column: number) {
    const col = board.columns[column];
    if (!col) return;
    const n = col.cards.length;
    if (
      n > 0 &&
      !confirm(
        `Delete the column "${col.title}"? Its ${n} card${n === 1 ? '' : 's'} move to Archive.`,
      )
    ) {
      return;
    }
    const before = text;
    const after = deleteColumn(text, column);
    if (after === before) return;
    onEdit(after);
    onSave();
    onToast(`Column "${col.title}" deleted`, () => {
      if (text === after) onEdit(before);
      else onToast('The board changed since. Its cards are in the Archive column (open as text).');
    });
  }

  async function rename(ref: CardRef, title: string) {
    onEdit(renameCard(text, ref, title));
    onSave();
  }

  function remove(ref: CardRef) {
    const before = text;
    const after = archiveCard(text, ref);
    if (after === before) return;
    onEdit(after);
    onSave();
    onToast('Card moved to Archive', () => {
      if (text === after) onEdit(before);
      else
        onToast('The board changed since. The card is in the Archive (button after the columns).');
    });
  }

  /** Touch screens, swipe right: move a card to the top of the last column (Done). */
  function moveToDone(ref: CardRef) {
    moveToColumn(ref, doneColumnIndex(board));
  }

  /** Move a card to the top of another column, with Undo. */
  function moveToColumn(ref: CardRef, target: number) {
    if (target < 0 || ref.column === target) return;
    const before = text;
    const after = moveCard(text, ref, { column: target, card: 0 });
    if (after === before) return;
    onEdit(after);
    onSave();
    onToast(`Moved to ${board.columns[target]?.title ?? 'Done'}`, () => {
      if (text === after) onEdit(before);
      else onToast('The board changed since, so the card stays where it is.');
    });
  }

  // ---------------------------------------------------------- Archive

  let archiveOpen = $state(false);
  /** Feedback inside the Archive dialog (a toast outside it can't be tapped while it's open). */
  let archiveToast = $state<{ message: string; undo?: () => void } | null>(null);
  const archived = $derived(board.columns.find((c) => c.archive)?.cards ?? []);
  /** Where restored cards go: the first column the board shows. */
  const restoreTarget = $derived(columns[0]?.column.title ?? null);

  /** The first line of a card's text, for the Archive list. */
  function excerpt(card: (typeof archived)[number]): string {
    const body = splitAttachments(slice(card.body)).text;
    return (
      body
        .split('\n')
        .find((line) => line.trim())
        ?.trim() ?? ''
    );
  }

  /**
   * Remove an archived card from the board for good, with Undo. Its images
   * go to the Drive trash (never deleted outright), and come back on Undo.
   */
  function deleteArchived(index: number) {
    const card = archived[index];
    const before = text;
    const after = deleteArchivedCard(text, index);
    if (!card || after === before) return;
    const images = card.attachments.map((a) => a.id);
    onEdit(after);
    onSave();
    for (const id of images) void setTrashed(drive, id, true).catch(() => {});
    archiveToast = {
      message: `"${card.title}" deleted`,
      undo: () => {
        if (text !== after) {
          archiveToast = { message: "The board changed since, so the card can't come back." };
          return;
        }
        onEdit(before);
        onSave();
        for (const id of images) void setTrashed(drive, id, false).catch(() => {});
      },
    };
  }

  function restore(index: number) {
    const before = text;
    const after = restoreCard(text, index);
    if (after === before) return;
    onEdit(after);
    onSave();
    archiveToast = {
      message: `Restored to ${restoreTarget}`,
      undo: () => {
        if (text === after) {
          onEdit(before);
          onSave();
        } else {
          archiveToast = {
            message: 'The board changed since. Delete the card again to archive it.',
          };
        }
      },
    };
  }

  // ---------------------------------------------------------- Drag and drop

  type Item = { kind: 'card'; ref: CardRef } | { kind: 'column'; column: number };

  let root = $state<HTMLDivElement>();
  /**
   * The tag filter floats over the top, outside the scroller: it doesn't follow
   * an overscroll, and scrolling down lifts it by its gap until it meets the header.
   */
  let filterHeight = $state(0);
  let lift = $state(0);
  const FILTER_GAP = 10;
  const lifted = () => (lift = Math.min(Math.max(root?.scrollTop ?? 0, 0), FILTER_GAP));
  /** Where the board shows below the tag filter. */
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
  /** Card: column (index in board.columns) and position among its other cards. Column: position among the others. */
  let drop: { column: number; index: number } | null = null;
  /** What is being dragged, so it can be dimmed in place. */
  let dragging = $state<Item | null>(null);
  let indicator = $state<{ left: number; top: number; width: number; height: number } | null>(null);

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
    const rect = el.getBoundingClientRect();
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.classList.add('ghost');
    ghost.removeAttribute('data-card');
    ghost.removeAttribute('data-column');
    Object.assign(ghost.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: `${rect.width}px`,
      height: item.kind === 'column' ? `${Math.min(rect.height, 320)}px` : `${rect.height}px`,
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

  function columnEls(): HTMLElement[] {
    return root ? [...root.querySelectorAll<HTMLElement>('[data-column]')] : [];
  }

  /** The element a point is over, or else the nearest one. */
  function nearest(els: HTMLElement[], x: number, y: number): HTMLElement | null {
    let best: HTMLElement | null = null;
    let bestDistance = Infinity;
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
      const d = Math.hypot(dx, dy);
      if (d < bestDistance) [best, bestDistance] = [el, d];
    }
    return best;
  }

  function updateDrop() {
    if (!drag || !root) return;
    const { x, y, item } = drag;
    const cols = columnEls();
    if (item.kind === 'card') {
      const colEl = nearest(cols, x, y);
      if (!colEl) return;
      const column = Number(colEl.dataset.column);
      const cards = [...colEl.querySelectorAll<HTMLElement>('[data-card]')].filter(
        (c) => c !== drag!.el,
      );
      let index = cards.findIndex((c) => {
        const r = c.getBoundingClientRect();
        return y < r.top + r.height / 2;
      });
      if (index === -1) index = cards.length;
      // The shown cards may skip filtered-out ones: turn the place on screen into
      // a place among the column's other cards in the file.
      const at = (el: HTMLElement) => Number(el.dataset.card);
      let place =
        index < cards.length
          ? at(cards[index]!)
          : cards.length > 0
            ? at(cards.at(-1)!) + 1
            : (board.columns[column]?.cards.length ?? 0);
      const from = item.ref;
      if (from.column === column && place > from.card) place--;
      drop = { column, index: place };
      const list = colEl.querySelector<HTMLElement>('[data-cards]')!.getBoundingClientRect();
      const top =
        index < cards.length
          ? cards[index]!.getBoundingClientRect().top - 5
          : cards.length > 0
            ? cards.at(-1)!.getBoundingClientRect().bottom + 3
            : list.top + 4;
      indicator = { left: list.left + 8, top, width: list.width - 16, height: 2 };
    } else {
      // Side by side on desktop; stacked on phones.
      const stacked = !desktop();
      const others = cols.filter((c) => c !== drag!.el);
      let index = others.findIndex((c) => {
        const r = c.getBoundingClientRect();
        return stacked ? y < r.top + r.height / 2 : x < r.left + r.width / 2;
      });
      if (index === -1) index = others.length;
      drop = { column: -1, index };
      const r = (others[index] ?? others.at(-1))?.getBoundingClientRect();
      if (!r) return;
      if (stacked) {
        const top = index < others.length ? r.top - 9 : r.bottom + 7;
        indicator = { left: r.left, top, width: r.width, height: 2 };
      } else {
        const left = index < others.length ? r.left - 7 : r.right + 5;
        indicator = { left, top: r.top, width: 2, height: Math.max(r.height, 80) };
      }
    }
  }

  /**
   * Scroll near the edges while dragging: the board itself (on phones it is
   * what scrolls, up and down), the row of columns and the column under the
   * pointer (desktop). Sideways and up/down are checked on their own.
   */
  function autoScroll() {
    if (!drag || !root) return;
    const { x, y } = drag;
    // The board's own element too: querySelectorAll only finds what is inside it.
    const scrollers = [root, ...root.querySelectorAll<HTMLElement>('[data-scroll]')];
    const step = (distance: number) => Math.ceil(((56 - distance) / 56) * 16);
    let scrolled = false;
    for (const el of scrollers) {
      const r = el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top - 40 || y > r.bottom + 40) continue;
      const top = el === root ? r.top + clear() : r.top;
      const before = { left: el.scrollLeft, top: el.scrollTop };
      if (el.scrollWidth > el.clientWidth) {
        if (x - r.left < 56) el.scrollLeft -= step(x - r.left);
        else if (r.right - x < 56) el.scrollLeft += step(r.right - x);
      }
      if (el.scrollHeight > el.clientHeight) {
        if (y - top < 56) el.scrollTop -= step(Math.max(0, y - top));
        else if (r.bottom - y < 56) el.scrollTop += step(Math.max(0, r.bottom - y));
      }
      if (el.scrollLeft !== before.left || el.scrollTop !== before.top) scrolled = true;
    }
    if (scrolled) updateDrop();
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function finishDrag() {
    const done = drag;
    const target = drop;
    cancel();
    if (!done || !target) return;
    let next: string;
    if (done.item.kind === 'card') {
      next = moveCard(text, done.item.ref, { column: target.column, card: target.index });
    } else {
      // Position among the other columns (Archive included), from the shown ones.
      const from = done.item.column;
      const shown = columns.map((c) => c.index).filter((i) => i !== from);
      if (shown.length === 0) return;
      const after = (i: number) => (i > from ? i - 1 : i);
      const to =
        target.index < shown.length ? after(shown[target.index]!) : after(shown.at(-1) ?? 0) + 1;
      next = moveColumn(text, from, to);
    }
    if (next !== text) {
      onEdit(next);
      onSave();
    }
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

  const desktop = () => window.matchMedia('(min-width: 900px)').matches;

  // ---------------------------------------------------------- Outline

  let columnsEl = $state<HTMLDivElement>();
  /** The column just jumped to, lit up for a moment. */
  let lit = $state<number | null>(null);
  let litTimer: ReturnType<typeof setTimeout> | undefined;
  const LIT_MS = 1600;

  /** The columns, for the note header's outline; the current one is the first one in view. */
  export function outline(): Outline {
    const headings: Heading[] = columns.map(({ column, index }) => ({
      level: 1,
      text: column.title || 'Untitled',
      from: index,
      cards: column.cards.filter(shown).length,
    }));
    return { headings, current: columnInView() };
  }

  /** The first column not scrolled past: sideways on desktop, down on phones. */
  function columnInView(): number {
    const els = columnEls();
    if (desktop()) {
      const left = (columnsEl?.getBoundingClientRect().left ?? 0) + 40;
      return els.findIndex((el) => el.getBoundingClientRect().right > left);
    }
    const top = (root?.getBoundingClientRect().top ?? 0) + 40;
    return els.findIndex((el) => el.getBoundingClientRect().bottom > top);
  }

  /** Scroll a column to the start of the board and light it up. */
  export function jumpTo(heading: Heading) {
    // The board may have changed since the outline was read: then find the column by its name.
    let ci = heading.from;
    if ((board.columns[ci]?.title || 'Untitled') !== heading.text) {
      const found = columns.find(({ column }) => (column.title || 'Untitled') === heading.text);
      if (!found) return;
      ci = found.index;
    }
    const el = root?.querySelector<HTMLElement>(`[data-column="${ci}"]`);
    if (!el || !root || !columnsEl) return;
    if (desktop()) {
      // Lined up with the row's left padding.
      const box = columnsEl.getBoundingClientRect();
      columnsEl.scrollLeft += el.getBoundingClientRect().left - box.left - 16;
    } else {
      root.scrollTop +=
        el.getBoundingClientRect().top - root.getBoundingClientRect().top - clear() - 8;
    }
    // Off and on again, so jumping to the same column twice lights it again.
    lit = null;
    clearTimeout(litTimer);
    requestAnimationFrame(() => {
      lit = ci;
      litTimer = setTimeout(() => (lit = null), LIT_MS);
    });
  }

  onDestroy(() => clearTimeout(litTimer));

  // ---------------------------------------------------------- Card menu and colors

  /** A card's ⋯ menu (or its Tag… menu), placed under its button. */
  let menu = $state<{
    label: string;
    items: ActionItem[];
    anchor: HTMLElement;
    rect: DOMRect;
    current?: string | undefined;
  } | null>(null);

  function openMenu(label: string, anchor: HTMLElement, items: ActionItem[], current?: string) {
    menu =
      menu?.anchor === anchor && label === menu.label
        ? null
        : { label, items, anchor, rect: anchor.getBoundingClientRect(), current };
  }

  function cardMenu(ref: CardRef, anchor: HTMLElement) {
    const id = cardKey[ref.column]?.[ref.card]?.key;
    openMenu('Card', anchor, [
      ...(id
        ? [{ id: 'color', label: 'Tag…', icon: 'tag' as const, run: () => colorMenu(id, anchor) }]
        : []),
      ...(ref.card > 0
        ? [
            {
              id: 'top',
              label: 'Move to top',
              icon: 'toTop' as const,
              run: () => moveInColumn(id, 'top'),
            },
          ]
        : []),
      ...(ref.card < (board.columns[ref.column]?.cards.length ?? 0) - 1
        ? [
            {
              id: 'bottom',
              label: 'Move to bottom',
              icon: 'toBottom' as const,
              run: () => moveInColumn(id, 'bottom'),
            },
          ]
        : []),
      ...(id && columns.length > 1
        ? [
            {
              id: 'move',
              label: 'Move to…',
              icon: 'forward' as const,
              run: () => moveMenu(id, anchor),
            },
          ]
        : []),
      { id: 'delete', label: 'Delete card', icon: 'trash', run: () => remove(ref) },
    ]);
  }

  /** The card's Move to… menu: the columns the board shows, its own one marked. */
  function moveMenu(id: string, anchor: HTMLElement) {
    const ref = refOf(id);
    openMenu(
      'Move to',
      anchor,
      columns.map(({ column, index }) => ({
        id: `column:${index}`,
        label: column.title || 'Untitled',
        icon: 'board' as const,
        run: () => {
          const now = refOf(id);
          if (now) moveToColumn(now, index);
        },
      })),
      ref ? `column:${ref.column}` : undefined,
    );
  }

  /** Move a card (by key, as cards may move meanwhile) to the top or bottom of its column. */
  function moveInColumn(id: string | undefined, where: 'top' | 'bottom') {
    const ref = id ? refOf(id) : null;
    const count = ref ? (board.columns[ref.column]?.cards.length ?? 0) : 0;
    if (!ref || count < 2) return;
    const next = moveCard(text, ref, { column: ref.column, card: where === 'top' ? 0 : count - 1 });
    if (next === text) return;
    onEdit(next);
    onSave();
  }

  /** The card's color: its first tag, picked from the saved tags, or a new one. */
  function colorMenu(id: string, anchor: HTMLElement) {
    const ref = refOf(id);
    const first = ref ? board.columns[ref.column]?.cards[ref.card]?.tags[0] : undefined;
    openMenu(
      'Color',
      anchor,
      colorItems(
        tagColors,
        unsavedTags,
        (tag) => {
          if (!(tag in tagColors)) onSaveTag(tag);
          colorCard(id, tag);
        },
        () => onNewTag((tag) => colorCard(id, tag)),
      ),
      colorCurrent(first),
    );
  }

  /** Give the card (by key, as cards may move meanwhile) a tag as its first one: its color. */
  function colorCard(id: string, tag: string) {
    const ref = refOf(id);
    if (!ref) return;
    const next = setCardTag(text, ref, tag);
    if (next === text) return;
    onEdit(next);
    onSave();
  }

  // ---------------------------------------------------------- Overview strip

  /** A column (`card` -1) or a card on the strip. */
  type BoardMark = StripMark & { column: number; card: number };

  /** Changes whenever what shows may have changed, for the strip to read it again. */
  let versionCount = 0;
  const stripVersion = $derived.by(() => {
    void text;
    void titlesOnly;
    void tagFilter;
    return ++versionCount;
  });

  /**
   * Phones, where the columns are stacked: columns as headings and each shown
   * card as a mark in its first tag's color. On desktop the board doesn't
   * scroll down, so the strip doesn't show.
   */
  function readOverview(): StripState<BoardMark> {
    if (!root) return { marks: [], current: -1 };
    const base = root.getBoundingClientRect().top - root.scrollTop;
    const height = Math.max(root.scrollHeight, 1);
    const line = root.scrollTop + clear() + 40;
    const marks: BoardMark[] = [];
    let current = -1;
    for (const colEl of columnEls()) {
      const column = Number(colEl.dataset.column);
      const items: [HTMLElement, number][] = [[colEl, -1]];
      for (const el of colEl.querySelectorAll<HTMLElement>('article[data-card]')) {
        items.push([el, Number(el.dataset.card)]);
      }
      for (const [el, card] of items) {
        const y = el.getBoundingClientRect().top - base;
        const at = { top: y / height, column, card };
        if (card < 0) {
          marks.push({ ...at, level: 1, label: board.columns[column]?.title || 'Untitled' });
        } else {
          const c = board.columns[column]?.cards[card];
          if (!c) continue;
          const tag = c.tags[0];
          marks.push({
            ...at,
            level: 2,
            label: c.title || 'Untitled',
            ...(tag === undefined ? {} : { tag }),
          });
        }
        if (y <= line) current = marks.length - 1;
      }
    }
    return { marks, current };
  }

  function jumpToMark(mark: BoardMark) {
    if (mark.card < 0) {
      const column = board.columns[mark.column];
      if (column) jumpTo({ level: 1, text: column.title || 'Untitled', from: mark.column });
      return;
    }
    const el = root?.querySelector<HTMLElement>(
      `[data-column="${mark.column}"] article[data-card="${mark.card}"]`,
    );
    if (!el || !root) return;
    root.scrollTop +=
      el.getBoundingClientRect().top - root.getBoundingClientRect().top - clear() - 8;
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.animate(
        [
          { boxShadow: '0 0 0 3px color-mix(in srgb, var(--accent) 45%, transparent)' },
          { boxShadow: '0 0 0 3px transparent' },
        ],
        { duration: LIT_MS, easing: 'ease-out' },
      );
    }
  }
</script>

<svelte:window onresize={() => (menu = null)} />

<div class="board-box">
  {#if tags.length > 0}
    <div
      class="filter"
      bind:offsetHeight={filterHeight}
      style:transform={lift ? `translateY(${-lift}px)` : undefined}
    >
      <ChipRow label="Filter cards by tag" scroll center>
        <Chip label="All cards" active={tagFilter === null} onclick={() => (tagFilter = null)} />
        {#each tags as t (t.tag.toLowerCase())}
          {@const active = tagFilter?.toLowerCase() === t.tag.toLowerCase()}
          <Chip
            label={`#${t.tag}`}
            tag={t.tag}
            count={t.count}
            {active}
            title={active ? 'Show all cards' : `Only cards with #${t.tag}`}
            onclick={() => (tagFilter = active ? null : t.tag)}
          />
        {/each}
        {#if !readOnly}
          <Chip label="Edit tags" variant="add" icon="tag" onclick={onEditTags} />
        {/if}
      </ChipRow>
    </div>
  {/if}
  <div
    class="board"
    bind:this={root}
    data-scroll
    onscrollcapture={() => {
      menu = null;
      lifted();
    }}
  >
    {#if tags.length > 0}
      <div class="filter-space" style:height={`${filterHeight}px`}></div>
    {/if}
    {#if board.intro.to > board.intro.from}
      <div class="intro">
        <CardBody
          text={slice(board.intro)}
          {readOnly}
          onChange={(t) => editPart({ kind: 'intro' }, t)}
          onFocus={(e) => focused(e, { kind: 'intro' })}
          onDestroyed={destroyed}
          {onSave}
        />
      </div>
    {/if}

    <div class="columns" data-scroll bind:this={columnsEl}>
      {#each columns as { column, index: ci } (`${ci}:${column.title}`)}
        {@const count = column.cards.filter(shown).length}
        <section
          class="column"
          class:dragging={dragging?.kind === 'column' && dragging.column === ci}
          class:jumped={lit === ci}
          data-column={ci}
          aria-label={column.title}
        >
          <!-- Tap the title to rename; press and hold (or drag with a mouse) to move the column. -->
          <header
            class="column-head reveal-host"
            class:movable={!readOnly}
            class:editing={editingColumn === ci}
            role="presentation"
            onpointerdown={(e) => {
              const el = e.currentTarget.parentElement;
              if (editingColumn === ci || !el || (e.target as Element).closest('button')) return;
              startPress(e, { kind: 'column', column: ci }, el, () => editColumnTitle(ci));
            }}
            onmousedown={(e) => {
              // After a tap, the browser's own mousedown must not take focus away from the title.
              if (!(e.target as Element).closest('input, button')) e.preventDefault();
            }}
          >
            <div
              class="column-title"
              onfocusin={() => (editingColumn = ci)}
              onfocusout={() => (editingColumn = null)}
            >
              <InlineName
                bind:this={columnNames[ci]}
                value={column.title}
                label="Column title"
                readonly={readOnly}
                onCommit={(title) => renameCol(ci, title)}
              />
            </div>
            <span
              class="count"
              title={tagFilter ? `${count} of ${column.cards.length} cards shown` : undefined}
              >{count}</span
            >
            {#if !readOnly}
              <span class="column-delete reveal">
                <IconButton
                  icon="trash"
                  label={`Delete column ${column.title}`}
                  title="Delete column"
                  onclick={() => removeColumn(ci)}
                />
              </span>
            {/if}
          </header>
          <div class="cards" data-cards data-scroll>
            {#if column.intro.to > column.intro.from}
              <div class="column-intro">
                <CardBody
                  text={slice(column.intro)}
                  {readOnly}
                  onChange={(t) => editPart({ kind: 'columnIntro', column: ci }, t)}
                  onFocus={(e) => focused(e, { kind: 'columnIntro', column: ci })}
                  onDestroyed={destroyed}
                  {onSave}
                />
              </div>
            {/if}
            {#each column.cards as card, i (cardKey[ci]?.[i]?.key ?? `${ci}:${i}`)}
              {@const ref = { column: ci, card: i }}
              {@const part = { kind: 'card' as const, key: cardKey[ci]?.[i]?.key ?? '' }}
              {#if shown(card)}
                <BoardCard
                  {card}
                  index={i}
                  body={splitAttachments(slice(card.body)).text}
                  done={ci === doneColumnIndex(board)}
                  {readOnly}
                  dragging={dragging?.kind === 'card' &&
                    dragging.ref.column === ci &&
                    dragging.ref.card === i}
                  focusTitle={newCardKey === key(ref)}
                  onBody={(t) => editPart(part, joinAttachments(t, card.attachments))}
                  onRename={(title) => rename(ref, title)}
                  onTitleDone={() => {
                    if (newCardKey === key(ref)) newCardKey = null;
                  }}
                  onDelete={() => remove(ref)}
                  onMore={(anchor) => cardMenu(ref, anchor)}
                  colorTag={card.tags[0]}
                  collapsed={titlesOnly}
                  onAttach={() => openImages(ref)}
                  toDone={ci === doneColumnIndex(board)
                    ? null
                    : {
                        title: board.columns[doneColumnIndex(board)]?.title ?? '',
                        run: () => moveToDone(ref),
                      }}
                  onPress={(e, el, onTap) => startPress(e, { kind: 'card', ref }, el, onTap)}
                  onFocus={(e) => focused(e, part)}
                  onDestroyed={destroyed}
                  {onSave}
                />
              {/if}
            {/each}
          </div>
          {#if !readOnly}
            <button class="add" onclick={() => void newCard(ci)}>
              <Icon name="plus" size={18} />
              Add card
            </button>
          {/if}
        </section>
      {/each}
      <div class="board-end">
        {#if !readOnly}
          <button class="add-column" onclick={() => void newColumn()}>
            <Icon name="plus" size={18} />
            Add column
          </button>
        {:else if columns.length === 0}
          <p class="empty">No columns yet.</p>
        {/if}
        {#if archived.length > 0}
          <button
            class="add-column"
            onclick={() => {
              archiveToast = null;
              archiveOpen = true;
            }}
          >
            <Icon name="archive" size={18} />
            Archive ({archived.length})
          </button>
        {/if}
      </div>
    </div>

    {#if indicator}
      <div
        class="drop"
        style:left="{indicator.left}px"
        style:top="{indicator.top}px"
        style:width="{indicator.width}px"
        style:height="{indicator.height}px"
      ></div>
    {/if}
    <input
      bind:this={dateInput}
      class="date"
      type="date"
      tabindex="-1"
      aria-label="Due date"
      onchange={onDatePicked}
    />
  </div>
  {#if root}
    <!-- The board's shape beside the scroll bar on phones (SPEC "Overview strip"); it only reads. -->
    <OverviewStrip read={readOverview} scroller={root} version={stripVersion} onJump={jumpToMark} />
  {/if}
  {#if menu}
    <div
      class="menu-spot"
      style:top="{menu.rect.top}px"
      style:left="{menu.rect.left}px"
      style:width="{menu.rect.width}px"
      style:height="{menu.rect.height}px"
    >
      <ActionMenu
        items={menu.items}
        label={menu.label}
        anchor={menu.anchor}
        current={menu.current}
        onClose={() => (menu = null)}
      />
    </div>
  {/if}
</div>

<ArchiveDialog
  open={archiveOpen}
  cards={archived.map((card) => ({ title: card.title, excerpt: excerpt(card) }))}
  target={restoreTarget}
  {readOnly}
  onRestore={restore}
  onDelete={deleteArchived}
  onClose={() => {
    archiveOpen = false;
    archiveToast = null;
  }}
>
  {#if archiveToast}
    <Toast
      message={archiveToast.message}
      actionLabel={archiveToast.undo ? 'Undo' : undefined}
      onAction={archiveToast.undo}
      onClose={() => (archiveToast = null)}
    />
  {/if}
</ArchiveDialog>

<AttachmentsDialog
  open={imagesCard !== null}
  title={imagesCard?.title ?? ''}
  attachments={imagesCard?.attachments ?? []}
  {uploading}
  error={imageError}
  {readOnly}
  onFiles={(files) => void addImages(files)}
  onReorder={reorderImages}
  onRemove={(index) => void removeImage(index)}
  onClose={() => {
    imagesFor = null;
    imageToast = null;
  }}
>
  {#if imageToast}
    <Toast
      message={imageToast.message}
      actionLabel={imageToast.undo ? 'Undo' : undefined}
      onAction={imageToast.undo}
      onClose={() => (imageToast = null)}
    />
  {/if}
</AttachmentsDialog>

<style>
  /* Holds the overview strip beside the scroller. */
  .board-box {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  /* Under a card's ⋯ button; fixed, as the columns scroll on their own. */
  .menu-spot {
    position: fixed;
    z-index: 20;
    pointer-events: none;
  }

  .menu-spot :global(.menu) {
    pointer-events: auto;
  }

  .board {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .intro {
    max-height: 30vh;
    overflow-y: auto;
    padding: 8px 16px 0 28px;
  }

  .columns {
    display: flex;
    flex: 1;
    align-items: flex-start;
    gap: 12px;
    min-height: 0;
    padding: 12px 16px 16px;
    overflow-x: auto;
    overflow-y: hidden;
  }

  .column {
    display: flex;
    flex: none;
    flex-direction: column;
    width: 288px;
    min-width: 0;
    max-height: 100%;
    border-radius: 12px;
    background: var(--bg-muted);
    transition: opacity 120ms ease;
  }

  /* Lit up for a moment after a jump from the outline. */
  .column.jumped {
    animation: column-jumped 1600ms ease-out;
  }

  @keyframes column-jumped {
    from {
      box-shadow:
        0 0 0 2px var(--accent),
        0 0 0 6px color-mix(in srgb, var(--accent) 25%, transparent);
    }

    to {
      box-shadow:
        0 0 0 2px transparent,
        0 0 0 6px transparent;
    }
  }

  .column.dragging {
    opacity: 0.35;
  }

  .column-head {
    display: flex;
    flex: none;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    padding: 2px 4px 0 14px;
  }

  .column-head.movable {
    cursor: grab;
    user-select: none;
  }

  .column-head {
    /* Press and hold to drag on touch screens: no text selection or callout. */
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .column-head.editing {
    cursor: auto;
  }

  .column-title {
    flex: 1;
    min-width: 0;
  }

  .column-title :global(.inline-name) {
    font-size: 0.9375rem;
    font-weight: 650;
  }

  /* Until tapped, the title is part of the drag handle. */
  .column-head:not(.editing) .column-title :global(.inline-name) {
    cursor: inherit;
    pointer-events: none;
  }

  /* Floats over the top of the board, outside the scroller; the chips have no band behind them. */
  .filter {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 5;
    padding: 10px 8px 0;
    pointer-events: none;
  }

  .filter :global(.chip) {
    pointer-events: auto;
  }

  .filter :global(.chip.add:not(:hover)) {
    background: var(--bg);
  }

  .filter-space {
    flex: none;
  }

  /* Add column and the Archive button, after the last column. */
  .board-end {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 2px;
  }

  .add-column {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    width: 288px;
    min-height: 44px;
    padding: 0 14px;
    border: 0;
    border-radius: 12px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.9375rem;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .add-column:hover {
    background: var(--bg-muted);
    color: var(--text);
  }

  .count {
    flex: none;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  .cards {
    /* Cards' corners, for the swipe-to-delete strip behind them (SwipeItem). */
    --swipe-radius: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 12px;
    padding: 0 8px;
    overflow-y: auto;
  }

  .column-intro {
    padding: 0 6px;
    color: var(--text-muted);
  }

  .add {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    min-height: 44px;
    margin: 4px 8px 8px;
    padding: 0 8px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: 0.9375rem;
    cursor: pointer;
    transition:
      background-color 120ms ease,
      color 120ms ease;
  }

  .add:hover {
    background: var(--border);
    color: var(--text);
  }

  .empty {
    margin: auto;
    color: var(--text-muted);
  }

  .drop {
    position: fixed;
    z-index: 1001;
    border-radius: 2px;
    background: var(--accent);
    pointer-events: none;
  }

  :global(.ghost) {
    border-radius: 10px;
    box-shadow: 0 10px 30px rgb(0 0 0 / 22%);
    opacity: 0.95;
  }

  .date {
    position: absolute;
    top: 0;
    right: 0;
    width: 1px;
    height: 1px;
    border: 0;
    opacity: 0;
    pointer-events: none;
  }

  /* Phones: columns stacked, the whole board scrolls as one list. */
  @media (max-width: 899px) {
    .board {
      overflow-y: auto;
    }

    .intro {
      max-height: none;
      overflow: visible;
      padding: 8px 16px 0 28px;
    }

    .columns {
      flex: none;
      flex-direction: column;
      align-items: stretch;
      gap: 16px;
      /* The last column scrolls clear of the floating Undo and Redo (UndoPill). */
      padding-bottom: calc(76px + env(safe-area-inset-bottom));
      overflow: visible;
    }

    .column {
      width: auto;
      max-height: none;
    }

    .add-column {
      width: auto;
    }

    .cards {
      overflow: visible;
    }
  }
</style>
