<!--
  The tag filter of a board or story: a row of tag chips that floats over the
  top of the view, outside what scrolls, so the content passes under it and
  an overscroll leaves it in place. Only the chips catch touches; the parent
  leaves `height` of room at the start of its content.
  Placed in a `position: relative` box around the scroller; `--tag-filter-padding`
  and `--tag-filter-width` line it up with the content.
-->
<script lang="ts">
  import Chip from './Chip.svelte';
  import ChipRow from './ChipRow.svelte';

  interface Props {
    tags: readonly { tag: string; count: number }[];
    /** The chosen tag, or null for all. */
    selected: string | null;
    /** What is filtered: "cards" or "tiles". */
    noun: string;
    readOnly: boolean;
    /** The row's height, for the room the parent leaves. */
    height?: number;
    onEditTags: () => void;
  }

  let {
    tags,
    selected = $bindable(),
    noun,
    readOnly,
    height = $bindable(0),
    onEditTags,
  }: Props = $props();
</script>

<div class="tag-filter" bind:offsetHeight={height}>
  <ChipRow label={`Filter ${noun} by tag`} scroll center>
    <Chip label={`All ${noun}`} active={selected === null} onclick={() => (selected = null)} />
    {#each tags as t (t.tag.toLowerCase())}
      {@const on = selected?.toLowerCase() === t.tag.toLowerCase()}
      <Chip
        label={`#${t.tag}`}
        tag={t.tag}
        count={t.count}
        active={on}
        title={on ? `Show all ${noun}` : `Only ${noun} with #${t.tag}`}
        onclick={() => (selected = on ? null : t.tag)}
      />
    {/each}
    {#if !readOnly}
      <Chip label="Edit tags" variant="add" icon="tag" onclick={onEditTags} />
    {/if}
  </ChipRow>
</div>

<style>
  .tag-filter {
    position: absolute;
    top: 0;
    right: 0;
    left: 0;
    z-index: 5;
    display: flex;
    justify-content: center;
    max-width: var(--tag-filter-width, none);
    margin: 0 auto;
    padding: var(--tag-filter-padding, 0);
    /* Taps beside the chips reach the content under them. */
    pointer-events: none;
  }

  /* The row is only as wide as its chips (it scrolls sideways when they don't fit). */
  .tag-filter > :global(.chips) {
    min-width: 0;
    max-width: 100%;
    pointer-events: auto;
  }

  /* Over the content, the quiet chip needs a background to stay readable. */
  .tag-filter :global(.chip.add:not(:hover)) {
    background: var(--bg);
  }
</style>
