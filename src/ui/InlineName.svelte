<!--
  A name you rename by editing it in place: note titles, category names.
  Looks like plain text until hovered or focused. Enter or leaving the field
  saves, Escape cancels. Always use this for renaming, never a dialog.
  With `wrap`, a long name wraps onto more lines instead of being cut off
  (board card titles); it is still one line of text. With `hideTags`, its
  `#tags` are left out until it is being edited. With `lineClip` (and
  `wrap`), the name shows line by line as it wraps at full width, and the
  lines near its top can be cut short with an ellipsis, each on its own, to
  make room for buttons over its end (a parent sets `--line-clip`).
-->
<script lang="ts">
  import { findTags, withoutTags } from '../editor/tags';

  interface Props {
    value: string;
    /** For screen readers, e.g. "Note title". */
    label: string;
    readonly?: boolean;
    /** Save a new name. Resolves when done; the field then shows `value` again. */
    onCommit: (name: string) => Promise<void>;
    /** After Enter, e.g. to move on to the note text. */
    onDone?: () => void;
    /** True while a rename is being saved. */
    busy?: boolean;
    /** Wrap long names onto more lines instead of cutting them off. */
    wrap?: boolean;
    /** An empty name is a name too (a story tile with no title); else emptying it cancels. */
    allowEmpty?: boolean;
    /** Shown in the empty field. */
    placeholder?: string;
    /** Leave the name's `#tags` (and the space after each) out while not editing it. */
    hideTags?: boolean;
    /**
     * With `wrap`: the lines that start less than this many px below the field's
     * top end `--line-clip` (a parent's CSS width, default 0) early, with an
     * ellipsis, while not editing; the lines keep their breaks.
     */
    lineClip?: number;
  }

  let {
    value,
    label,
    readonly = false,
    onCommit,
    onDone,
    busy = $bindable(false),
    wrap = false,
    allowEmpty = false,
    placeholder,
    hideTags = false,
    lineClip,
  }: Props = $props();

  let input = $state<HTMLInputElement | HTMLTextAreaElement>();

  /** A wrapping field is as tall as its text, also when its width changes. */
  /** The width the height was last worked out for. */
  let fittedWidth = -1;

  function fit() {
    const el = input;
    if (!(el instanceof HTMLTextAreaElement)) return;
    fittedWidth = el.clientWidth;
    // Measuring collapses the field for a moment. Hold its surroundings at their
    // height meanwhile, or a scrollbar around it can come and go and change
    // the width being measured.
    const parent = el.parentElement;
    const held = parent?.style.minHeight ?? '';
    if (parent) parent.style.minHeight = `${parent.offsetHeight}px`;
    el.style.height = 'auto';
    // The text's height plus the field's border (its box includes the border).
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
    if (parent) parent.style.minHeight = held;
  }

  /** Again after the layout settles (e.g. a scrollbar appearing narrows the column). */
  const refit = () => {
    fit();
    requestAnimationFrame(fit);
  };

  $effect(() => {
    void draft;
    fit();
  });

  $effect(() => {
    const el = input;
    if (!(el instanceof HTMLTextAreaElement)) return;
    const observer = new ResizeObserver(() => {
      // Only a new width changes the wrapping (our own height changes don't).
      if (el.clientWidth !== fittedWidth) refit();
    });
    observer.observe(el);
    refit();
    // Text gets wider or narrower when the web font arrives.
    void document.fonts.ready.then(refit);
    document.fonts.addEventListener('loadingdone', refit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', refit);
    };
  });
  let draft = $state('');
  let editing = $state(false);

  /** The name as shown without its tags; null when it shows as it is (no tags, or editing). */
  const shown = $derived.by(() => {
    const name = readonly ? value : draft;
    return !hideTags || editing || findTags(name).length === 0 ? null : withoutTags(name);
  });

  /** The text shown line by line (lineClip), or null when the field shows itself. */
  const clipped = $derived.by(() => {
    if (lineClip === undefined || !wrap || editing) return null;
    const text = shown ?? (readonly ? value : draft);
    return text === '' ? null : text;
  });

  /** The name as it wraps at full width (a hidden copy), measured into lines. */
  let mirror = $state<HTMLElement>();
  let lines = $state<{ text: string; clip: boolean }[]>([]);

  function measure() {
    const node = mirror?.firstChild;
    if (!mirror || !(node instanceof Text) || lineClip === undefined) {
      lines = [];
      return;
    }
    const top = mirror.getBoundingClientRect().top;
    const range = document.createRange();
    const found: { text: string; clip: boolean }[] = [];
    let start = 0;
    let lineTop: number | null = null;
    const end = (at: number) => {
      if (lineTop !== null)
        found.push({ text: node.data.slice(start, at).trim(), clip: lineTop - top < lineClip });
    };
    // Each character's box (whole code points, so emoji stay whole); a lower one starts a line.
    for (const m of node.data.matchAll(/./gsu)) {
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const box = range.getClientRects()[0];
      if (!box || box.width === 0) continue;
      if (lineTop === null || box.top > lineTop + box.height / 2) {
        end(m.index);
        start = m.index;
        lineTop = box.top;
      }
    }
    end(node.data.length);
    lines = found;
  }

  $effect(() => {
    void clipped;
    const el = mirror;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    document.fonts.addEventListener('loadingdone', measure);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', measure);
    };
  });

  // Show the current name, except while typing or while a rename is on its way.
  $effect(() => {
    const current = value;
    if (!editing && !busy) draft = current;
  });

  /** Focus with all text selected (e.g. a new note's "Untitled"). */
  export function focus() {
    input?.focus();
    input?.select();
  }

  async function commit() {
    const next = draft.trim();
    if ((!next && !allowEmpty) || next === value) {
      editing = false;
      draft = value;
      return;
    }
    busy = true;
    editing = false;
    try {
      await onCommit(next);
    } finally {
      // The field then shows the final name (it may differ, e.g. "Plan (2)").
      busy = false;
    }
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault();
      input?.blur(); // Saves via blur.
      onDone?.();
    } else if (event.key === 'Escape') {
      draft = value;
      editing = false;
      input?.blur();
    }
  }
