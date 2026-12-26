<!-- The signed-in app: note list and editor. -->
<script lang="ts">
  import { onDestroy, onMount, setContext, tick } from 'svelte';
  import { redo, undo } from '@codemirror/commands';
  import type { StateCommand } from '@codemirror/state';
  import { auth } from '../auth/google';
  import { drive } from '../drive/appDrive';
  import {
    createNote,
    ensureFolders,
    getNote,
    listCategoriesAndNotes,
    moveNote,
    copyNoteImages,
    saveNote,
    readNote,
    renameNote,
    setNoteProperties,
    propertyChanges,
    setTrashed,
    setPinned,
    isBoardNote,
    isPinned,
    NOTE_KINDS,
    noteKind,
    typeProperties,
    type NoteKind,
    trashNote,
    untrashNote,
    type Category,
    type Folders,
    type Note,
  } from '../drive/notes';
  import {
    documentTags,
    documentMarker,
    NEW_BOARD_TEXT,
    parseBoard,
    visibleColumns,
  } from '../editor/board';
  import { NEW_STORY_TEXT } from '../editor/story';
  import { countWords, driveImageIds } from '../editor/markdown';
  import type { TagSuggestion } from '../editor/tagComplete';
  import { savedTags, TAG_PROPERTY } from '../store/tagColors';
  import TagsDialog from './TagsDialog.svelte';
  import DeletedDialog from './DeletedDialog.svelte';
  import { aliasImage, driveImageLine, imageUrl, uploadImageFile } from './images';
  import { setDriveImageLoader } from '../editor/widgets';

  // Drive images in notes are loaded through the API (they aren't public).
  setDriveImageLoader(imageUrl);
  import { createEditor, type Editor } from '../editor/setup';
  import {
    loadSort,
    loadTypeFilter,
    matchesText,
    saveSort,
    saveTypeFilter,
    sortCategories,
    type SortOrder,
    type TypeFilter,
  } from '../store/noteList';
  import { NoteSession, type ConflictChoice, type SessionState } from '../store/noteSession';
  import { clearStash, readStash, saveStash, type Stash } from '../store/stash';
  import { safeLocalStorage } from '../store/storage';
  import { loadListCache, saveListCache } from '../store/listCache';
  import { hashForNote, noteFromHash, forgetLastNote } from '../store/route';
  import type { Account } from '../drive/account';
  import Board from './Board.svelte';
  import Story from './Story.svelte';
  import OverviewStrip from './OverviewStrip.svelte';
  import type { Overview, OverviewMark } from '../editor/outline';
  import ConflictDialog from './ConflictDialog.svelte';
  import ListBrand from './ListBrand.svelte';
  import NameDialog from './NameDialog.svelte';
  import TagSwatches from './TagSwatches.svelte';
  import NoteHeader from './NoteHeader.svelte';
  import NoteList from './NoteList.svelte';
  import OpeningPlaceholder from './OpeningPlaceholder.svelte';
  import Toast from './Toast.svelte';
  import { downloadFile } from './download';
  import Toolbar from './Toolbar.svelte';
  import UndoPill from './UndoPill.svelte';
  import { createCategoryActions } from './categoryActions';
  import { errorText, type ToastMessage } from './messages';
  import { createNoteImages } from './noteImages';
  import { createNoteSearch } from './noteSearch.svelte';
  import { createRecentlyDeleted } from './recentlyDeleted.svelte';
  import { createSavedTags } from './savedTags.svelte';
  import { createWordImport, IMPORT_KINDS } from './wordImport.svelte';
  import { canPickFolders, createFileImport, IMPORT_ACCEPT } from './fileImport.svelte';

  interface Props {
    account: Account | null;
    onSignOut: () => void;
    /** Dev builds only: drop the access token to test renewal. */
    onExpireToken?: (() => void) | undefined;
  }

  let { account, onSignOut, onExpireToken }: Props = $props();

  let folders = $state<Folders | null>(null);
  let categories = $state<Category[]>([]);
  let notes = $state<Note[]>([]);
  let loading = $state(true);
  /** Category filter; null = All notes. */
  let selectedCategory = $state<string | null>(null);
  let sort = $state<SortOrder>(loadSort());
  let typeFilter = $state<TypeFilter>(loadTypeFilter());
  let lastListLoad = 0;
  /** The new-category dialog is open. */
  let creatingCategory = $state(false);
  let header = $state<NoteHeader>();
  let toast = $state<ToastMessage | null>(null);
  let listError = $state<string | null>(null);
  let openError = $state<string | null>(null);

  let editorEl = $state<HTMLDivElement>();
  let editor: Editor | null = null;
  /** The editor exists (it is made once, on the first note opened). */
  let editorReady = $state(false);
  let session: NoteSession | null = null;
  let sessionState = $state<SessionState | null>(null);
  /** A note that was tapped and is still loading: its screen shows right away. */
  let opening = $state<Note | null>(null);
  /** Counts opens, so a slow load that was overtaken by another is dropped. */
  let openSeq = 0;
  /** The note header shows the loading note (title, category) until its text arrives. */
  /** A new note shown before its file exists in Drive; it is created in the background. */
  let creating = $state<Note | null>(null);
  /** The background creation: true once the file exists and the note is saved as usual. */
  let creatingTask: Promise<boolean> | null = null;
  const headerState = $derived<SessionState | null>(
    opening
      ? { note: opening, status: 'saved', error: null, conflict: false, readOnly: !opening.canEdit }
      : creating
        ? { note: creating, status: 'saved', error: null, conflict: false, readOnly: false }
        : sessionState,
  );
  /** Fade the text in once it has loaded (not on the very first open). */
  let fadeIn = $state(false);
  let board = $state<Board>();
  let story = $state<Story>();
  /** What to do with the tag made in the New tag dialog, besides saving it (a card's or tile's color). */
  let useNewTag: ((tag: string) => void) | null = null;
  /** The open note's first line is the board or story marker: it has a view of its own. */
  let layoutKind = $state<'board' | 'story' | null>(null);
  const layoutFile = $derived(layoutKind !== null);
  /** The user switched a board or story to its text. */
  let layoutAsText = $state(false);
  const layoutMode = $derived(layoutFile && !layoutAsText);
  /** The board or story view shown, for the format bar and the outline. */
  const layoutView = $derived(layoutKind === 'story' ? story : board);
  /** Its text, kept in step with the (hidden) editor, which stays the source of truth. */
  let layoutText = $state('');
  /** The board's columns (the Archive left out) or the story's chapters, for the outline button. */
  const layoutHeadings = $derived(
    !layoutMode
      ? 0
      : layoutKind === 'story'
        ? parseBoard(layoutText).columns.length - 1
        : visibleColumns(parseBoard(layoutText)).length,
  );
  /** Wider screens: the note list was hidden (remembered on this device). */
  const SIDEBAR_KEY = 'mdnotes.sidebarHidden';
  let sidebarHidden = $state(safeLocalStorage()?.getItem(SIDEBAR_KEY) === '1');
  /** Hidden only while a note is open; with nothing open the list is all there is. */
  const sidebarCollapsed = $derived(sidebarHidden && headerState !== null);

  function toggleSidebar() {
    sidebarHidden = !sidebarHidden;
    try {
      if (sidebarHidden) safeLocalStorage()?.setItem(SIDEBAR_KEY, '1');
      else safeLocalStorage()?.removeItem(SIDEBAR_KEY);
    } catch {
      // Only a preference.
    }
  }

  /** Which pane shows on narrow screens. */
  let view = $state<'list' | 'editor'>('list');
  /** Slide between list and note on phones, but not on the first screen. */
  let animate = $state(false);
  let firstView = true;
  $effect(() => {
    void view;
    if (firstView) firstView = false;
    else animate = true;
  });
  /**
   * The open note in the address bar (`#/n/<id>`), so a reload or bookmark
   * reopens it. On phones, opening a note adds a history entry, so Back
   * returns to the list; on wider screens the list is always shown, so the
   * entry is replaced instead.
   */
  const startRoute = noteFromHash(window.location.hash);
  /** False until the note from the URL (or the last note) has been reopened. */
  let routeReady = $state(false);
  /** history.back() was called; its popstate hasn't arrived yet. */
  let goingBack = false;
  const narrow = () => window.matchMedia('(max-width: 899px)').matches;
  /** A mouse: jumping to a heading also puts the cursor there (on phones it would open the keyboard). */
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const urlWith = (hash: string) => window.location.pathname + window.location.search + hash;
  const routeNoteId = $derived(opening?.id ?? sessionState?.note.id ?? null);

  $effect(() => {
    if (!routeReady || goingBack) return;
    const id = routeNoteId;
    const wanted = id && (view === 'editor' || !narrow()) ? hashForNote(id) : '';
    if (window.location.hash === wanted) return;
    const pushed = window.history.state?.mdnotesNote === true;
    if (!wanted && pushed) {
      // Back to the list on a phone: undo the note's entry, like the browser's Back.
      goingBack = true;
      window.history.back();
    } else if (wanted && narrow() && !noteFromHash(window.location.hash)) {
      window.history.pushState({ mdnotesNote: true }, '', urlWith(wanted));
    } else {
      window.history.replaceState(pushed ? window.history.state : null, '', urlWith(wanted));
    }
  });

  /** The browser's Back or Forward (or an edited address): show what the URL says. */
  function onPopState() {
    goingBack = false;
    const id = noteFromHash(window.location.hash);
    if (!id) {
      view = 'list';
      return;
    }
    if (id === routeNoteId) {
      view = 'editor';
      return;
    }
    const note = notes.find((n) => n.id === id);
    if (note) void openNote(note);
    else window.history.replaceState(null, '', urlWith(''));
  }

  /**
   * On start: reopen unsaved text from before a reload, else the note in the
   * URL, else (in a new tab) the last open note. A note that is gone is skipped.
   */
  async function reopenOnStart() {
    forgetLastNote(); // Kept by an earlier version, which reopened it in a new tab.
    if (listError) return;
    // On phones, put the list under the note, so Back goes there (after a
    // reload, the note's own entry is still there).
    const pushed = window.history.state?.mdnotesNote === true;
    if (narrow() && startRoute && !pushed) window.history.replaceState(null, '', urlWith(''));
    if (readStash()) {
      routeReady = true;
      await restoreStash();
      return;
    }
    const note = startRoute ? notes.find((n) => n.id === startRoute) : undefined;
    routeReady = true;
    if (note) await openNote(note);
  }

  /** Leaving for Google's sign-in page, with unsaved text stashed. */
  let redirecting = false;
  let stopStashOnRedirect: (() => void) | null = null;

  onMount(() => {
    // The list as last seen on this device shows at once; Drive refreshes it.
    const cached = loadListCache(auth.state.loginHint);
    if (cached) {
      folders = cached.folders;
      categories = cached.categories;
      notes = cached.notes;
      loading = false;
    }
    const loaded = loadList(cached !== null);
    void (cached ? reopenOnStart() : loaded.then(reopenOnStart));
    stopStashOnRedirect = auth.onBeforeRedirect(() => {
      redirecting = true;
      stashOpenNote();
    });
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('popstate', onPopState);
    window.addEventListener('keydown', onKeydown);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('visibilitychange', onVisibilityChange);
  });

  onDestroy(() => {
    window.removeEventListener('focus', onWindowFocus);
    window.removeEventListener('popstate', onPopState);
    window.removeEventListener('keydown', onKeydown);
    window.removeEventListener('beforeunload', onBeforeUnload);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    stopStashOnRedirect?.();
    noteSearch.dispose();
    clearTimeout(wordsTimer);
    session?.dispose();
    editor?.destroy();
  });

  /** Load the list from Drive. `background`: a saved list already shows; keep it on errors. */
  async function loadList(background = false) {
    if (!background) loading = true;
    listError = null;
    try {
      // With the folders known from last time, go straight to the list: it
      // shows whether they are still there (General is always among them).
      if (!(background && folders && (await refreshList()))) {
        folders = await ensureFolders(drive, safeLocalStorage());
        await refreshList();
      }
    } catch (err) {
      if (background) toast = { message: `Couldn't refresh your notes: ${errorText(err)}` };
      else listError = `Couldn't load your notes: ${errorText(err)}`;
    } finally {
      loading = false;
    }
  }

  /**
   * Keep the saved list (for the next start) in step with what shows.
   * Metadata only. Written once changes have settled for a moment, since it
   * holds every note.
   */
  const CACHE_DELAY_MS = 1000;
  function writeListCache() {
    const account = auth.state.loginHint;
    if (loading || listError || !folders || !account) return;
    saveListCache({
      account,
      folders: $state.snapshot(folders),
      categories: $state.snapshot(categories),
      notes: $state.snapshot(notes),
    });
  }
  $effect(() => {
    // Read here, so the effect runs again when one of them changes.
    void [notes, categories, folders, loading, listError];
    const timer = setTimeout(writeListCache, CACHE_DELAY_MS);
    return () => clearTimeout(timer);
  });

  /** Notes created in this session, kept when a list fetched before they existed arrives. */
  // Not shown anywhere, so a plain (non-reactive) Set.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const createdHere = new Set<string>();

  /** The image button's file picker (notes). */
  let notePicker = $state<HTMLInputElement>();

  /**
   * Upload images pasted, dropped or picked in a note, and put an image line
   * for each at its spot (where the cursor was), even if typing went on.
   */
  async function addNoteImages(files: File[], spot: number) {
    const ed = editor;
    if (!ed || files.length === 0) return;
    const title = (creating ?? sessionState?.note)?.title ?? 'Image';
    toast = {
      message: files.length === 1 ? 'Adding the image…' : `Adding ${files.length} images…`,
    };
    // The stored (proxied) object, to close only this message later.
    const adding = toast;
    try {
      const folder = await images.folder();
      // A new note's file has to exist first: its images are marked as its own.
      if (creatingTask) await creatingTask;
      const owner = session?.state.note.id;
      let lost = 0;
      for (const file of files) {
        const id = await uploadImageFile(folder, file, title, owner);
        if (!ed.insertAtSpot(spot, driveImageLine(id))) lost++;
      }
      if (lost) {
        toast = { message: 'The note was closed before the image could be put in it.' };
      } else if (toast === adding) {
        toast = null;
      }
    } catch (err) {
      toast = { message: `Couldn't add the image: ${errorText(err)}` };
    } finally {
      ed.dropSpot(spot);
    }
  }

  const images = createNoteImages(() => folders?.rootId ?? null);

  const tags = createSavedTags({
    shownProperties: () => headerState?.note.appProperties,
    editableNote: () => (session?.state.readOnly ? undefined : session?.state.note),
    latestNote,
    replaceNote,
    toast: (t) => (toast = t),
  });

  const wordImport = createWordImport({
    folderId: () => (folders ? (selectedCategory ?? folders.defaultId) : null),
    namesIn: (id) => notes.filter((n) => n.folderId === id).map((n) => n.name),
    imagesFolder: images.folder,
    async open(note, text) {
      notes = [...notes, note];
      createdHere.add(note.id);
      remember(note, text);
      await openNote(note);
    },
    remove: (note) => void deleteNote(note),
    toast: (t) => (toast = t),
  });

  /** The New menu's "From files…" and "From folder…" pickers. */
  let filesPicker = $state<HTMLInputElement>();
  let folderPicker = $state<HTMLInputElement>();

  const fileImport = createFileImport({
    drive,
    rootId: () => folders?.rootId ?? null,
    folderId: () => (folders ? (selectedCategory ?? folders.defaultId) : null),
    categories: () => categories,
    namesIn: (id) => notes.filter((n) => n.folderId === id).map((n) => n.name),
    addedCategory(category) {
      categories = sortCategories([...categories, category], folders?.defaultId ?? null);
    },
    removedCategory(id) {
      categories = categories.filter((c) => c.id !== id);
      if (selectedCategory === id) selectedCategory = null;
    },
    added(note, text) {
      notes = [...notes.filter((n) => n.id !== note.id), note];
      createdHere.add(note.id);
      if (text !== undefined) remember(note, text);
    },
    async removing(gone) {
      for (const note of gone) await closeDeleted(note);
      const ids = new Set(gone.map((n) => n.id));
      notes = notes.filter((n) => !ids.has(n.id));
    },
    wordFiles: wordImport.picked,
    toast: (t) => (toast = t),
  });

  const deleted = createRecentlyDeleted({
    categoryIds: () => categories.map((c) => c.id),
    restored: (note) => (notes = [...notes.filter((n) => n.id !== note.id), note]),
    untrashImages: images.untrash,
  });

  const categoryActions = createCategoryActions({
    get folders() {
      return folders;
    },
    get categories() {
      return categories;
    },
    set categories(value) {
      categories = value;
    },
    get selected() {
      return selectedCategory;
    },
    set selected(value) {
      selectedCategory = value;
    },
    replaceNote,
    refreshList,
    toast: (t) => (toast = t),
    setError: (error) => (openError = error),
  });

  const noteSearch = createNoteSearch({
    categoryIds: () => categories.map((c) => c.id),
    matchInMemory(q) {
      const found = [...recent.values()]
        .filter((r) => matchesText(r.text, q))
        .map((r) => r.note.id);
      const open = sessionState?.note.id;
      if (open && editor && matchesText(editor.getText(), q)) found.push(open);
      return found;
    },
  });

  /** The newest metadata of a note: the open one's session, else the list. */
  function latestNote(id: string): Note | undefined {
    const open = session?.state.note;
    return open?.id === id ? open : notes.find((n) => n.id === id);
  }

  /**
   * Tags to suggest while typing: the saved tags, then the other tags in the
   * open note or board (for a card, the whole board).
   */
  function tagSuggestions(): TagSuggestion[] {
    const saved = savedTags(tags.colors);
    const local = editor && sessionState ? documentTags(editor.getText()) : [];
    return [
      ...saved.map((tag) => ({ tag, saved: true })),
      ...local
        .filter((t) => !(t.toLowerCase() in tags.colors))
        .map((tag) => ({ tag, saved: false })),
    ];
  }
  function openTags() {
    tags.expanded = null;
    tags.open = true;
  }
  // Board cards have their own small editors; they get the tags from here.
  setContext('tags', tagSuggestions);

  /**
   * Boards: one undo history for the whole file (the hidden editor's), so
   * Undo also takes back a drag, an archive or a rename, not only typing in
   * the card that has the cursor.
   */
  const boardHistory = { undo: () => editor?.undo(), redo: () => editor?.redo() };
  setContext('history', boardHistory);

  /** The format bar on a board: Undo and Redo are the board's, the rest the card's. */
  function runOnBoard(command: StateCommand) {
    if (command === undo) boardHistory.undo();
    else if (command === redo) boardHistory.redo();
    else layoutView?.run(command);
  }

  /**
   * Board keys: Ctrl+Shift+O opens the columns outline (also from a card), and the undo keys
   * while no text field has the cursor (e.g. right after a drag).
   */
  function onKeydown(event: KeyboardEvent) {
    if (!layoutMode || !(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'o' && event.shiftKey) {
      event.preventDefault();
      header?.openOutline();
      return;
    }
    if (key !== 'z' && key !== 'y') return;
    const target = event.target as Element | null;
    if (target?.closest?.('input, textarea, select, [contenteditable], dialog')) return;
    event.preventDefault();
    if (key === 'y' || event.shiftKey) boardHistory.redo();
    else boardHistory.undo();
  }

  /**
   * Re-read categories and notes from Drive, so changes made there show up.
   * False (and nothing changed) if the known folders are no longer there.
   */
  async function refreshList(): Promise<boolean> {
    if (!folders) return false;
    lastListLoad = Date.now();
    const { categories: found, notes: loaded } = await listCategoriesAndNotes(
      drive,
      folders.rootId,
      categories.map((c) => c.id),
    );
    if (!found.some((c) => c.id === folders?.defaultId)) return false;
    categories = sortCategories(found, folders.defaultId);
    // The open note's metadata comes from its session, which is newer.
    const open = session?.state.note;
    const fresh = loaded.map((n) => (open && n.id === open.id ? open : n));
    const kept = notes.filter((n) => createdHere.has(n.id) && !loaded.some((l) => l.id === n.id));
    notes = [...fresh, ...kept];
    if (selectedCategory && !found.some((c) => c.id === selectedCategory)) {
      selectedCategory = null;
    }
    return true;
  }

  /**
   * Keep the open note (and unsaved text) in this tab across a reload: the
   * sign-in redirect, or iOS discarding the tab in the background.
   */
  function stashOpenNote() {
    if (!session || !editor) return;
    const { note } = session.state;
    saveStash({
      noteId: note.id,
      folderId: note.folderId,
      version: note.version,
      ...(session.isDirty() ? { unsaved: { base: session.baseText, text: editor.getText() } } : {}),
    });
  }

  /** After a reload: reopen the note, and put back text that wasn't saved yet. */
  async function restoreStash() {
    const stash = readStash();
    if (!stash || listError) return;
    try {
      const [fresh, text] = await Promise.all([
        getNote(drive, stash.noteId),
        readNote(drive, stash.noteId),
      ]);
      const note = { ...fresh, folderId: stash.folderId };
      if (!stash.unsaved || stash.unsaved.text === text) {
        show(note, text);
        clearStash();
        return;
      }
      restoreUnsaved(note, stash as Required<Stash>);
    } catch (err) {
      // Keep the stash so the text isn't lost; it is tried again on the next load.
      openError = `Couldn't reopen your last note: ${errorText(err)}`;
    }
  }

  function restoreUnsaved(note: Note, stash: Required<Stash>) {
    // Start from the version the edits were based on, so saving runs the
    // normal conflict check if the note changed on Drive in the meantime.
    show({ ...note, version: stash.version }, stash.unsaved.base);
    editor?.setText(stash.unsaved.text);
    session?.edited();
    void session?.save();
  }

  /** Save the open note before leaving it. False if its text can't be saved right now. */
  export async function flush(): Promise<boolean> {
    return session ? session.flush() : true;
  }

  /** Edits not yet on Drive, or a save in progress. */
  export function hasUnsavedWork(): boolean {
    return creating !== null || (session?.hasUnsavedWork() ?? false);
  }

  /**
   * Notes opened recently, with their text as last loaded or saved, newest
   * last. In memory only. Reopening one shows it at once, then checks Drive.
   */
  // Not shown anywhere, so a plain (non-reactive) Map.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const recent = new Map<string, { note: Note; text: string }>();
  const RECENT_MAX = 20;

  function remember(note: Note, text: string) {
    recent.delete(note.id);
    recent.set(note.id, { note, text });
    if (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value!);
  }

  /** Stop showing a note that is still loading (its result is dropped). */
  function cancelOpening() {
    openSeq++;
    opening = null;
  }

  /**
   * Open a note: its screen (title, category) shows at once, and the text
   * follows when Drive has sent it.
   */
  async function openNote(note: Note, focus = false, hit = false) {
    if (session && note.id === session.state.note.id) {
      // Back to the note that is already open, from a slow load or the list.
      if (opening) openError = null;
      cancelOpening();
      view = 'editor';
      return;
    }
    if (opening?.id === note.id) {
      view = 'editor';
      return;
    }
    const seq = ++openSeq;
    openError = null;
    // A new note still being created: let it finish, so its text is saved.
    if (creatingTask) {
      if (!(await settleCreating()) || seq !== openSeq) return;
      if (session && note.id === session.state.note.id) {
        view = 'editor';
        return;
      }
    }
    const cached = recent.get(note.id);
    // Fresh metadata, so the conflict check starts from the real current version.
    // Fetched while the current note saves, so the two waits overlap.
    const loaded = cached ? null : Promise.all([getNote(drive, note.id), readNote(drive, note.id)]);
    loaded?.catch(() => {}); // Handled below; may be dropped if the switch is refused.
    if (session && session.hasUnsavedWork()) {
      if (!(await session.flush())) {
        if (seq !== openSeq) return;
        openError =
          "This note has changes that couldn't be saved yet. Resolve that before switching.";
        view = 'editor';
        return;
      }
      if (seq !== openSeq) return;
    }
    if (cached) {
      // Seen before: show that text now, then check Drive like on window focus.
      // The version stays the one the text belongs to, so a newer one is noticed.
      const newer = Number(note.version) > Number(cached.note.version);
      const meta = newer ? note : cached.note;
      show({ ...meta, version: cached.note.version, folderId: note.folderId }, cached.text);
      if (focus) editor?.focus();
      if (hit) showSearchHit();
      void session?.checkRemote();
      return;
    }
    if (!loaded) return; // (Only when cached, handled above.)
    opening = note;
    view = 'editor';
    try {
      const [fresh, text] = await loaded;
      if (seq !== openSeq) return;
      // Went back to the list while it loaded (phones): fill it in, but stay there.
      // (The cast: TypeScript can't see that the Back button changed `view` during the await.)
      const stay = (view as 'list' | 'editor') === 'list';
      show({ ...fresh, folderId: note.folderId }, text, true);
      if (stay) view = 'list';
      else if (focus) editor?.focus();
      if (hit) showSearchHit();
    } catch (err) {
      if (seq !== openSeq) return;
      openError = `Couldn't open "${note.title}": ${errorText(err)}`;
    }
  }

  /**
   * A note opened from the search results: show where the searched text is
   * (the find bar, at its first match). Drive finds notes with every word
   * somewhere in them, so when the words aren't together, look for the first
   * one that is there. Not on boards, and not when only the title matched.
   */
  function showSearchHit() {
    const q = noteSearch.query.trim();
    if (!q || !editor || layoutMode) return;
    const text = editor.getText().toLowerCase();
    const found = [q, ...q.split(/\s+/)].find((part) => text.includes(part.toLowerCase()));
    if (found) editor.find(found);
  }

  /** Try a note that failed to load again. */
  function retryOpen() {
    const note = opening;
    if (!note) return;
    cancelOpening();
    void openNote(note);
  }

  function show(note: Note, text: string, fade = false) {
    cancelOpening();
    remember(note, text);
    fadeIn = fade;
    session?.dispose();
    loadText(text, !note.canEdit);
    void syncNoteProperties(note, text);
    attachSession(note, text);
    view = 'editor';
  }

  /** Put a text in the editor (and the board view), with an empty undo history. */
  function loadText(text: string, readOnly: boolean) {
    if (!editor && editorEl) {
      editor = createEditor({
        parent: editorEl,
        doc: text,
        readOnly,
        onChange: () => session?.edited(),
        onDocChange: () => {
          syncBoard();
          syncHistory();
        },
        onSave: () => void session?.save(),
        onBlur: () => void session?.save(),
        tags: tagSuggestions,
        onImages: (files, spot) => void addNoteImages(files, spot),
        find: true,
        onOutline: () => header?.openOutline(),
      });
    } else {
      editor?.load(text, readOnly);
    }
    layoutAsText = false;
    layoutKind = documentMarker(text);
    layoutText = text;
    clearTimeout(wordsTimer);
    words = countWords(text);
    headingCount = editor?.outline().headings.length ?? 0;
    editorReady = editor !== null;
    textVersion++;
    syncHistory();
  }

  /** Whether the open note (or board, story) has an edit to undo or redo, for the phone Undo pill. */
  let undoState = $state({ undo: false, redo: false });
  function syncHistory() {
    const next = editor?.canUndo() ?? { undo: false, redo: false };
    if (next.undo !== undoState.undo || next.redo !== undoState.redo) undoState = next;
  }

  /** Save the editor's text to this note from now on. `text` is what Drive has. */
  function attachSession(note: Note, text: string) {
    const port = {
      getText: () => editor?.getText() ?? text,
      setText: (t: string, undoable?: boolean) => editor?.setText(t, undoable),
    };
    session = new NoteSession(drive, note, text, port, onSessionState);
    sessionState = session.state;
  }

  /** The open note's number of words and headings, for the header. Counted once typing pauses. */
  let words = $state(0);
  let headingCount = $state(0);
  let wordsTimer: ReturnType<typeof setTimeout> | undefined;
  const WORDS_DELAY_MS = 300;
  function countSoon() {
    clearTimeout(wordsTimer);
    wordsTimer = setTimeout(() => {
      words = editor ? countWords(editor.getText()) : 0;
      headingCount = editor?.outline().headings.length ?? 0;
      textVersion++;
    }, WORDS_DELAY_MS);
  }
  /** Goes up when the text may have changed (the overview strip reads it again). */
  let textVersion = $state(0);

  /** The overview strip's view of the editor (only shown once `editorReady`). */
  const overview = {
    read: (): Overview => editor?.overview() ?? { marks: [], current: -1 },
    scroller: () => editor!.scroller(),
    jump: (mark: OverviewMark) => editor?.jumpTo(mark.heading, finePointer.matches),
  };

  /** After any change to the text: is it (still) a board, and what does the board show. */
  function syncBoard() {
    if (!editor) return;
    countSoon();
    layoutKind = documentMarker(editor.firstLine());
    if (layoutFile && !layoutAsText) layoutText = editor.getText();
  }

  function toggleBoard() {
    // An Undo from the board or story view can't tell what changed in the text meanwhile.
    if (toast?.action) toast = null;
    layoutAsText = !layoutAsText;
    syncBoard();
  }

  /**
   * On open: correct the board mark and preview on the file (the list's icon
   * and preview line), e.g. after another tool changed the note. Saves keep
   * them in step after that.
   */
  async function syncNoteProperties(note: Note, text: string) {
    const changes = propertyChanges(note, text);
    if (!note.canEdit || Object.keys(changes).length === 0) return;
    try {
      replaceNote(await setNoteProperties(drive, note, changes));
    } catch {
      // Only the list depends on them; the next open or save tries again.
    }
  }

  function onSessionState(state: SessionState) {
    sessionState = state;
    if (state.status === 'saved' && session?.state.note.id === state.note.id) {
      remember(state.note, session.baseText);
    }
    if (state.status === 'saved' && !redirecting) clearStash();
    // Keep the list in step with saves (modified time, name). Only when the
    // note's metadata changed: a status change alone leaves the list alone.
    if (state.note !== listedNote) {
      listedNote = state.note;
      notes = notes.map((n) => (n.id === state.note.id ? state.note : n));
    }
  }
  /** The open note's metadata as last put in the list (the session makes a new object per change). */
  let listedNote: Note | null = null;

  /**
   * A new note, board or story: its screen opens at once, with the title
   * selected, and the file is created in the background (SPEC "New note").
   */
  async function newNote(kind: NoteKind = 'note') {
    if (!folders) return;
    openError = null;
    if (!(await settleCreating())) return;
    if (session && !(await session.flush())) {
      openError =
        "This note has changes that couldn't be saved yet. Resolve that before switching.";
      return;
    }
    cancelOpening();
    const now = new Date().toISOString();
    const draft: Note = {
      id: '',
      name: 'Untitled.md',
      title: 'Untitled',
      folderId: selectedCategory ?? folders.defaultId,
      createdTime: now,
      modifiedTime: now,
      version: '0',
      canEdit: true,
      appProperties: kind === 'note' ? {} : { type: kind },
    };
    session?.dispose();
    session = null;
    sessionState = null;
    creating = draft;
    fadeIn = false;
    loadText(kind === 'board' ? NEW_BOARD_TEXT : kind === 'story' ? NEW_STORY_TEXT : '', false);
    view = 'editor';
    await tick();
    header?.focusTitle();
    creatingTask = createInBackground(draft);
  }

  /** Create the new note's file. Text typed and a title given meanwhile go along. */
  async function createInBackground(draft: Note): Promise<boolean> {
    const text = editor?.getText() ?? '';
    try {
      const note = await createNote(drive, draft.folderId, 'Untitled', text, typeProperties(text));
      notes = [...notes, note];
      createdHere.add(note.id);
      const title = creating?.title ?? 'Untitled';
      creating = null;
      openError = null;
      remember(note, text);
      attachSession(note, text);
      // Typed while the file was being created: save it like any edit.
      if (editor && editor.getText() !== text) session?.edited();
      if (title !== 'Untitled') await renameOpenNote(title);
      return true;
    } catch (err) {
      openError = `Couldn't create the note: ${errorText(err)} Your text is still here.`;
      return false;
    }
  }

  /** Try creating the new note's file again. */
  function retryCreate() {
    if (!creating) return;
    openError = null;
    creatingTask = createInBackground(creating);
  }

  /**
   * Before leaving a new note: wait until its file exists. False (and a
   * message) if it couldn't be created, so its text isn't left behind.
   */
  async function settleCreating(): Promise<boolean> {
    if (!creatingTask) return true;
    if (await creatingTask) {
      creatingTask = null;
      return true;
    }
    openError = "This new note couldn't be created in Drive yet. Retry, or copy its text first.";
    view = 'editor';
    return false;
  }

  async function resolve(choice: ConflictChoice) {
    const copy = await session?.resolveConflict(choice);
    if (copy) notes = [...notes, copy];
  }

  function onWindowFocus() {
    void session?.checkRemote();
    // Pick up categories and notes changed in Drive, at most every 30 seconds.
    if (Date.now() - lastListLoad > 30_000) void refreshList().catch(() => {});
  }

  /** Put a changed note (rename, move) into the list and the open session. */
  function replaceNote(note: Note) {
    notes = notes.map((n) => (n.id === note.id ? note : n));
    if (session?.state.note.id === note.id) session.updateNote(note);
  }

  async function renameOpenNote(title: string) {
    if (creating) {
      // The file doesn't exist yet: it gets this title once it does.
      creating = { ...creating, title, name: `${title}.md` };
      return;
    }
    if (!session) return;
    openError = null;
    try {
      replaceNote(await renameNote(drive, session.state.note, title));
    } catch (err) {
      openError = `Couldn't rename the note: ${errorText(err)}`;
    }
  }

  async function moveOpenNote(folderId: string) {
    if (!session || folderId === session.state.note.folderId) return;
    openError = null;
    try {
      replaceNote(await moveNote(drive, session.state.note, folderId));
    } catch (err) {
      openError = `Couldn't move the note: ${errorText(err)}`;
    }
  }

  /**
   * Move a note to another category (dragged onto its chip in the list). The
   * list shows it there at once; Undo moves it back.
   */
  async function moveToCategory(note: Note, folderId: string, undo = true) {
    const current = notes.find((n) => n.id === note.id) ?? note;
    if (current.folderId === folderId) return;
    const name = categories.find((c) => c.id === folderId)?.name ?? '';
    replaceNote({ ...current, folderId });
    try {
      const moved = await moveNote(drive, current, folderId);
      replaceNote(moved);
      toast = undo
        ? {
            message: `Moved "${moved.title}" to ${name}`,
            action: {
              label: 'Undo',
              run: () => void moveToCategory(moved, current.folderId, false),
            },
          }
        : null;
    } catch (err) {
      replaceNote(current);
      toast = { message: `Couldn't move "${current.title}": ${errorText(err)}` };
    }
  }

  /**
   * Duplicate the open note or board: a new file next to it, "<title> copy",
   * with the text as it is in the editor and the same saved tags (not the
   * pin). Its images are copied too, so each note has its own. Opens the copy.
   */
  let duplicating = false;
  async function duplicateOpenNote() {
    if (!session || !editor || !folders || duplicating) return;
    const { note } = session.state;
    let text = editor.getText();
    // A note shared with me sits in no category of mine: its copy goes to General.
    const folderId = categories.some((c) => c.id === note.folderId)
      ? note.folderId
      : folders.defaultId;
    duplicating = true;
    toast = { message: `Duplicating "${note.title}"…` };
    try {
      const tags = Object.entries(note.appProperties).filter(([key]) =>
        key.startsWith(TAG_PROPERTY),
      );
      let copy = await createNote(drive, folderId, `${note.title} copy`, text, {
        ...Object.fromEntries(tags),
        ...typeProperties(text),
      });
      const copies = await copyNoteImages(drive, folders.rootId, driveImageIds(text), copy.id);
      if (copies.size > 0) {
        for (const [from, to] of copies) {
          text = text.replaceAll(`/file/d/${from}/view`, `/file/d/${to}/view`);
          aliasImage(to, from);
        }
        copy = { ...(await saveNote(drive, copy.id, text)), folderId };
      }
      notes = [...notes, copy];
      createdHere.add(copy.id);
      remember(copy, text);
      toast = { message: `Duplicated as "${copy.title}"` };
      await openNote(copy);
    } catch (err) {
      toast = { message: `Couldn't duplicate "${note.title}": ${errorText(err)}` };
    } finally {
      duplicating = false;
    }
  }

  /** Download the open note's text, exactly as it is in the editor, as `<title>.md`. */
  function exportNote() {
    if (!sessionState || !editor) return;
    downloadFile(`${sessionState.note.title}.md`, editor.getText(), 'text/markdown');
  }

  let exportingWord = $state(false);

  /** Download the open note's text, unsaved edits included, as `<title>.docx` (SPEC "Export as Word"). */
  async function exportNoteAsWord() {
    if (!sessionState || !editor || exportingWord) return;
    exportingWord = true;
    const preparing = 'Preparing Word file…';
    toast = { message: preparing };
    try {
      const text = editor.getText();
      const { title } = sessionState.note;
      // Loaded on first use, with the libraries it needs.
      const { exportWord } = await import('./wordFiles');
      await exportWord(text, title);
      if (toast?.message === preparing) toast = null;
    } catch (err) {
      toast = { message: `Couldn't export as Word: ${errorText(err)}` };
    } finally {
      exportingWord = false;
    }
  }

  async function togglePin(note: Note) {
    const current = notes.find((n) => n.id === note.id) ?? note;
    const pin = !isPinned(current);
    // Show it right away; Drive catches up.
    replaceNote({
      ...current,
      appProperties: { ...current.appProperties, pinned: pin ? 'true' : '' },
    });
    try {
      replaceNote(await setPinned(drive, current, pin));
    } catch (err) {
      replaceNote(current);
      toast = { message: `Couldn't ${pin ? 'pin' : 'unpin'} the note: ${errorText(err)}` };
    }
  }

  /**
   * Stop showing a note that is going to the trash: drop it from memory, stop
   * opening it, or save and close it. Returns its text (to find its images),
   * from memory or the editor, else null (read later).
   */
  async function closeDeleted(note: Note): Promise<string | null> {
    let text = recent.get(note.id)?.text ?? null;
    recent.delete(note.id);
    if (opening?.id === note.id) {
      cancelOpening();
      openError = null;
      if (!session) view = 'list';
    }
    const isOpen = session?.state.note.id === note.id;
    if (isOpen && session) {
      // Save first, so Undo brings back the latest text. Don't wait forever
      // (an expired session would hold the save until the next sign-in).
      await Promise.race([session.flush(), new Promise((r) => setTimeout(r, 5000))]);
      text = editor?.getText() ?? text;
      session.dispose();
      session = null;
      sessionState = null;
      clearStash();
      view = 'list';
    }
    return text;
  }

  /** Move a note to the Drive trash, with Undo. */
  async function deleteNote(note: Note) {
    const text = await closeDeleted(note);
    notes = notes.filter((n) => n.id !== note.id);
    try {
      await trashNote(drive, note.id);
      // Its images follow in the background; Undo waits for them.
      const trashed = images.trash(note, text);
      toast = {
        message: `"${note.title}" moved to trash`,
        action: { label: 'Undo', run: () => void restoreNote(note, trashed) },
      };
    } catch (err) {
      notes = [...notes, note];
      toast = { message: `Couldn't delete "${note.title}": ${errorText(err)}` };
    }
  }

  async function restoreNote(note: Note, trashed: Promise<string[]> = Promise.resolve([])) {
    try {
      const back = await untrashNote(drive, note);
      await Promise.allSettled((await trashed).map((id) => setTrashed(drive, id, false)));
      notes = [...notes.filter((n) => n.id !== back.id), back];
    } catch (err) {
      toast = { message: `Couldn't restore "${note.title}". It is in the Google Drive trash.` };
      console.warn('Restore from trash failed:', err);
    }
  }

  function selectSort(order: SortOrder) {
    sort = order;
    saveSort(order);
  }

  function selectTypeFilter(kind: TypeFilter) {
    typeFilter = kind;
    saveTypeFilter(kind);
  }

  function onVisibilityChange() {
    if (document.visibilityState !== 'hidden') return;
    writeListCache(); // Not waiting for the timer: the tab may not come back.
    if (session?.isDirty()) stashOpenNote(); // In case iOS discards the tab.
    void session?.save();
  }

  function onBeforeUnload(event: BeforeUnloadEvent) {
    if (redirecting) return; // Unsaved text is stashed and restored after sign-in.
    if (session?.hasUnsavedWork()) {
      void session.save();
      event.preventDefault();
    } else if (creating) {
      event.preventDefault(); // A new note still being created in Drive.
    }
  }
</script>

<input
  bind:this={notePicker}
  class="picker"
  type="file"
  accept="image/png,image/jpeg,image/gif,image/webp"
  multiple
  tabindex="-1"
  onchange={(e) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (editor && files.length) void addNoteImages(files, editor.markSpot());
  }}
