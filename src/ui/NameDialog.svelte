<!--
  A small dialog that asks for a name, e.g. for a new category. With
  `choices`, a row of chips under the name picks one of them (the first to
  start with), e.g. what a Word file is imported as. With `suggestions`, a
  row of chips under the name offers names that fit what is typed; a tap
  takes one at once, e.g. the tags in a document that aren't saved yet.
  `children` shows under the name, e.g. a new tag's color.
-->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Chip from './Chip.svelte';
  import ChipRow from './ChipRow.svelte';

  interface Props {
    open: boolean;
    title: string;
    label: string;
    initial?: string;
    confirmLabel: string;
    choices?: { id: string; label: string }[];
    /** Names to offer (shown with `suggestionPrefix`), filtered by what is typed. */
    suggestions?: string[];
    suggestionPrefix?: string;
    /** Resolves to an error message to show, or null when done. `choice`: the picked choice's id. */
    onSubmit: (name: string, choice: string) => Promise<string | null>;
    onClose: () => void;
    children?: Snippet;
  }

  let {
    open,
    title,
    label,
    initial = '',
    confirmLabel,
    choices = [],
    suggestions = [],
    suggestionPrefix = '',
    onSubmit,
    onClose,
    children,
  }: Props = $props();

  let dialog = $state<HTMLDialogElement>();
  let input = $state<HTMLInputElement>();
  let value = $state('');
  let choice = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) {
      value = initial;
      choice = choices[0]?.id ?? '';
      error = null;
      dialog.showModal();
      input?.select();
    }
    if (!open && dialog.open) dialog.close();
  });

  /** Suggestions that contain what is typed (without the prefix), case ignored. */
  const shownSuggestions = $derived.by(() => {
    let typed = value.trim().toLowerCase();
    if (suggestionPrefix && typed.startsWith(suggestionPrefix)) {
      typed = typed.slice(suggestionPrefix.length);
    }
    return suggestions.filter((s) => s.toLowerCase().includes(typed));
  });

  function submit(event: SubmitEvent) {
    event.preventDefault();
    void submitName(value);
  }

  async function submitName(name: string) {
    busy = true;
    try {
      error = await onSubmit(name, choice);
      if (!error) onClose();
    } finally {
      busy = false;
    }
  }
</script>

<dialog
  bind:this={dialog}
  class:wide={!!children}
  onclose={onClose}
  oncancel={(e) => busy && e.preventDefault()}
  aria-labelledby="name-dialog-title"
>
  <form onsubmit={submit}>
    <h2 id="name-dialog-title">{title}</h2>
    <label>
      <span>{label}</span>
      <input bind:this={input} bind:value disabled={busy} autocomplete="off" />
    </label>
    {@render children?.()}
    {#if choices.length}
      <div class="choices">
        <ChipRow label="Type">
          {#each choices as c (c.id)}
            <Chip
              label={c.label}
              active={choice === c.id}
              disabled={busy}
              onclick={() => (choice = c.id)}
            />
          {/each}
        </ChipRow>
      </div>
    {/if}
    {#if shownSuggestions.length}
      <div class="choices">
        <ChipRow label="Suggestions">
          {#each shownSuggestions as s (s)}
            <Chip
              label={suggestionPrefix + s}
              disabled={busy}
              onclick={() => {
                value = s;
                void submitName(s);
              }}
            />
          {/each}
        </ChipRow>
      </div>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <div class="actions">
      <button type="button" class="secondary" disabled={busy} onclick={onClose}>Cancel</button>
      <button type="submit" class="primary" disabled={busy || !value.trim()}>{confirmLabel}</button>
    </div>
  </form>
</dialog>

<style>
  dialog {
    width: min(400px, calc(100vw - 32px));
    padding: 20px;
    border: 1px solid var(--border);
    border-radius: 12px;
    background: var(--bg);
    color: var(--text);
  }

  /* Room for a row of nine tag swatches. */
  dialog.wide {
    width: min(440px, calc(100vw - 32px));
  }

  dialog::backdrop {
    background: rgb(0 0 0 / 40%);
  }

  h2 {
    margin: 0 0 12px;
    font-size: 1.125rem;
  }

  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  label span {
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  input {
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg);
    color: var(--text);
    font: inherit;
    font-size: 16px;
  }

  /* The chips line up with the input (the row has its own side padding). */
  .choices {
    margin: 12px -8px 0;
  }

  .choices :global(.chips) {
    padding-bottom: 0;
  }

  .error {
    margin: 8px 0 0;
    color: var(--danger);
    font-size: 0.875rem;
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 16px;
  }

  button {
    min-height: 44px;
    padding: 0 16px;
    border-radius: 8px;
    font: inherit;
    cursor: pointer;
  }

  .secondary {
    border: 1px solid var(--border);
    background: var(--bg-muted);
    color: var(--text);
  }

  .primary {
    border: 0;
    background: var(--accent);
    color: var(--on-accent);
    font-weight: 600;
  }

  button:disabled {
    opacity: 0.6;
  }
</style>
