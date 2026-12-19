<!--
  Undo and Redo floating over the note, board or story on phones (SPEC "Undo
  and Redo on phones"), in place of the format bar's: above the bar while
  typing, in the corner with the keyboard closed. Workspace renders it only
  when there is something to undo or redo; CSS there hides it while a title or
  other text field outside the editor has focus. `data-floating` tells the
  editor and keyboardFit to keep the cursor above it.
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

  function keepFocus(event: Event) {
    event.preventDefault();
  }
</script>

<!-- Tapping keeps the cursor and the keyboard where they are, like the format bar. -->
<div
  class="undo-pill"
  role="toolbar"
  aria-label="Undo and redo"
  tabindex="-1"
  data-floating
  onmousedown={keepFocus}
  onpointerdown={keepFocus}
>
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
      /* Above the format bar while it shows (--format-bar, set in app.css). */
      bottom: calc(16px + var(--format-bar, env(safe-area-inset-bottom)));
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
      bottom: calc(80px + var(--format-bar, env(safe-area-inset-bottom)));
    }
  }
</style>
