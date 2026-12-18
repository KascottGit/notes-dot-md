/**
 * Import from the device (SPEC "Import from the device"): which picked or
 * dropped files become which notes in which categories, and creating them.
 * No DOM: the files come in as plain items with their folder path.
 */
import type { DriveClient } from '../drive/client';
import { createFolder, createNoteFromText, type Category, type Note } from '../drive/notes';
import { sanitizeCategoryName, titleFromFileName, uniqueFileName } from '../drive/names';

/** Files over this size are skipped and named. */
export const IMPORT_MAX_BYTES = 1024 * 1024;

/** How many files are created at once. */
const AT_ONCE = 4;

const IMPORTABLE = /\.(md|markdown|txt)$/i;

/** A file to import: its name, size and the folders it is in, below the picked or dropped folder. */
export interface ImportItem<F> {
  file: F;
  name: string;
  size: number;
  /** Folder names from the picked folder down; [] for a loose file or one at the folder's root. */
  dirs: string[];
}

export function isImportableName(name: string): boolean {
  return IMPORTABLE.test(name);
}

/** Where a note goes: a category that exists, or one the import creates (by name). */
export type ImportTarget = { id: string } | { newCategory: string };

export interface ImportPlan<F> {
  notes: { item: ImportItem<F>; title: string; target: ImportTarget }[];
  /** Categories to create, in the order first needed. */
  newCategories: string[];
  /** Files over the size limit, by name. */
  tooBig: string[];
}

/**
 * Plan an import. Hidden files and folders (`.obsidian`, `.git`) and files
 * other than markdown and text are left out. Each top-level folder becomes a
 * category (an existing one with the same name, any case, is used); files at
 * the root go to `selectedId`. Titles get ` (2)` etc. against the category's
 * notes and each other.
 */
export function planImport<F>(
  items: ImportItem<F>[],
  categories: Category[],
  selectedId: string,
  namesIn: (folderId: string) => string[],
): ImportPlan<F> {
  const plan: ImportPlan<F> = { notes: [], newCategories: [], tooBig: [] };
  const taken = new Map<string, string[]>();
  const takenIn = (key: string, existing: () => string[]) => {
    let names = taken.get(key);
    if (!names) taken.set(key, (names = existing()));
    return names;
  };
  for (const item of items) {
    if ([...item.dirs, item.name].some((part) => part.startsWith('.'))) continue;
    if (!isImportableName(item.name)) continue;
    if (item.size > IMPORT_MAX_BYTES) {
      plan.tooBig.push(item.name);
      continue;
    }
    const folder = item.dirs.length ? sanitizeCategoryName(item.dirs[0]!) : '';
    let target: ImportTarget = { id: selectedId };
    let key = `id:${selectedId}`;
    let existing = () => namesIn(selectedId);
    if (folder) {
      const match = categories.find((c) => c.name.toLowerCase() === folder.toLowerCase());
      if (match) {
        target = { id: match.id };
        key = `id:${match.id}`;
        existing = () => namesIn(match.id);
      } else {
        const name =
          plan.newCategories.find((n) => n.toLowerCase() === folder.toLowerCase()) ?? folder;
        if (!plan.newCategories.includes(name)) plan.newCategories.push(name);
        target = { newCategory: name };
        key = `new:${name.toLowerCase()}`;
        existing = () => [];
      }
    }
    const names = takenIn(key, existing);
    const fileName = uniqueFileName(item.name.replace(IMPORTABLE, ''), names);
    names.push(fileName);
    plan.notes.push({ item, title: titleFromFileName(fileName), target });
  }
  return plan;
}

export interface ImportRun<F> {
  drive: DriveClient;
  rootId: string;
  read: (file: F) => Promise<string>;
  /** A category was created. */
  createdCategory: (category: Category) => void;
  /** A note was created, with its text. */
  created: (note: Note, text: string) => void;
  /** Called after each file, done or failed. */
  progress: (done: number, total: number) => void;
}

export interface ImportResult {
  notes: Note[];
  categories: Category[];
  /** Files that couldn't be read or created, by name. */
  failed: string[];
}

/**
 * Create the planned notes, a few at a time; a file that fails is named and
 * the rest carry on. A category that can't be created fails its files.
 */
export async function runImport<F>(plan: ImportPlan<F>, run: ImportRun<F>): Promise<ImportResult> {
  const result: ImportResult = { notes: [], categories: [], failed: [] };
  const made = new Map<string, string | null>();
  for (const name of plan.newCategories) {
    try {
      const category = await createFolder(run.drive, run.rootId, name);
      made.set(name, category.id);
      result.categories.push(category);
      run.createdCategory(category);
    } catch (err) {
      console.warn(`Couldn't create the category "${name}":`, err);
      made.set(name, null);
    }
  }
  let next = 0;
  let done = 0;
  const total = plan.notes.length;
  async function worker() {
    while (next < total) {
      const { item, title, target } = plan.notes[next++]!;
      try {
        const folderId = 'id' in target ? target.id : made.get(target.newCategory);
        if (!folderId) throw new Error('No category');
        const text = await run.read(item.file);
        const note = await createNoteFromText(run.drive, folderId, title, text);
        result.notes.push(note);
        run.created(note, text);
      } catch (err) {
        console.warn(`Couldn't import "${item.name}":`, err);
        result.failed.push(item.name);
      }
      run.progress(++done, total);
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, total) }, worker));
  return result;
}
