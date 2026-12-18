<!--
  Undo and Redo floating over the note, board or story on phones while the
  format bar is hidden (SPEC "Undo and Redo on phones"): after a board drag, an
  archive, or typing and closing the keyboard. Workspace renders it only when
  there is something to undo or redo; CSS there hides it while a text field
  has focus (the format bar then has its own Undo and Redo).
-->
<script lang="ts">
  import IconButton from './IconButton.svelte';

  interface Props {
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
  }

  let { canUndo, canRedo, onUndo, onRedo }: Props = $props();
</script>

<div class="undo-pill" role="group" aria-label="Undo and redo">
  <IconButton icon="undo" label="Undo" disabled={!canUndo} onclick={onUndo} />
  <IconButton icon="redo" label="Redo" disabled={!canRedo} onclick={onRedo} />
</div>

<style>
  .undo-pill {
    display: none;
  }

  @media (max-width: 899px) {
    .undo-pill {
      position: absolute;
      /* Clear of the overview strip at the right edge (24px). */
      right: 32px;
      bottom: calc(16px + env(safe-area-inset-bottom));
      z-index: 10;
      display: flex;
      border: 1px solid var(--border);
      border-radius: 23px;
      background: var(--bg);
      box-shadow: 0 4px 14px rgb(0 0 0 / 25%);
      transition: bottom 180ms ease;
    }

    /* While a toast shows (one line, 52px high), it moves up above it, like the list's New button. */
    :global(body:has(.toast)) .undo-pill {
      bottom: calc(80px + env(safe-area-inset-bottom));
    }
  }
</style>
