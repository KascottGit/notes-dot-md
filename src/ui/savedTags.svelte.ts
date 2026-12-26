/** The open note's or board's saved tags (SPEC "Tags"): the Tags dialog's state and saving colors. */
import { drive } from '../drive/appDrive';
import { setNoteProperties, type Note } from '../drive/notes';
import {
  checkTagName,
  nextTagColor,
  noteTagColors,
  tagColorCss,
  tagColorProperty,
  TAG_PROPERTY,
  type TagColor,
  type TagColors,
} from '../store/tagColors';
import { errorText, type ToastMessage } from './messages';

interface TagsHost {
  /** App properties of the note that shows (also while it loads), if any. */
  shownProperties: () => Record<string, string> | undefined;
  /** The open note, unless it is read-only. */
  editableNote: () => Note | undefined;
  /** The newest metadata of a note. */
  latestNote: (id: string) => Note | undefined;
  /** Put a changed note into the list and the open session. */
  replaceNote: (note: Note) => void;
  toast: (toast: ToastMessage) => void;
}

/** Call while a component is being set up: it keeps the tags' style sheet with an effect. */
export function createSavedTags(host: TagsHost) {
  /** The open note's or board's saved tags and their colors (on its file). */
  const colors = $derived<TagColors>(noteTagColors(host.shownProperties() ?? {}));
  let open = $state(false);

  /** One style sheet gives the open document's saved tags their colors, wherever they show. */
  $effect(() => {
    const css = tagColorCss(colors);
    let sheet = document.getElementById('mdnotes-tag-colors');
    if (!sheet) {
      sheet = document.createElement('style');
      sheet.id = 'mdnotes-tag-colors';
      document.head.append(sheet);
    }
    sheet.textContent = css;
  });

  let adding = $state(false);
  /** The color picked in the New tag dialog. */
  let newColor = $state<TagColor>('red');
  /** The tag whose color swatches show in the Tags list. */
  let expanded = $state<string | null>(null);

  /** Save a new tag with the color picked in the New tag dialog. */
  async function add(raw: string): Promise<string | null> {
    const checked = checkTagName(raw, colors);
    if ('error' in checked) return checked.error;
    // Shows at once; saved to Drive in the background, so the dialog closes right away.
    void pick(checked.tag, newColor);
    return null;
  }

  /**
   * Give a tag a color from the Tags list or a card's Tag… menu: a tag that
   * isn't saved yet is checked and saved (with the next free color, if none is given).
   */
  function color(tag: string, picked?: TagColor) {
    const key = tag.toLowerCase();
    if (!(key in colors)) {
      const checked = checkTagName(key, colors);
      if ('error' in checked) {
        host.toast({ message: checked.error });
        return;
      }
    }
    void pick(key, picked ?? colors[key] ?? nextTagColor(colors));
  }

  /** Remove a saved tag (the text in notes stays), with Undo. */
  function remove(tag: string) {
    const color = colors[tag];
    if (!color) return;
    void pick(tag, null);
    host.toast({
      message: `#${tag} removed from saved tags`,
      action: { label: 'Undo', run: () => void pick(tag, color) },
    });
  }

  /**
   * Color changes shown already but not yet in Drive: note id → lower-case
   * tag → color (null: removed).
   */
  // Not shown directly (the notes are), so plain Maps.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const unsavedColors = new Map<string, Map<string, TagColor | null>>();
  /** Saves run one after another, so a quick change isn't overtaken by an earlier one. */
  let colorSaves: Promise<void> = Promise.resolve();

  /** The note as saved, with its color changes still on their way on top. */
  function withUnsaved(note: Note): Note {
    const pending = unsavedColors.get(note.id);
    if (!pending?.size) return note;
    return { ...note, appProperties: withColor(note.appProperties, pending) };
  }

  function withColor(
    appProperties: Record<string, string>,
    colors: Map<string, TagColor | null>,
  ): Record<string, string> {
    const next = { ...appProperties };
    for (const [tag, color] of colors) {
      if (color) next[TAG_PROPERTY + tag] = color;
      else delete next[TAG_PROPERTY + tag];
    }
    return next;
  }

  /**
   * Set a saved tag's color in the open note or board, or remove the tag
   * (null). Shows at once; Drive is updated in the background.
   */
  function pick(tag: string, color: TagColor | null): Promise<void> {
    const note = host.editableNote();
    if (!note) return Promise.resolve();
    const key = tag.toLowerCase();
    const before = noteTagColors(note.appProperties)[key] ?? null;
    let pending = unsavedColors.get(note.id);
    if (!pending) {
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not shown directly, as above
      pending = new Map();
      unsavedColors.set(note.id, pending);
    }
    const queue = pending;
    queue.set(key, color);
    host.replaceNote(withUnsaved(note));
    const settle = () => {
      if (queue.get(key) === color) queue.delete(key);
    };
    colorSaves = colorSaves.then(async () => {
      try {
        const saved = await setNoteProperties(
          drive,
          host.latestNote(note.id) ?? note,
          tagColorProperty(key, color),
        );
        settle();
        host.replaceNote(withUnsaved(saved));
      } catch (err) {
        settle();
        const latest = host.latestNote(note.id) ?? note;
        host.replaceNote(
          withUnsaved({
            ...latest,
            // eslint-disable-next-line svelte/prefer-svelte-reactivity -- not shown directly
            appProperties: withColor(latest.appProperties, new Map([[key, before]])),
          }),
        );
        host.toast({ message: `Couldn't save the color for #${key}: ${errorText(err)}` });
      }
    });
    return colorSaves;
  }

  return {
    get colors() {
      return colors;
    },
    get open() {
      return open;
    },
    set open(value) {
      open = value;
    },
    get adding() {
      return adding;
    },
    /** Opening the New tag dialog picks the first color no saved tag has yet. */
    set adding(value) {
      if (value && !adding) newColor = nextTagColor(colors);
      adding = value;
    },
    get newColor() {
      return newColor;
    },
    set newColor(value) {
      newColor = value;
    },
    get expanded() {
      return expanded;
    },
    set expanded(value) {
      expanded = value;
    },
    pick,
    color,
    add,
    remove,
  };
}
