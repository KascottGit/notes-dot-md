/** Creating, renaming and deleting categories (SPEC "Category management"). */
import { drive } from '../drive/appDrive';
import { sanitizeCategoryName } from '../drive/names';
import {
  createFolder,
  DEFAULT_FOLDER_NAME,
  folderContents,
  moveNote,
  renameFolder,
  trashFolder,
  type Category,
  type Folders,
  type Note,
} from '../drive/notes';
import { sortCategories } from '../store/noteList';
import { errorText, type ToastMessage } from './messages';

interface CategoryHost {
  /** Null until the list has loaded. */
  readonly folders: Folders | null;
  categories: Category[];
  /** The category filter; null = All notes. */
  selected: string | null;
  replaceNote: (note: Note) => void;
  refreshList: () => Promise<boolean>;
  toast: (toast: ToastMessage) => void;
  setError: (error: string | null) => void;
}

export function createCategoryActions(host: CategoryHost) {
  /** Check a category name; returns an error message or the clean name. */
  function checkName(raw: string, except?: string): { name: string } | { error: string } {
    const name = sanitizeCategoryName(raw);
    if (!name) return { error: 'Please enter a name.' };
    const taken = host.categories.some(
      (c) => c.id !== except && c.name.toLowerCase() === name.toLowerCase(),
    );
    return taken ? { error: `There is already a category called "${name}".` } : { name };
  }

  async function create(raw: string): Promise<string | null> {
    if (!host.folders) return null;
    const checked = checkName(raw);
    if ('error' in checked) return checked.error;
    try {
      const created = await createFolder(drive, host.folders.rootId, checked.name);
      host.categories = sortCategories([...host.categories, created], host.folders.defaultId);
      host.selected = created.id;
      return null;
    } catch (err) {
      return `Couldn't create the category: ${errorText(err)}`;
    }
  }

  /** Inline rename from the list. Problems show as a toast; the name stays as it was. */
  async function rename(category: Category, raw: string) {
    if (!host.folders) return;
    const checked = checkName(raw, category.id);
    if ('error' in checked) {
      host.toast({ message: checked.error });
      return;
    }
    try {
      const renamed = await renameFolder(drive, category.id, checked.name);
      host.categories = sortCategories(
        host.categories.map((c) => (c.id === renamed.id ? renamed : c)),
        host.folders.defaultId,
      );
    } catch (err) {
      host.toast({ message: `Couldn't rename the category: ${errorText(err)}` });
    }
  }

  /**
   * Delete a category: only when empty, else offer to move its notes to General
   * first. The folder goes to the Drive trash.
   */
  async function remove(category: Category) {
    if (!host.folders || category.id === host.folders.defaultId) return;
    host.setError(null);
    try {
      const { notes: inside, otherFiles } = await folderContents(drive, category.id);
      if (otherFiles > 0) {
        alert(
          `"${category.name}" also holds ${otherFiles} file(s) that aren't notes. ` +
            'Move or delete those in Google Drive first.',
        );
        return;
      }
      if (inside.length > 0) {
        const plural = inside.length === 1 ? 'note' : 'notes';
        if (
          !confirm(
            `"${category.name}" has ${inside.length} ${plural}. Move them to ${DEFAULT_FOLDER_NAME} and delete the category?`,
          )
        ) {
          return;
        }
        // One at a time, so name clashes in General get (2), (3)... correctly.
        for (const note of inside)
          host.replaceNote(await moveNote(drive, note, host.folders.defaultId));
      } else if (!confirm(`Delete the category "${category.name}"? It goes to the Drive trash.`)) {
        return;
      }
      await trashFolder(drive, category.id);
      host.categories = host.categories.filter((c) => c.id !== category.id);
      if (host.selected === category.id) host.selected = null;
    } catch (err) {
      host.setError(`Couldn't delete the category: ${errorText(err)}`);
      void host.refreshList().catch(() => {});
    }
  }

  return { create, rename, remove };
}
