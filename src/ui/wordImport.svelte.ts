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

/** What the picker takes: `.docx` (on iPhone, from the Files app). */
export const WORD_ACCEPT =
  '.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function createWordImport(host: WordImportHost) {
  /** The file waiting in the dialog: its suggested title. */
  let pending = $state<{ title: string } | null>(null);
  let folderId: string | null = null;
  /** The conversion, started as soon as the file is picked. */
  let converted: Promise<WordMarkdown> | null = null;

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
    picked,
    submit,
    cancel,
  };
}
