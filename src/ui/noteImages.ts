/** The Drive files behind notes' images: their folder, and the trash following their note's. */
import { drive } from '../drive/appDrive';
import { attachmentsFolder, noteImages, readNote, setTrashed, type Note } from '../drive/notes';
import { driveImageIds } from '../editor/markdown';

/** `rootId`: the `Notes/` folder, null until it is known. */
export function createNoteImages(rootId: () => string | null) {
  /** `Notes/.attachments/`, found or created the first time a card image is added. */
  let folderId: Promise<string> | null = null;
  function folder(): Promise<string> {
    const root = rootId();
    if (!root) return Promise.reject(new Error('The notes folder is not loaded yet.'));
    if (!folderId) {
      folderId = attachmentsFolder(drive, root);
      folderId.catch(() => (folderId = null));
    }
    return folderId;
  }

  /**
   * A deleted note's or board's images go to the Drive trash with it (SPEC
   * "Delete a note"), so they aren't left behind in `Notes/.attachments/`.
   * Resolves to the ones moved; if this fails they just stay where they are.
   */
  async function trash(note: Note, text: string | null): Promise<string[]> {
    const root = rootId();
    if (!root) return [];
    try {
      const linked = driveImageIds(text ?? (await readNote(drive, note.id)));
      const ids = await noteImages(drive, root, note.id, linked, false);
      const moved = await Promise.allSettled(ids.map((id) => setTrashed(drive, id, true)));
      return ids.filter((_, i) => moved[i]?.status === 'fulfilled');
    } catch (err) {
      console.warn("Couldn't move the note's images to the trash:", err);
      return [];
    }
  }

  /** A note restored from Recently deleted: its images (still linked in it) come back too. */
  async function untrash(note: Note) {
    const root = rootId();
    if (!root) return;
    try {
      const linked = driveImageIds(await readNote(drive, note.id));
      if (linked.length === 0) return;
      const ids = await noteImages(drive, root, note.id, linked, true);
      await Promise.allSettled(ids.map((id) => setTrashed(drive, id, false)));
    } catch (err) {
      console.warn("Couldn't restore the note's images:", err);
    }
  }

  return { folder, trash, untrash };
}
