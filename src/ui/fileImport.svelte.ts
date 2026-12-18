/**
 * Import from the device (SPEC "Import from the device"): markdown and text
 * files from the New menu's pickers or dropped on the page become notes,
 * with a progress toast and Undo.
 */
import type { DriveClient } from '../drive/client';
import { folderContents, trashFolder, trashNote, type Category, type Note } from '../drive/notes';
import {
  IMPORT_MAX_BYTES,
  isImportableName,
  planImport,
  runImport,
  type ImportItem,
  type ImportResult,
} from '../store/fileImport';
import { errorText, type ToastMessage } from './messages';

interface FileImportHost {
  drive: DriveClient;
  /** `Notes/`; null until loaded. */
  rootId: () => string | null;
  /** The category loose files go to (General under "All notes"); null until loaded. */
  folderId: () => string | null;
  categories: () => Category[];
  /** File names of the notes in a category, for the ` (2)` rule. */
  namesIn: (folderId: string) => string[];
  addedCategory: (category: Category) => void;
  removedCategory: (id: string) => void;
  /** A note to show in the list: imported (with its text), or back after a failed Undo. */
  added: (note: Note, text?: string) => void;
  /** Take notes out of the list (closing one that is open) before they go to the trash. */
  removing: (notes: Note[]) => Promise<void>;
  /** A Word file picked on its own: the Word import's dialog. */
  wordFile: (file: File) => void;
  toast: (toast: ToastMessage) => void;
}

/** What "Import files…" takes: markdown and text, and Word files (SPEC "Import a Word file"). */
export const IMPORT_ACCEPT =
  '.md,.markdown,.txt,text/markdown,text/plain,.docx,' +
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Types a browser may give markdown and text files while they are dragged. */
const TEXT_TYPES = ['text/markdown', 'text/x-markdown', 'text/plain'];

/** "Import folder…" is offered where the browser can pick folders: not on phones and tablets. */
export function canPickFolders(): boolean {
  return (
    typeof document !== 'undefined' &&
    'webkitdirectory' in document.createElement('input') &&
    matchMedia('(pointer: fine)').matches
  );
}

/** Up to three names, then how many more. */
function names(list: string[]): string {
  const shown = list.slice(0, 3).join(', ');
  return list.length > 3 ? `${shown} and ${list.length - 3} more` : shown;
}

const plural = (n: number) => `${n} ${n === 1 ? 'note' : 'notes'}`;

async function fileItem(entry: FileSystemFileEntry, dirs: string[]): Promise<ImportItem<File>> {
  const file = await new Promise<File>((resolve, reject) => entry.file(resolve, reject));
  return { file, name: file.name, size: file.size, dirs };
}

/** Every file under a dropped folder, with its path below it. Hidden folders aren't entered. */
async function walk(dir: FileSystemDirectoryEntry, dirs: string[], out: ImportItem<File>[]) {
  const reader = dir.createReader();
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
      reader.readEntries(resolve, reject),
    );
    if (batch.length === 0) return;
    for (const entry of batch) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory) {
        await walk(entry as FileSystemDirectoryEntry, [...dirs, entry.name], out);
      } else if (isImportableName(entry.name)) {
        out.push(await fileItem(entry as FileSystemFileEntry, dirs));
      }
    }
  }
}

