<!--
  The overview strip (SPEC "Overview strip"): a thin strip beside the scroll
  bar with a mark per heading, placed by height (the scroll bar itself shows
  the part on screen). It only reads: jumping goes through onJump, scrolling through the
  scroller. Notes give it their headings; stories will give it chapters and tiles.
  Mouse: always shown; hover names a mark, a click jumps, dragging scrolls.
  Touch: shown while scrolling; grab it to scrub, letting go jumps.
-->
<script lang="ts" module>
  /** A mark: `top` from 0 (top of the content) to 1 (bottom). */
  export interface StripMark {
    top: number;
    level: number;
    label: string;
    /** Its color is the tag's saved color (without `#`). */
    tag?: string;
  }

  export interface StripState<M extends StripMark = StripMark> {
    marks: M[];
    current: number;
  }
</script>

<script lang="ts" generics="M extends StripMark">
  import { onDestroy } from 'svelte';

  interface Props {
    /** Read the marks now. */
    read: () => StripState<M>;
    /** The element that scrolls. */
    scroller: HTMLElement;
    /** Changes whenever the content may have changed (re-read then). */
    version: number;
    onJump: (mark: M) => void;
  }

  let { read, scroller, version, onJump }: Props = $props();

  let now = $state<StripState<M>>({ marks: [], current: -1 });
  /** Shown at all: two headings or more, and taller than two screens. */
  let enough = $state(false);
  /** How far the scroll bar takes from the right edge. */
  let scrollbar = $state(0);
  let frame = 0;

  function update() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      now = read();
      enough = now.marks.length >= 2 && scroller.scrollHeight > 2 * scroller.clientHeight;
      scrollbar = scroller.offsetWidth - scroller.clientWidth;
    });
  }

  const fine = window.matchMedia('(hover: hover) and (pointer: fine)');
  let mouse = $state(fine.matches);
  const onPointerKind = () => (mouse = fine.matches);

  /** Touch screens: shown while scrolling, and for 1.5s after. */
  let awake = $state(false);
  let sleepTimer: ReturnType<typeof setTimeout> | undefined;
  const SLEEP_MS = 1500;

  function wake() {
    awake = true;
    clearTimeout(sleepTimer);
    sleepTimer = setTimeout(() => {
      if (!scrubbing) awake = false;
    }, SLEEP_MS);
  }

  function onScroll() {
    update();
    if (!mouse) wake();
  }

  $effect(() => {
    void version;
    update();
  });

  $effect(() => {
    const el = scroller;
    el.addEventListener('scroll', onScroll, { passive: true });
    fine.addEventListener('change', onPointerKind);
    // The content's height changes as images load and lines wrap anew.
    const observer = new ResizeObserver(update);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    const content = el.querySelector('.cm-content');
    if (content) observer.observe(content);
    return () => {
      el.removeEventListener('scroll', onScroll);
      fine.removeEventListener('change', onPointerKind);
      observer.disconnect();
    };
  });

  onDestroy(() => {
    cancelAnimationFrame(frame);
    clearTimeout(sleepTimer);
  });

  // ---------------------------------------------------------- Pointer

  let strip = $state<HTMLDivElement>();
  /** The mark named in the label (mouse) or the bubble (scrubbing). */
  let named = $state<number | null>(null);
  let namedAt = $state(0);
  let scrubbing = $state(false);
  let press: { id: number; y: number; moved: boolean } | null = null;

  /** Where a point is on the strip, 0–1. */
  function fraction(clientY: number): number {
    const r = strip!.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientY - r.top) / Math.max(r.height, 1)));
  }

  /** The mark within a few pixels of a point (mouse), or -1. */
  function markNear(clientY: number, px = 6): number {
    const r = strip!.getBoundingClientRect();
    let best = -1;
    let bestDistance = px;
    now.marks.forEach((m, i) => {
      const d = Math.abs(r.top + m.top * r.height - clientY);
      if (d <= bestDistance) [best, bestDistance] = [i, d];
    });
    return best;
  }

  /** The last mark at or above a point (scrubbing): the section the point is in. */
  function markAbove(clientY: number): number {
    const f = fraction(clientY);
    let found = now.marks.length > 0 ? 0 : -1;
    now.marks.forEach((m, i) => {
      if (m.top <= f) found = i;
    });
    return found;
  }

  /** Scroll so a point of the strip is in the middle of the screen. */
  function scrollTo(clientY: number) {
    scroller.scrollTop = fraction(clientY) * scroller.scrollHeight - scroller.clientHeight / 2;
  }

  function name(index: number, clientY: number) {
    named = index < 0 ? null : index;
    if (strip) namedAt = clientY - strip.getBoundingClientRect().top;
  }

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0 || !strip) return;
    event.preventDefault();
    try {
      strip.setPointerCapture(event.pointerId);
    } catch {
      // No such pointer any more (it was let go meanwhile): the moves still come.
    }
    press = { id: event.pointerId, y: event.clientY, moved: false };
    if (!mouse) {
      scrubbing = true;
      clearTimeout(sleepTimer);
      name(markAbove(event.clientY), event.clientY);
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!press) {
      if (mouse) name(markNear(event.clientY), event.clientY);
      return;
    }
    if (event.pointerId !== press.id) return;
    if (Math.abs(event.clientY - press.y) > 3) press.moved = true;
    if (!press.moved) return;
    if (mouse) {
      named = null;
      scrollTo(event.clientY);
    } else {
      name(markAbove(event.clientY), event.clientY);
    }
  }

  function onPointerUp(event: PointerEvent) {
    if (!press || event.pointerId !== press.id) return;
    const { moved } = press;
    press = null;
    if (mouse) {
      if (moved) return;
      const near = markNear(event.clientY, 8);
      const mark = now.marks[near];
      if (mark) onJump(mark);
      else scrollTo(event.clientY);
      return;
    }
    // Touch: letting go after a drag jumps; a tap alone does nothing.
    const target = named === null ? undefined : now.marks[named];
    scrubbing = false;
    named = null;
    wake();
    if (moved && target) onJump(target);
  }

  function onPointerCancel() {
    press = null;
    scrubbing = false;
    named = null;
  }

  /** H1 longest, H3 and deeper the shortest. */
  const width = (level: number) => (level <= 1 ? 12 : level === 2 ? 8 : 5);
  const shown = $derived(enough && (mouse || awake || scrubbing));
