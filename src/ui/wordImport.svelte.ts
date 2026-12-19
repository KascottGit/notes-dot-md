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

export const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const isWordFile = (file: File) => file.type === DOCX_TYPE || /\.docx$/i.test(file.name);

export function createWordImport(host: WordImportHost) {
  /** The file waiting in the dialog: its suggested title. */
  let pending = $state<{ title: string } | null>(null);
  let folderId: string | null = null;
  /** The conversion, started as soon as the file is picked. */
  let converted: Promise<WordMarkdown> | null = null;

  /** Files waiting for the dialog, after the one in it (SPEC "Import a Word file"). */
  const queue: File[] = [];
  /** A file is being checked, before its dialog opens. */
  let checking = false;

  /** Word files picked or dropped: each opens the dialog in turn. */
  function picked(files: File[]) {
    queue.push(...files);
    if (!checking && !pending) void next();
  }

  async function next() {
    const file = queue.shift();
    if (!file) return;
    checking = true;
    const opened = await check(file).finally(() => (checking = false));
    if (!opened) void next();
  }

  /** Check a file, start converting it, and ask for its title and type. False when it can't. */
  async function check(file: File): Promise<boolean> {
    folderId = host.folderId();
    if (!folderId) return false;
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
      return false;
    }
    converted.catch(() => {});
    const name = file.name.replace(/\.docx$/i, '');
    pending = { title: titleFromFileName(uniqueFileName(name, host.namesIn(folderId))) };
    return true;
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
    void next();
    return null;
  }

  function cancel() {
    pending = null;
    converted = null;
    void next();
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
    picked,
    submit,
    cancel,
  };
}
