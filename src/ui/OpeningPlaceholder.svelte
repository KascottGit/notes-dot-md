<!-- Grey placeholders while a note or board loads, in its own layout. -->
<script lang="ts">
  let { board }: { board: boolean } = $props();
</script>

{#if board}
  <!-- A board loading: placeholder columns and cards in the board's layout. -->
  <div class="placeholder-board" aria-busy="true" aria-label="Loading board">
    {#each [[70, 55, 80], [60, 75], [65]] as cards, i (i)}
      <div class="ph-column">
        <span class="line ph-title"></span>
        {#each cards as width, j (j)}
          <div class="ph-card"><span class="line" style:width={`${width}%`}></span></div>
        {/each}
      </div>
    {/each}
  </div>
{:else}
  <!-- Placeholder lines while the text loads; they show only if it takes a moment. -->
  <div class="placeholder" aria-busy="true" aria-label="Loading note">
    {#each [92, 78, 85, 40, 0, 88, 70] as width, i (i)}
      <span class="line" style:width={`${width}%`}></span>
    {/each}
  </div>
{/if}

<style>
  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }

  /* Lined up with the note text column. */
  .placeholder {
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 100%;
    max-width: 760px;
    margin: 0 auto;
    padding: 22px 22px;
    /* Only after a moment, so quick loads don't flash. */
    animation: fade-in 220ms ease-out 250ms backwards;
  }

  .placeholder .line,
  .placeholder-board .line {
    display: block;
    height: 12px;
    border-radius: 6px;
    background: var(--bg-muted);
  }

  /* The board's own layout (Board.svelte): 288px columns side by side, stacked on phones. */
  .placeholder-board {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 16px 16px;
    overflow: hidden;
    animation: fade-in 220ms ease-out 250ms backwards;
  }

  .ph-column {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 8px;
    width: 288px;
    padding: 0 8px 12px;
    border-radius: 12px;
    background: var(--bg-muted);
  }

  .placeholder-board .ph-title {
    width: 35%;
    margin: 16px 7px 8px;
    background: var(--border);
  }

  .ph-card {
    height: 82px;
    padding: 16px 13px;
    border: 1px solid var(--border);
    border-radius: 10px;
    background: var(--bg);
  }

  @media (max-width: 899px) {
    .placeholder-board {
      flex-direction: column;
      align-items: stretch;
      gap: 16px;
    }

    .ph-column {
      width: auto;
    }
  }
</style>
