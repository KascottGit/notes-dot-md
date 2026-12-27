<!--
  The tag filter of a board or story: a row of tag chips right under the note
  header, above what scrolls, so it reads as part of the header and stays put.
  `--tag-filter-padding` and `--tag-filter-width` line it up with the content.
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
    onEditTags: () => void;
  }

  let { tags, selected = $bindable(), noun, readOnly, onEditTags }: Props = $props();
</script>

<div class="tag-filter">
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
    flex: none;
    width: 100%;
    max-width: var(--tag-filter-width, none);
    margin: 0 auto;
    padding: var(--tag-filter-padding, 0);
  }
</style>