export function createFileImport(host: FileImportHost) {
  let running = false;
  let dragging = $state(false);
  let dragEnd: ReturnType<typeof setTimeout> | undefined;

  /** Picked with "Import files…" or "Import folder…" (whose files carry their path). */
  function picked(files: File[]) {
    const items = files.map((file) => {
      // `Vault/Projects/a.md`: the picked folder's own name is left out.
      const parts = file.webkitRelativePath ? file.webkitRelativePath.split('/') : [file.name];
      return { file, name: file.name, size: file.size, dirs: parts.slice(1, -1) };
    });
    const word = files.find((f) => /\.docx$/i.test(f.name));
    const folder = files.some((f) => f.webkitRelativePath);
    if (word && !folder && !items.some((i) => isImportableName(i.name))) {
      host.wordFile(word);
      return;
    }
    void start(items);
  }

  /** Markdown or text files (or a file of a type the browser doesn't name) dragged over the page. */
  function dragOver(event: DragEvent) {
    if (event.defaultPrevented) return;
    const items = [...(event.dataTransfer?.items ?? [])].filter((i) => i.kind === 'file');
    if (!items.some((i) => i.type === '' || TEXT_TYPES.includes(i.type))) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (items.some((i) => TEXT_TYPES.includes(i.type))) {
      dragging = true;
      // Dragover repeats while the file is over the page; it stops when it leaves.
      clearTimeout(dragEnd);
      dragEnd = setTimeout(() => (dragging = false), 200);
    }
  }

  /**
   * A drop on the page, caught before the editor sees it: markdown and text
   * files, and folders, are imported. Anything else (images) is left alone.
   */
  function drop(event: DragEvent) {
    dragging = false;
    if (event.defaultPrevented) return;
    const transfer = event.dataTransfer;
    if (!transfer) return;
    // Entries can only be read during the drop event itself.
    const entries = [...transfer.items]
      .filter((i) => i.kind === 'file')
      .map((i) => i.webkitGetAsEntry?.() ?? null);
    const files = [...transfer.files];
    const hasFolder = entries.some((e) => e?.isDirectory);
    if (!hasFolder && !files.some((f) => isImportableName(f.name))) return;
    event.preventDefault();
    event.stopPropagation();
    // Still loading: nothing to import into yet, but the file stays out of the note.
    if (!host.folderId()) return;
    void (async () => {
      const items: ImportItem<File>[] = [];
      try {
        if (hasFolder) {
          for (const entry of entries) {
            if (!entry || entry.name.startsWith('.')) continue;
            if (entry.isDirectory) await walk(entry as FileSystemDirectoryEntry, [], items);
            else items.push(await fileItem(entry as FileSystemFileEntry, []));
          }
        } else {
          for (const f of files) items.push({ file: f, name: f.name, size: f.size, dirs: [] });
        }
      } catch (err) {
        host.toast({ message: `Couldn't read the folder: ${errorText(err)}` });
        return;
      }
      await start(items);
    })();
  }

  async function start(items: ImportItem<File>[]) {
    const rootId = host.rootId();
    const folderId = host.folderId();
    if (!rootId || !folderId) return;
    if (running) {
      host.toast({ message: 'An import is still running.' });
      return;
    }
    const plan = planImport(items, host.categories(), folderId, host.namesIn);
    const tooBig = plan.tooBig.length
      ? `over ${IMPORT_MAX_BYTES / 1024 / 1024} MB, not imported: ${names(plan.tooBig)}`
      : '';
    if (plan.notes.length === 0) {
      host.toast({
        message: tooBig
          ? tooBig[0]!.toUpperCase() + tooBig.slice(1)
          : 'No markdown or text files to import.',
      });
      return;
    }
    running = true;
    host.toast({ message: `Importing 0 of ${plan.notes.length}…` });
    let result: ImportResult;
    try {
      result = await runImport(plan, {
        drive: host.drive,
        rootId,
        read: (file) => file.text(),
        createdCategory: host.addedCategory,
        created: host.added,
        progress: (done, total) => {
          if (done < total) host.toast({ message: `Importing ${done} of ${total}…` });
        },
      });
    } finally {
      running = false;
    }
    const parts = [
      result.notes.length ? `Imported ${plural(result.notes.length)}` : '',
      result.failed.length ? `couldn't import ${names(result.failed)}` : '',
      tooBig,
    ].filter(Boolean);
    const message = parts.join(' · ');
    host.toast({
      message: message[0]!.toUpperCase() + message.slice(1),
      ...(result.notes.length || result.categories.length
        ? { action: { label: 'Undo', run: () => void undo(result) } }
        : {}),
    });
  }

  /** Undo: the imported notes to the Drive trash, and the new categories if they are empty. */
  async function undo(result: ImportResult) {
    await host.removing(result.notes);
    const trashed = await Promise.allSettled(result.notes.map((n) => trashNote(host.drive, n.id)));
    const failed = result.notes.filter((_, i) => trashed[i]!.status === 'rejected');
    for (const note of failed) host.added(note);
    for (const category of result.categories) {
      try {
        const left = await folderContents(host.drive, category.id);
        if (left.notes.length || left.otherFiles) continue;
        await trashFolder(host.drive, category.id);
        host.removedCategory(category.id);
      } catch (err) {
        console.warn(`Couldn't remove the category "${category.name}":`, err);
      }
    }
    const moved = result.notes.length - failed.length;
    host.toast({
      message: failed.length
        ? `Moved ${plural(moved)} to trash · couldn't move ${names(failed.map((n) => n.title))}`
        : `Moved ${plural(moved)} to trash`,
    });
  }

  return {
    get dragging() {
      return dragging;
    },
    picked,
    dragOver,
    drop,
  };
}
