<!--
  One card on a board, or one tile in a story: the title row (drag handle,
  rename, progress, delete or the ⋯ menu) and the markdown body below it.
-->
<script lang="ts">
  import { tick } from 'svelte';
  import type { BoardCard } from '../editor/board';
  import type { Editor } from '../editor/setup';
  import CardBody from './CardBody.svelte';
  import Icon from './Icon.svelte';
  import IconButton from './IconButton.svelte';
  import InlineName from './InlineName.svelte';
  import SwipeItem from './SwipeItem.svelte';

  interface Props {
    card: BoardCard;
    /** Position in its column (also when some cards are filtered out). */
    index: number;
    body: string;
    readOnly: boolean;
    /** Being dragged: dimmed in place. */
    dragging: boolean;
    /** In the done column: its due date no longer shows as overdue or due today. */
    done?: boolean;
    /** Start with the title field focused (a new card). */
    focusTitle: boolean;
    onBody: (text: string) => void;
    onRename: (title: string) => Promise<void>;
    onTitleDone: () => void;
    onDelete: () => void;
    /** Open the card's image board; no images button without it (story tiles). */
    onAttach?: () => void;
    /** A ⋯ button (in place of the delete button) that opens the card's menu under it; on hover with a mouse. */
    onMore?: (anchor: HTMLElement) => void;
    /** What it is called in labels: "card" or "tile". */
    noun?: string;
    /** The title may be empty (story tiles); it then shows nothing until tapped. */
    optionalTitle?: boolean;
    /** Story tiles: the tag whose saved color the tile shows (its first tag). */
    colorTag?: string | undefined;
    /** Only the title row ("Titles only" in a story). */
    collapsed?: boolean;
    /** Touch screens, swipe left to right: move the card to the top of this column (Done). */
    toDone?: { title: string; run: () => void } | null;
    /** Pointer down on the title row: the board decides between a tap (rename) and a drag. */
    onPress: (event: PointerEvent, cardEl: HTMLElement, onTap: () => void) => void;
    onFocus: (editor: Editor) => void;
    onDestroyed: (editor: Editor) => void;
    onSave: () => void;
  }

  let {
    card,
    index,
    body,
    readOnly,
    dragging,
    done = false,
    focusTitle,
    onBody,
    onRename,
    onTitleDone,
    onDelete,
    onAttach,
    onMore,
    noun = 'card',
    optionalTitle = false,
    colorTag,
    collapsed = false,
    toDone = null,
    onPress,
    onFocus,
    onDestroyed,
    onSave,
  }: Props = $props();

  let el = $state<HTMLElement>();
  let name = $state<InlineName>();
  let editing = $state(false);
  /** Text in the card has focus (its title or body): the hover buttons stay away. */
  let typing = $state(false);
  let moreSpot = $state<HTMLElement>();
  const Noun = $derived(noun[0]!.toUpperCase() + noun.slice(1));
  /**
   * How much wider the buttons after the title get on hover with a mouse: each
   * hover button opens 44px, and the task count gives back 10px of its padding.
   */
  const hoverGrowth = $derived(
    (!readOnly ? 44 : 0) +
      (onAttach && !readOnly && card.attachments.length === 0 ? 44 : 0) -
      (card.tasks.total > 0 ? 10 : 0),
  );

  /** Focus right away, inside the tap, so phones open the keyboard. */
  function editTitle() {
    if (readOnly) return;
    editing = true;
    name?.focus();
  }

  $effect(() => {
    if (focusTitle) void tick().then(editTitle);
  });
</script>