</script>

{#snippet byLine(text: string)}
  <!-- The same text twice in one spot: a hidden copy that wraps (measured), and its lines. -->
  <span class="by-line">
    <span class="inline-name wrap mirror" aria-hidden="true" bind:this={mirror}>{text}</span>
    <span
      class="inline-name wrap lines"
      title={readonly ? value : undefined}
      aria-hidden={!readonly}
    >
      {#if lines.length === 0}{text}{:else}{#each lines as line, i (i)}<span
            class="line"
            class:clip={line.clip}>{line.text}</span
          >{/each}{/if}
    </span>
  </span>
{/snippet}

{#if readonly && clipped !== null}
  {@render byLine(clipped)}
{:else if readonly}
  <!-- Same box as the input, so editable and fixed names line up. -->
  <span class="inline-name" class:wrap title={value}>{shown ?? value}</span>
{:else if wrap}
  {#if clipped !== null}
    <!-- The name line by line; the field lies under it until it is tapped. -->
    {@render byLine(clipped)}
  {:else if shown !== null}
    <!-- The name without its tags; the field lies under it until it is tapped. -->
    <span class="inline-name wrap shown" aria-hidden="true">{shown}</span>
  {/if}
  <textarea
    bind:this={input}
    class="inline-name wrap"
    class:under={clipped !== null || shown !== null}
    rows="1"
    aria-label={label}
    {placeholder}
    bind:value={draft}
    readonly={busy}
    enterkeyhint="done"
    autocomplete="off"
    spellcheck="false"
    onfocus={() => (editing = true)}
    onblur={commit}
    onkeydown={onKeydown}
    oninput={() => {
      // Still one line of text: a pasted line break becomes a space.
      if (/\n/.test(draft)) draft = draft.replace(/\s*\n\s*/g, ' ');
    }}></textarea>
{:else}
  <input
    bind:this={input}
    class="inline-name"
    aria-label={label}
    {placeholder}
    title={draft}
    bind:value={draft}
    readonly={busy}
    enterkeyhint="done"
    autocomplete="off"
    spellcheck="false"
    onfocus={() => (editing = true)}
    onblur={commit}
    onkeydown={onKeydown}
  />
{/if}

<style>
  .inline-name {
    width: 100%;
    min-width: 0;
    margin-left: -6px;
    padding: 2px 6px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: none;
    color: var(--text);
    font-family: var(--font-heading);
    /* 16px+ so focusing it never zooms on phones. */
    font-size: 1.0625rem;
    font-weight: 600;
    text-overflow: ellipsis;
  }

  .inline-name:hover:not([readonly]) {
    border-color: var(--border);
  }

  .inline-name:focus:not([readonly]) {
    border-color: var(--accent);
    outline: none;
  }

  span.inline-name {
    display: block;
    overflow: hidden;
    /* The same height as the input (inputs use normal, not the page's line height). */
    line-height: normal;
    white-space: nowrap;
  }

  .inline-name.wrap {
    display: block;
    overflow: hidden;
    line-height: 1.3;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  textarea.inline-name {
    resize: none;
  }

  /* lineClip: the copy and the lines in one grid cell, so they have the same width. */
  .by-line {
    display: grid;
  }

  .by-line > .inline-name {
    grid-area: 1 / 1;
  }

  .mirror {
    visibility: hidden;
  }

  .line {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .line.clip {
    padding-right: var(--line-clip, 0px);
    transition: padding-right 120ms ease;
  }

  /* Always selectable, also inside a drag handle that turns selection off (board cards). */
  input.inline-name,
  textarea.inline-name {
    user-select: text;
    -webkit-user-select: text;
  }

  /* Holds its place for focusing, under the name shown with its tags. */
  textarea.inline-name.under {
    position: absolute;
    top: 0;
    left: 0;
    opacity: 0;
  }
</style>