</script>

{#if enough}
  <div
    class="overview"
    class:mouse
    class:shown
    class:scrubbing
    style:right="{scrollbar}px"
    bind:this={strip}
    role="presentation"
    aria-hidden="true"
    onpointerdown={onPointerDown}
    onpointermove={onPointerMove}
    onpointerup={onPointerUp}
    onpointercancel={onPointerCancel}
    onpointerleave={() => {
      if (!press && mouse) named = null;
    }}
  >
    <div class="track">
      {#each now.marks as mark, i (i)}
        <div
          class="mark"
          class:current={i === now.current}
          class:tagged={mark.tag !== undefined}
          data-tag={mark.tag?.toLowerCase()}
          style:top="{mark.top * 100}%"
          style:width="{width(mark.level)}px"
        ></div>
      {/each}
    </div>
    {#if named !== null && now.marks[named]}
      {@const mark = now.marks[named]!}
      <!-- Colored like its mark: the tag's color, or the accent for the current section. -->
      <div
        class="label"
        class:bubble={scrubbing}
        class:tagged={mark.tag !== undefined}
        class:current={mark.tag === undefined && named === now.current}
        data-tag={mark.tag?.toLowerCase()}
        style:top="{namedAt}px"
      >
        {mark.label}
      </div>
    {/if}
  </div>
{/if}

<style>
  /* Touch: a 44px wide area to grab, the marks drawn at its right edge. */
  .overview {
    position: absolute;
    top: 8px;
    bottom: 8px;
    z-index: 5;
    width: 44px;
    opacity: 0;
    pointer-events: none;
    touch-action: none;
    transition: opacity 200ms ease;
  }

  .overview.shown {
    opacity: 1;
    pointer-events: auto;
  }

  /* Mouse: about 12px, always there. */
  .overview.mouse {
    width: 16px;
  }

  .track {
    position: absolute;
    top: 0;
    right: 2px;
    bottom: 0;
    width: 12px;
    border-radius: 4px;
  }

  .scrubbing .track {
    background: color-mix(in srgb, var(--bg-muted) 85%, transparent);
  }

  .mark {
    position: absolute;
    right: 0;
    height: 2px;
    margin-top: -1px;
    border-radius: 1px;
    background: var(--text-muted);
    opacity: 0.7;
  }

  .mark.tagged {
    background: var(--tag-color, var(--text-muted));
    opacity: 1;
  }

  .mark.current {
    background: var(--accent);
    opacity: 1;
  }

  .label {
    position: absolute;
    right: 22px;
    max-width: min(60vw, 320px);
    padding: 3px 8px;
    overflow: hidden;
    border: 1px solid var(--border);
    border-radius: 6px;
    background: var(--bg);
    box-shadow: 0 4px 14px rgb(0 0 0 / 14%);
    color: var(--text);
    font-family: var(--font-ui);
    font-size: 0.8125rem;
    white-space: nowrap;
    text-overflow: ellipsis;
    transform: translateY(-50%);
    pointer-events: none;
  }

  .label.tagged,
  .label.current {
    --label-color: var(--tag-color, var(--accent));
    border-color: color-mix(in srgb, var(--label-color) 45%, var(--border));
    background: color-mix(in srgb, var(--label-color) 14%, var(--bg));
    color: var(--label-color);
  }

  .label.current {
    --label-color: var(--accent);
  }

  /* Scrubbing: a bigger bubble, clear of the finger. */
  .label.bubble {
    right: 52px;
    padding: 6px 12px;
    font-size: 0.9375rem;
  }
</style>
