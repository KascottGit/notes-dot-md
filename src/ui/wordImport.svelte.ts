/**
 * Word import (SPEC "Word import and export"): a picked `.docx` checked,
 * converted while the dialog asks for its title and type, then created as a
 * note, board or story with its images, and opened, with Undo.
 */
import type { Note, NoteKind } from '../drive/notes';
import { uniqueFileName, titleFromFileName } from '../drive/names';
import type { WordMarkdown } from '../editor/wordImport';
import { errorText, type ToastMessage } from './messages';

interface WordImportHost {
  /** The category new documents go to (General under "All notes"); null until loaded. */
  folderId: () => string | null;
  /** File names of the notes in a category, for the ` (2)` rule. */
  namesIn: (folderId: string) => string[];
  /** `Notes/.attachments/`. */
  imagesFolder: () => Promise<string>;
  /** Put the new note in the list and open it. */
  open: (note: Note, text: string) => Promise<void>;
  /** Move a note and its images to the trash (with its own Undo). */
  remove: (note: Note) => void;
  toast: (toast: ToastMessage) => void;
}

/** The dialog's type chips: the first is the default. */
export const IMPORT_KINDS: { id: NoteKind; label: string }[] = [
  { id: 'note', label: 'Note' },
  { id: 'board', label: 'Board' },
  { id: 'story', label: 'Story' },
];

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** What the picker takes: `.docx` (on iPhone, from the Files app). */
export const WORD_ACCEPT = `.docx,${DOCX_TYPE}`;

const isWordFile = (file: File) => file.type === DOCX_TYPE || /\.docx$/i.test(file.name);

export function createWordImport(host: WordImportHost) {
  /** The file waiting in the dialog: its suggested title. */
  let pending = $state<{ title: string } | null>(null);
  let folderId: string | null = null;
  /** The conversion, started as soon as the file is picked. */
  let converted: Promise<WordMarkdown> | null = null;

  /** A Word file is being dragged over the page (where the browser says what it is). */
  let dragging = $state(false);
  let dragEnd: ReturnType<typeof setTimeout> | undefined;

  /**
   * Dragging files over the page: a Word file (or a file of a type the
   * browser doesn't name, as Safari does) may be dropped anywhere. Images
   * are left to the editor and the card images dialog.
   */
  function dragOver(event: DragEvent) {
    const items = [...(event.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');
    if (pending || !items.some((i) => i.type === DOCX_TYPE || i.type === '')) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (items.some((i) => i.type === DOCX_TYPE)) {
      dragging = true;
      // Dragover repeats while the file is over the page; it stops when it leaves.
      clearTimeout(dragEnd);
      dragEnd = setTimeout(() => (dragging = false), 200);
    }
  }

  /**
   * A drop on the page, caught before the editor sees it (it would put the
   * file in the note as text): a Word file is imported like a picked one.
   */
  function drop(event: DragEvent) {
    dragging = false;
    const file = [...(event.dataTransfer?.files ?? [])].find(isWordFile);
    if (!file || pending) return;
    event.preventDefault();
    event.stopPropagation();
    void picked(file);
  }

  /** A file was picked: check it, start converting it, and ask for its title and type. */
  async function picked(file: File) {
    folderId = host.folderId();
    if (!folderId) return;
    // The import's code (and the libraries) load on first use.
    let problem: string | null;
    try {
      const word = await import('./wordFiles');
      problem = await word.wordFileCheck(file);
      if (!problem) converted = word.readWordFile(file);
    } catch (err) {
      problem = `Can't read this file: ${errorText(err)}`;
    }
    if (problem || !converted) {
      host.toast({ message: problem ?? "Can't read this file." });
      return;
    }
    converted.catch(() => {});
    const name = file.name.replace(/\.docx$/i, '');
    pending = { title: titleFromFileName(uniqueFileName(name, host.namesIn(folderId))) };
  }

  /** The dialog's Import: an error to show in it, or null when the import has started. */
  async function submit(title: string, kind: string): Promise<string | null> {
    if (!converted || !folderId) return null;
    let doc: WordMarkdown;
    try {
      doc = await converted;
    } catch (err) {
      console.warn("Couldn't read the Word file:", err);
      return "Can't read this file.";
    }
    // Cancelled while the file was still being converted.
    if (pending === null || !folderId) return null;
    const folder = folderId;
    converted = null;
    pending = null;
    void run(doc, title.trim(), kind as NoteKind, folder);
    return null;
  }

  function cancel() {
    pending = null;
    converted = null;
  }

  async function run(doc: WordMarkdown, title: string, kind: NoteKind, folder: string) {
    host.toast({ message: 'Importing…' });
    try {
      const { importWord } = await import('./wordFiles');
      const result = await importWord(doc, title, kind, folder, host.imagesFolder);
      await host.open(result.note, result.text);
      const { leftOut } = result;
      host.toast({
        message: leftOut
          ? `Imported · ${leftOut} ${leftOut === 1 ? 'image' : 'images'} left out`
          : 'Imported',
        action: { label: 'Undo', run: () => host.remove(result.note) },
      });
    } catch (err) {
      host.toast({ message: `Couldn't import "${title}": ${errorText(err)}` });
    }
  }

  return {
    get pending() {
      return pending;
    },
    get dragging() {
      return dragging;
    },
    picked,
    dragOver,
    drop,
    submit,
    cancel,
  };
}
