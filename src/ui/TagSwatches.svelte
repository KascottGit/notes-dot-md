<!-- A row of the tag color swatches; the current one has a ring (SPEC "Tags"). -->
<script lang="ts">
  import { TAG_COLOR_LABELS, TAG_COLORS, type TagColor } from '../store/tagColors';

  interface Props {
    current: TagColor | undefined;
    label: string;
    disabled?: boolean;
    onPick: (color: TagColor) => void;
  }

  let { current, label, disabled = false, onPick }: Props = $props();
</script>

<div class="swatches" role="group" aria-label={label}>
  {#each TAG_COLORS as c (c)}
    <button
      type="button"
      class="swatch"
      class:current={current === c}
      aria-pressed={current === c}
      aria-label={TAG_COLOR_LABELS[c]}
      title={TAG_COLOR_LABELS[c]}
      {disabled}
      onclick={() => onPick(c)}
    >
      <span class="dot" style:background={`var(--tag-${c})`}></span>
    </button>
  {/each}
</div>

<style>
  .swatches {
    display: flex;
    flex-wrap: wrap;
  }

  .swatch {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: none;
    cursor: pointer;
  }

  .dot {
    width: 26px;
    height: 26px;
    border: 2px solid transparent;
    border-radius: 50%;
    transition: transform 120ms ease;
  }

  .swatch:hover .dot {
    transform: scale(1.1);
  }

  /* The current color: a ring around it. */
  .swatch.current .dot {
    box-shadow:
      0 0 0 2px var(--bg),
      0 0 0 4px var(--text);
  }
</style>
