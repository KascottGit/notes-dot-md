<!--
  A `Menu` of actions, each with its icon, or with a dot in a saved tag's
  color (the Tag… menu of board cards and story tiles). Picking one runs it.
  The parent places it, as for `Menu`.
-->
<script lang="ts" module>
  import { savedTags, type TagColors } from '../store/tagColors';
  import type { IconName } from './icons';

  export interface ActionItem {
    id: string;
    label: string;
    icon: IconName;
    /** A tag (without `#`): shown with a dot in its color in place of the icon. */
    tag?: string;
    /** The tag has no color yet: an empty ring for its dot. */
    unsaved?: boolean;
    run: () => void;
  }

  /**
   * The Tag… menu: the saved tags in their colors, then the document's other
   * tags (picking one saves it with a color), then "New tag…".
   */
  export function colorItems(
    colors: TagColors,
    unsaved: readonly string[],
    pick: (tag: string) => void,
    newTag: () => void,
  ): ActionItem[] {
    return [
      ...savedTags(colors).map((tag) => ({
        id: `tag:${tag}`,
        label: `#${tag}`,
        icon: 'tag' as const,
        tag,
        run: () => pick(tag),
      })),
      ...unsaved.map((tag) => ({
        id: `tag:${tag}`,
        label: `#${tag}`,
        icon: 'tag' as const,
        tag,
        unsaved: true,
        run: () => pick(tag),
      })),
      { id: 'new', label: 'New tag…', icon: 'plus', run: newTag },
    ];
  }

  /** The Tag… menu item to mark as current: the first tag, if it is saved. */
  export const colorCurrent = (tag: string | undefined) =>
    tag ? `tag:${tag.toLowerCase()}` : undefined;
</script>

<script lang="ts">
  import Icon from './Icon.svelte';
  import Menu from './Menu.svelte';

  interface Props {
    items: ActionItem[];
    label: string;
    anchor: HTMLElement;
    left?: number | undefined;
    current?: string | undefined;
    onClose: () => void;
  }

  let { items, label, anchor, left, current, onClose }: Props = $props();
</script>

<Menu
  {items}
  {label}
  {anchor}
  {...left === undefined ? {} : { left }}
  {current}
  onSelect={(it) => it.run()}
  {onClose}
>
  {#snippet item(it)}
    <span class="action">
      {#if it.tag}
        <span class="dot" class:unsaved={it.unsaved} data-tag={it.tag}></span>
      {:else}
        <Icon name={it.icon} />
      {/if}
      {it.label}
    </span>
  {/snippet}
</Menu>

<style>
  .action {
    display: inline-flex;
    gap: 10px;
    align-items: center;
  }

  /* A saved tag's color, where other items have their icon. */
  .dot {
    flex: none;
    width: 14px;
    height: 14px;
    margin: 0 3px;
    border-radius: 50%;
    background: var(--tag-color, var(--text-muted));
  }

  .dot.unsaved {
    border: 2px solid var(--text-muted);
    background: none;
  }
</style>
