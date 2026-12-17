/** Recently deleted (SPEC "Delete a note"): the dialog's state, loading the trash, restoring. */
import { drive } from '../drive/appDrive';
import { listTrashedNotes, setTrashed, type Note, type TrashedNote } from '../drive/notes';
import { errorText } from './messages';

interface DeletedHost {
  categoryIds: () => string[];
  /** Put a restored note back in the list. */
  restored: (note: Note) => void;
  untrashImages: (note: Note) => Promise<void>;
}

export function createRecentlyDeleted(host: DeletedHost) {
  let open = $state(false);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let deleted = $state<TrashedNote[]>([]);
  /** Feedback inside the dialog (a toast outside it can't be tapped while it's open). */
  let toast = $state<string | null>(null);

  async function show() {
    open = true;
    toast = null;
    error = null;
    loading = true;
    try {
      deleted = await listTrashedNotes(drive, host.categoryIds());
    } catch (err) {
      error = `Couldn't load the trash: ${errorText(err)}`;
    } finally {
      loading = false;
    }
  }

  /** Take a note back out of the Drive trash, into its category. */
  async function restore(id: string) {
    const item = deleted.find((d) => d.note.id === id);
    if (!item) return;
    deleted = deleted.filter((d) => d.note.id !== id);
    try {
      await setTrashed(drive, id, false);
      void host.untrashImages(item.note);
      host.restored(item.note);
      toast = `"${item.note.title}" is back`;
    } catch (err) {
      deleted = [item, ...deleted];
      toast = `Couldn't restore "${item.note.title}": ${errorText(err)}`;
    }
  }

  const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
  function when(iso: string): string {
    if (!iso) return '';
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- never changes
    const date = new Date(iso);
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read once
    return new Date().toDateString() === date.toDateString()
      ? `today ${timeFormat.format(date)}`
      : dateFormat.format(date);
  }

  return {
    get open() {
      return open;
    },
    get loading() {
      return loading;
    },
    get error() {
      return error;
    },
    get notes() {
      return deleted;
    },
    get toast() {
      return toast;
    },
    show,
    restore,
    when,
    close: () => (open = false),
    closeToast: () => (toast = null),
  };
}