/>
<input
  bind:this={filesPicker}
  class="picker"
  type="file"
  accept={IMPORT_ACCEPT}
  multiple
  tabindex="-1"
  onchange={(e) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (files.length) fileImport.picked(files);
  }}
/>
<input
  bind:this={folderPicker}
  class="picker"
  type="file"
  webkitdirectory
  tabindex="-1"
  onchange={(e) => {
    const files = [...(e.currentTarget.files ?? [])];
    e.currentTarget.value = '';
    if (files.length) fileImport.picked(files);
  }}
/>

<!--
  Files dropped anywhere are imported, before the editor sees them (capture),
  as if picked with "From files…" (SPEC "Import from the device"): markdown and
  text files and folders as notes, Word files through the Word dialog.
-->
<svelte:window ondragovercapture={fileImport.dragOver} ondropcapture={fileImport.drop} />

{#if fileImport.dragging}
  <div class="drop-import" aria-hidden="true">
    <p>
      {fileImport.dragging === 'word'
        ? 'Drop to import the Word file'
        : fileImport.dragging === 'notes'
          ? 'Drop to import as notes'
          : 'Drop to import'}
    </p>
  </div>
{/if}

<div class="workspace" data-view={view} class:animate class:collapsed={sidebarCollapsed}>
  <aside>
    <ListBrand {account} {onExpireToken} onDeleted={() => void deleted.show()} {onSignOut} />
    <NoteList
      {notes}
      {categories}
      defaultId={folders?.defaultId ?? null}
      {selectedCategory}
      selectedNoteId={opening?.id ?? sessionState?.note.id ?? null}
      {sort}
      {typeFilter}
      query={noteSearch.query}
      textMatches={noteSearch.textMatches}
      searching={noteSearch.searching}
      searchFailed={noteSearch.failed}
      {loading}
      error={listError}
      onOpen={(note) => openNote(note, false, true)}
      onNew={(kind) => newNote(kind)}
      onImportFiles={() => filesPicker?.click()}
      onImportFolder={canPickFolders() ? () => folderPicker?.click() : undefined}
      onSelectCategory={(id) => (selectedCategory = id)}
      onSort={selectSort}
      onTypeFilter={selectTypeFilter}
      onQuery={noteSearch.search}
      onNewCategory={() => (creatingCategory = true)}
      onRenameCategory={categoryActions.rename}
      onDeleteCategory={categoryActions.remove}
      onTogglePin={togglePin}
      onDeleteNote={deleteNote}
      onMoveNote={(note, folderId) => void moveToCategory(note, folderId)}
    />
  </aside>

  <section class="main">
    {#if headerState}
      <NoteHeader
        bind:this={header}
        sessionState={headerState}
        opening={opening ? (openError ? 'failed' : 'loading') : creating ? 'creating' : null}
        {categories}
        onBack={() => (view = 'list')}
        sidebarOpen={!sidebarCollapsed}
        onToggleSidebar={toggleSidebar}
        onRetry={() => void session?.retry()}
        onRename={renameOpenNote}
        onMove={moveOpenNote}
        onDone={() => editor?.focus()}
        onExport={exportNote}
        onExportWord={() => void exportNoteAsWord()}
        {exportingWord}
        onTogglePin={() => sessionState && void togglePin(sessionState.note)}
        onDelete={() => sessionState && void deleteNote(sessionState.note)}
        onDuplicate={opening || creating ? undefined : () => void duplicateOpenNote()}
        words={layoutFile ? null : words}
        onFind={opening || creating || layoutMode ? undefined : () => editor?.find()}
        headings={layoutMode ? layoutHeadings : headingCount}
        readOutline={opening || creating
          ? undefined
          : () =>
              (layoutMode ? layoutView?.outline() : editor?.outline()) ?? {
                headings: [],
                current: -1,
              }}
        onJump={(heading) =>
          layoutMode ? layoutView?.jumpTo(heading) : editor?.jumpTo(heading, finePointer.matches)}
        onTags={openTags}
        boardView={layoutKind ? (layoutMode ? layoutKind : 'text') : null}
        layoutKind={layoutKind ?? 'board'}
        onToggleBoard={opening ? undefined : toggleBoard}
        titlesOnly={layoutView?.isTitlesOnly() ?? false}
        onTitlesOnly={layoutMode && !opening ? () => layoutView?.toggleTitlesOnly() : undefined}
      />
      {#if opening}
        <!-- Shown already, so nothing jumps when the text arrives. -->
        {#if !headerState.readOnly}
          <Toolbar
            run={() => {}}
            disabled
            headingLevels={noteKind(opening) === 'note' ? [1, 2, 3] : [3, 4, 5, 6]}
          />
        {/if}
      {:else if !headerState.readOnly}
        {#if layoutMode}
          <Toolbar
            run={runOnBoard}
            headingLevels={[3, 4, 5, 6]}
            onDueDate={layoutKind === 'board' ? () => board?.pickDueDate() : undefined}
          />
        {:else}
          <Toolbar run={(command) => editor?.run(command)} onImage={() => notePicker?.click()} />
        {/if}
      {/if}
    {/if}
    {#if openError}
      <p class="open-error" role="alert">
        {openError}
        {#if opening}<button class="retry" onclick={retryOpen}>Retry</button>{/if}
        {#if creating}<button class="retry" onclick={retryCreate}>Retry</button>{/if}
      </p>
    {/if}
    {#if opening && !openError}
      <OpeningPlaceholder board={isBoardNote(opening)} />
    {:else if !headerState}
      <p class="empty">Select a note, or create a new one.</p>
    {/if}
    {#if headerState && !opening && layoutMode && layoutKind === 'story'}
      <Story
        bind:this={story}
        text={layoutText}
        readOnly={headerState.readOnly}
        onEdit={(text) => editor?.edit(text)}
        onSave={() => void session?.save()}
        onToast={(message, undo) => {
          toast = { message, ...(undo ? { action: { label: 'Undo', run: undo } } : {}) };
        }}
        tagColors={tags.colors}
        onNewTag={(use) => {
          useNewTag = use;
          tags.adding = true;
        }}
        onSaveTag={(tag) => tags.color(tag)}
        onEditTags={openTags}
      />
    {:else if headerState && !opening && layoutMode}
      <Board
        bind:this={board}
        text={layoutText}
        readOnly={headerState.readOnly}
        noteId={headerState.note.id}
        onEdit={(text) => editor?.edit(text)}
        onSave={() => void session?.save()}
        onToast={(message, undo) => {
          toast = { message, ...(undo ? { action: { label: 'Undo', run: undo } } : {}) };
        }}
        imagesFolder={images.folder}
        tagColors={tags.colors}
        onNewTag={(use) => {
          useNewTag = use;
          tags.adding = true;
        }}
        onSaveTag={(tag) => tags.color(tag)}
        onEditTags={openTags}
      />
    {/if}
    {#if headerState && !opening && !headerState.readOnly && (undoState.undo || undoState.redo)}
      <UndoPill
        canUndo={undoState.undo}
        canRedo={undoState.redo}
        onUndo={() => editor?.undo()}
        onRedo={() => editor?.redo()}
      />
    {/if}
    <div class="editor-box" class:hidden={!headerState || opening || layoutMode}>
      <div class="editor" class:fade={fadeIn} bind:this={editorEl}></div>
      {#if editorReady && headerState && !opening && !layoutMode}
        <!-- The note's shape beside the scroll bar (SPEC "Overview strip"); it only reads. -->
        <OverviewStrip
          read={overview.read}
          scroller={overview.scroller()}
          version={textVersion}
          onJump={overview.jump}
        />
      {/if}
    </div>
  </section>
</div>

{#snippet toastView()}
  {#if toast}
    <Toast
      message={toast.message}
      actionLabel={toast.action?.label}
      onAction={toast.action?.run}
      onClose={() => (toast = null)}
    />
  {/if}
{/snippet}
<!-- An open dialog makes the rest of the page untouchable, so the toast goes inside it. -->
{#if !tags.open}{@render toastView()}{/if}

<TagsDialog
  open={tags.open}
  colors={tags.colors}
  kind={layoutKind ?? 'note'}
  bind:expanded={tags.expanded}
  unsaved={tags.open
    ? tagSuggestions()
        .filter((t) => !t.saved)
        .map((t) => t.tag.toLowerCase())
    : []}
  onPick={tags.color}
  onAdd={() => (tags.adding = true)}
  onRemove={tags.remove}
  onClose={() => (tags.open = false)}
>
  {#if tags.open}{@render toastView()}{/if}
</TagsDialog>

<NameDialog
  open={tags.adding}
  title="New tag"
  label="Tag"
  confirmLabel="Add"
  suggestions={tags.adding
    ? tagSuggestions()
        .filter((t) => !t.saved)
        .map((t) => t.tag)
    : []}
  suggestionPrefix="#"
  onSubmit={async (raw) => {
    const error = await tags.add(raw);
    // A card's or tile's "New tag…": it takes the tag once it is saved.
    if (!error) useNewTag?.(raw.trim().replace(/^#/, '').toLowerCase());
    return error;
  }}
  onClose={() => {
    tags.adding = false;
    useNewTag = null;
  }}
>
  <div class="new-tag-color">
    <span>Color</span>
    <TagSwatches current={tags.newColor} label="Color" onPick={(c) => (tags.newColor = c)} />
  </div>
</NameDialog>

<DeletedDialog
  open={deleted.open}
  loading={deleted.loading}
  error={deleted.error}
  items={deleted.notes.map((d) => ({
    id: d.note.id,
    title: d.note.title,
    category: categories.find((c) => c.id === d.note.folderId)?.name ?? '',
    when: deleted.when(d.trashedTime),
    kind: NOTE_KINDS[noteKind(d.note)].label,
  }))}
  onRestore={(id) => void deleted.restore(id)}
  onClose={deleted.close}
>
  {#if deleted.toast}
    <Toast message={deleted.toast} onClose={deleted.closeToast} />
  {/if}
</DeletedDialog>

<NameDialog
  open={wordImport.pending !== null}
  title="Import Word file"
  label="Title"
  initial={wordImport.pending?.title ?? ''}
  confirmLabel="Import"
  choices={IMPORT_KINDS}
  onSubmit={wordImport.submit}
  onClose={wordImport.cancel}
/>

<NameDialog
  open={creatingCategory}
  title="New category"
  label="Name"
  confirmLabel="Create"
  onSubmit={categoryActions.create}
  onClose={() => (creatingCategory = false)}
/>

{#if sessionState}
  <ConflictDialog open={sessionState.conflict} title={sessionState.note.title} onChoose={resolve} />
{/if}

<style>
  /* The swatches' dots line up with the input's edge. */
  .new-tag-color {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 12px -9px 0;
  }

  .new-tag-color > span {
    padding: 0 9px;
    color: var(--text-muted);
    font-size: 0.875rem;
  }

  /* Shown while a Word file is dragged over the page; the drop goes through it. */
  .drop-import {
    position: fixed;
    inset: 8px;
    /* Above the list's and board's drag ghosts. */
    z-index: 1100;
    display: grid;
    place-items: center;
    border: 2px dashed var(--accent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    pointer-events: none;
  }

  .drop-import p {
    margin: 0;
    color: var(--text);
    font-family: var(--font-ui);
    font-size: 1.125rem;
    font-weight: 600;
  }

  .workspace {
    /* Wide enough for two columns of notes on larger screens. */
    --sidebar-width: clamp(300px, 36vw, 520px);
    display: grid;
    grid-template-columns: var(--sidebar-width) minmax(0, 1fr);
    flex: 1;
    min-height: 0;
  }

  aside {
    display: flex;
    flex-direction: column;
    min-height: 0;
    border-right: 1px solid var(--border);
  }

  /* Wider screens: the note list can be hidden. It keeps its width and slides
     off to the left while its column closes, so nothing in it squeezes. */
  @media (min-width: 900px) {
    .workspace {
      overflow: hidden;
      transition: grid-template-columns 200ms ease;
    }

    .workspace.collapsed {
      grid-template-columns: 0px minmax(0, 1fr);
    }

    aside {
      width: var(--sidebar-width);
      transition: transform 200ms ease;
    }

    /* Hidden after the slide: not clickable and out of the Tab order. */
    .collapsed aside {
      transform: translateX(-100%);
      visibility: hidden;
      transition:
        transform 200ms ease,
        visibility 0s 200ms;
    }
  }

  aside > :global(.list) {
    flex: 1;
  }

  .main {
    position: relative;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .editor-box {
    position: relative;
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
  }

  .editor {
    flex: 1;
    min-height: 0;
  }

  .hidden,
  .picker {
    display: none;
  }

  .fade {
    animation: fade-in 180ms ease-out;
  }

  @keyframes fade-in {
    from {
      opacity: 0;
    }
  }

  /* The same as the Retry button after "Couldn't save" in the note header. */
  .open-error {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
  }

  .open-error .retry {
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid var(--border);
    border-radius: 8px;
    background: var(--bg-muted);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }

  .empty {
    margin: auto;
    padding: 16px;
    color: var(--text-muted);
  }

  .open-error {
    margin: 0;
    padding: 8px 16px;
    background: var(--warning-bg);
    color: var(--danger);
    font-size: 0.875rem;
  }

  /* One pane at a time on narrow screens. */
  @media (max-width: 899px) {
    .workspace {
      /* minmax(0, …): long names must not make the pane wider than the screen. */
      grid-template-columns: minmax(0, 1fr);
    }

    aside {
      border-right: 0;
    }

    .workspace[data-view='list'] .main,
    .workspace[data-view='editor'] aside {
      display: none;
    }

    .workspace.animate[data-view='editor'] .main {
      animation: from-right 220ms ease-out;
    }

    .workspace.animate[data-view='list'] aside {
      animation: from-left 220ms ease-out;
    }

    /*
     * The format bar sits last in the pane, right above the keyboard (the app
     * ends there, see keyboardFit), and shows only while text is being edited:
     * the cursor in a note, card or tile body, the bar itself (its heading
     * menu) or the board's date picker. Not for titles, the find bar or
     * dialogs. Same DOM as on desktop, so nothing remounts and focus stays.
     * app.css sets --format-bar for toasts under the same conditions.
     */
    .main > :global(.toolbar) {
      display: none;
      order: 1;
      border-top: 1px solid var(--border);
      border-bottom: 0;
    }

    .main:has(:global(.cm-content:focus-within)) > :global(.toolbar),
    .main:has(:global(input[type='date']:focus)) > :global(.toolbar),
    .main > :global(.toolbar:focus-within) {
      display: block;
    }

    /* The floating Undo and Redo stay away while a title or other field outside the editor has focus. */
    .main:has(:global(:is(input, textarea, [contenteditable='true']:not(.cm-content)):focus))
      > :global(.undo-pill) {
      display: none;
    }

    /* A hardware keyboard: no on-screen keyboard under the bar, so keep the home indicator clear. */
    :global(.shell:not([data-keyboard])) .main > :global(.toolbar) {
      padding-bottom: env(safe-area-inset-bottom);
    }

    @keyframes from-right {
      from {
        opacity: 0.6;
        transform: translateX(24%);
      }
    }

    @keyframes from-left {
      from {
        opacity: 0.6;
        transform: translateX(-24%);
      }
    }
  }
</style>