<!-- Touch screens: swipe left for Delete (a board's goes to the Archive), as in the note list; not while dragging. -->
<SwipeItem
  disabled={readOnly || dragging}
  {onDelete}
  right={toDone
    ? { icon: 'check', label: toDone.title, color: 'var(--done-strong)', run: toDone.run }
    : null}
>
  <article
    class="card reveal-host"
    class:dragging
    class:done
    class:collapsed
    class:colored={colorTag !== undefined}
    class:typing
    data-tag={colorTag?.toLowerCase()}
    bind:this={el}
    data-card={index}
    onfocusin={(e) =>
      (typing = (e.target as Element).matches('textarea, [contenteditable="true"]'))}
    onfocusout={() => (typing = false)}
  >
    <div
      class="title-row"
      class:editing
      style:--hover-growth={`${hoverGrowth}px`}
      role="presentation"
      onpointerdown={(e) => {
        if (!editing && el && !(e.target as Element).closest('button')) onPress(e, el, editTitle);
      }}
      onmousedown={(e) => {
        // After a tap, the browser's own mousedown must not take focus away from the title.
        if (!(e.target as Element).closest('input, textarea, button')) e.preventDefault();
      }}
    >
      <div
        class="title"
        onfocusin={() => (editing = true)}
        onfocusout={() => {
          editing = false;
          onTitleDone();
        }}
      >
        <InlineName
          bind:this={name}
          value={card.title}
          label={`${Noun} title`}
          readonly={readOnly}
          allowEmpty={optionalTitle}
          placeholder={optionalTitle ? (collapsed ? `Untitled ${noun}` : 'Title') : undefined}
          hideTags
          wrap
          lineClip={37}
          onCommit={onRename}
        />
      </div>
      <span class="side">
        {#if card.tasks.total > 0}
          <span
            class="progress"
            class:complete={card.tasks.done === card.tasks.total}
            title={`${card.tasks.done} of ${card.tasks.total} tasks done`}
          >
            <Icon name="task" size={16} />
            {card.tasks.done}/{card.tasks.total}
          </span>
        {/if}
        {#if onAttach && (!readOnly || card.attachments.length > 0)}
          <!-- Always shown once the card has images (with their count), else on hover like delete. -->
          <span class="attach" class:reveal={card.attachments.length === 0}>
            <IconButton
              icon="attach"
              label={`Images on ${card.title}`}
              title={card.attachments.length > 0 ? 'Images' : 'Add images'}
              count={card.attachments.length}
              onclick={onAttach}
            />
          </span>
        {/if}
        {#if !readOnly && onMore}
          <span class="more reveal" bind:this={moreSpot}>
            <IconButton
              icon="more"
              label={`More for ${noun} ${card.title}`.trim()}
              title="More"
              onclick={() => moreSpot && onMore(moreSpot)}
            />
          </span>
        {:else if !readOnly}
          <span class="delete reveal mouse-only">
            <IconButton
              icon="trash"
              label={`Delete ${noun} ${card.title}`}
              title={`Delete ${noun}`}
              onclick={onDelete}
            />
          </span>
        {/if}
      </span>
    </div>
    {#if !collapsed}
      <CardBody
        text={body}
        {readOnly}
        hint="Add details…"
        onChange={onBody}
        {onFocus}
        {onDestroyed}
        {onSave}
      />
    {/if}
  </article>
</SwipeItem>

<style>
  .card {
    padding: 0 0 10px 9px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--bg);
    transition: opacity 120ms ease;
  }

  .card.dragging {
    opacity: 0.35;
  }

  .card.collapsed {
    padding-bottom: 0;
  }

  /* A story tile in its first tag's saved color: a stripe down its left edge. */
  .card.colored {
    box-shadow: inset 4px 0 0 var(--tag-color, transparent);
  }

  /* A long title wraps; the task count and delete stay level with its first line. */
  .title-row {
    display: flex;
    align-items: flex-start;
    gap: 2px;
    min-height: 44px;
    cursor: grab;
    /* Press and hold to drag on touch screens: no text selection or callout. */
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
  }

  .title-row.editing {
    cursor: auto;
  }

  /* A tile with no title shows "Title" only while it is being typed. */
  .title-row:not(.editing) .title :global(.inline-name::placeholder) {
    color: transparent;
  }

  /* With titles only, an untitled tile says so. */
  .card.collapsed .title-row:not(.editing) .title :global(.inline-name::placeholder) {
    color: var(--text-muted);
  }

  .title {
    position: relative;
    flex: 1;
    min-width: 0;
    /* Lines the title up with the body text, which starts 3px in. */
    padding: 7px 4px 7px 3px;
  }

  /* Until tapped, the title is part of the drag handle. */
  .title-row:not(.editing) .title :global(.inline-name) {
    cursor: inherit;
    pointer-events: none;
  }

  /* The task count and the buttons, level with the title's first line. */
  .side {
    display: inline-flex;
    flex: none;
    align-items: flex-start;
  }

  .progress {
    display: inline-flex;
    flex: none;
    align-items: center;
    height: 44px;
    gap: 4px;
    padding: 0 4px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-variant-numeric: tabular-nums;
  }

  .progress.complete {
    color: var(--accent);
  }

  /* A finished card's date is just a date. */
  .card.done :global(.cm-board-chip) {
    background-color: var(--bg-muted);
    color: var(--text-muted);
  }

  /*
   * The text never scrolls sideways (it wraps), so a sideways finger move is
   * a swipe of the card (SwipeItem), not the browser's. A wide table keeps
   * its own sideways scrolling.
   */
  .card :global(.cm-scroller) {
    touch-action: pan-y;
  }

  .card :global(.cm-editor) {
    cursor: text;
  }

  /* Empty bodies say "Add details…" only on hover or with the cursor in them. */
  .card :global(.cm-editor:not(.cm-focused) .cm-placeholder) {
    visibility: hidden;
  }

  /*
   * With a mouse, the buttons show on hover: they open up at the end of the
   * row, the task count moves aside, and the title keeps its width and line
   * breaks: the negative margin takes back what the buttons add, and the title
   * lines beside them end early with an ellipsis (InlineName lineClip). While
   * the card's text (title or body) has focus, they go away. Touch screens
   * always show them.
   */
  @media (hover: hover) and (pointer: fine) {
    .card:hover :global(.cm-placeholder) {
      visibility: visible;
    }

    .progress {
      padding-right: 12px;
      transition: padding-right 120ms ease;
    }

    /* Over the title box (positioned too) where they overlap, so they can be clicked. */
    .side {
      position: relative;
      z-index: 1;
      transition: margin-left 120ms ease;
    }

    .card:hover:not(.typing) .progress {
      padding-right: 2px;
    }

    .card:hover:not(.typing) .side {
      margin-left: calc(-1 * var(--hover-growth));
    }

    /* From where the buttons start to past the title field's own padding, plus a small gap. */
    .card:hover:not(.typing) .title-row {
      --line-clip: max(0px, calc(var(--hover-growth) - 13px));
    }

    .card.typing .reveal {
      width: 0;
      opacity: 0;
    }
  }
</style>
