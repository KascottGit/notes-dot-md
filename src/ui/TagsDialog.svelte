<!--
  The Tags list (SPEC "Tags"): the open note's or board's saved tags, each
  with its color, then the tags in its text that have none yet. Tapping a tag
  shows the color swatches; a pick applies at once (and saves an uncolored
  tag). Add and remove are here too.
-->
<script lang="ts">
  import { savedTags, type TagColor, type TagColors } from '../store/tagColors';
  import type { Snippet } from 'svelte';
  import SwipeItem from './SwipeItem.svelte';
  import IconButton from './IconButton.svelte';
  import TagSwatches from './TagSwatches.svelte';

  interface Props {
    open: boolean;
    colors: TagColors;
    /** Tags in the text that aren't saved, lower case, most used first. */
    unsaved?: readonly string[];
    /** What is open, for the wording. */
    kind?: 'note' | 'board' | 'story';
    /** The tag whose swatches show, or null. */
    expanded?: string | null;
    onPick: (tag: string, color: TagColor) => void;
    onAdd: () => void;
    onRemove: (tag: string) => void;
    onClose: () => void;
    /** Shown inside the dialog, e.g. the toast with Undo. */
    children?: Snippet;
  }

  let {
    open,
    colors,
    unsaved = [],
    kind = 'note',
    expanded = $bindable(null),
    onPick,
    onAdd,
    onRemove,
    onClose,
    children,
  }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  const tags = $derived(savedTags(colors));

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  });
</script>

{#snippet row(tag: string)}
  <button
    class="row"
    aria-expanded={expanded === tag}
    title={`#${tag}: choose a color`}
    onclick={() => (expanded = expanded === tag ? null : tag)}
  >
    <span class="name"
      ><span class="tag" class:unsaved={!colors[tag]} data-tag={tag}>#{tag}</span></span
    >
    <span class="dot" class:unsaved={!colors[tag]} data-tag={tag}></span>
  </button>
{/snippet}

{#snippet swatches(tag: string)}
  {#if expanded === tag}
    <div class="swatches">
      <TagSwatches
        current={colors[tag]}
        label={`Color for #${tag}`}
        onPick={(c) => onPick(tag, c)}
      />
    </div>
  {/if}
{/snippet}

<dialog bind:this={dialog} onclose={onClose} aria-labelledby="tags-dialog-title">
  <div class="head">
    <h2 id="tags-dialog-title">Tags</h2>
    <IconButton icon="plus" label="Add tag" onclick={onAdd} />
    <IconButton icon="close" label="Close" onclick={onClose} />
  </div>
  {#if tags.length === 0 && unsaved.length === 0}
    <p class="empty">
      No saved tags in this {kind} yet. Add one to give it a color and have it suggested while you type
      here.
    </p>
  {:else}
    <div class="lists">
      {#if tags.length > 0}
        <ul>
          {#each tags as tag (tag)}
            <li>
              <!-- Touch: swipe left for Delete, as in the note list. Mouse: trash on hover. -->
              <SwipeItem onDelete={() => onRemove(tag)}>
                <div class="line reveal-host">
                  {@render row(tag)}
                  <span class="reveal mouse-only">
                    <IconButton
                      icon="trash"
                      label={`Remove #${tag}`}
                      title="Remove from saved tags"
                      onclick={() => onRemove(tag)}
                    />
                  </span>
                </div>
              </SwipeItem>
              {@render swatches(tag)}
            </li>
          {/each}
        </ul>
      {/if}
      {#if unsaved.length > 0}
        <h3>No color yet</h3>
        <ul>
          {#each unsaved as tag (tag)}
            <li>
              <div class="line">{@render row(tag)}</div>
              {@render swatches(tag)}
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}
  {@render children?.()}
</dialog>

<style>
  dialog {
    /* Room for all ten swatches in one row on wider screens. */
    width: min(480px, calc(100vw - 32px));
    max-height: min(640px, calc(100% - 64px));
    padding: 12px 8px 12px 20px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--bg);
    color: var(--text);
  }

  dialog[open] {
    display: flex;
    flex-direction: column;
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  .head {
    display: flex;
    align-items: center;
  }

  h2 {
    flex: 1;
    margin: 0;
    font-size: 1.125rem;
  }

  .empty {
    margin: 8px 12px 12px 0;
    color: var(--text-muted);
  }

  /* The rows' hover reaches into the dialog's padding; the scroll box must too, or it clips them. */
  .lists {
    min-height: 0;
    margin-left: -12px;
    overflow-y: auto;
  }

  ul {
    margin: 4px 0 0;
    padding: 0;
    list-style: none;
  }

  .line {
    display: flex;
    align-items: center;
  }

  .row {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 44px;
    padding: 0 12px;
    border: 0;
    border-radius: 8px;
    background: none;
    color: var(--text-muted);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms ease;
    /* A long press on a phone doesn't select the tag's text. */
    -webkit-touch-callout: none;
    user-select: none;
  }

  .row:hover {
    background: var(--bg-muted);
  }

  /* The tag's color; an empty ring while it has none. */
  .dot {
    flex: none;
    width: 18px;
    height: 18px;
    border-radius: 50%;
    background: var(--tag-color, var(--text-muted));
    transition: box-shadow 120ms ease;
  }

  .dot.unsaved {
    border: 2px solid var(--text-muted);
    background: none;
  }

  .row[aria-expanded='true'] .dot {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 4px var(--text);
  }

  h3 {
    margin: 12px 0 0 12px;
    color: var(--text-muted);
    font-size: 0.8125rem;
    font-weight: 600;
  }

  /* Long tag names get the room and an ellipsis. */
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* The same look as a tag in a note. */
  .tag {
    padding: 2px 7px;
    border-radius: 6px;
    background: color-mix(in srgb, var(--tag-color, var(--accent)) 14%, transparent);
    color: var(--tag-color, var(--accent));
    font-size: 0.9375rem;
    font-weight: 500;
  }

  /* Not the accent: that reads as a color it doesn't have. */
  .tag.unsaved {
    --tag-color: var(--text-muted);
  }

  .swatches {
    padding: 2px 4px 8px;
  }
</style>
