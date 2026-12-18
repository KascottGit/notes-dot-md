import { describe, expect, it } from 'vitest';
import { fakeDrive } from './fakeDrive';
import {
  APP_PROPERTIES,
  attachmentsFolder,
  copyNoteImages,
  createNoteWithImages,
  noteImages,
  createFolder,
  createNote,
  ensureFolders,
  findRootFolder,
  FOLDER_MIME,
  folderContents,
  getNote,
  isBoardNote,
  isStoryNote,
  propertyChanges,
  documentPreview,
  typeProperties,
  isPinned,
  listCategories,
  listCategoriesAndNotes,
  listNotes,
  listNotesIn,
  listTrashedNotes,
  moveNote,
  notePreview,
  readFileBlob,
  readNote,
  renameNote,
  renameFolder,
  saveNote,
  searchNoteText,
  setNoteProperties,
  setPinned,
  setTrashed,
  trashFolder,
  trashNote,
  untrashNote,
  uploadImage,
} from './notes';

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
}

/** A Drive with Notes/ and Notes/General/ already set up. */
async function withFolders() {
  const fake = fakeDrive();
  const folders = await ensureFolders(fake.drive);
  return { ...fake, ...folders };
}

describe('ensureFolders', () => {
  it('creates Notes/ and Notes/General/ on first run, tagged as the app’s', async () => {
    const { drive, files } = fakeDrive();
    const storage = memoryStorage();

    const { rootId, defaultId } = await ensureFolders(drive, storage);

    const root = files.get(rootId)!;
    const general = files.get(defaultId)!;
    expect(root).toMatchObject({ name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] });
    expect(general).toMatchObject({ name: 'General', mimeType: FOLDER_MIME, parents: [rootId] });
    expect(root.appProperties).toEqual(APP_PROPERTIES);
    expect(general.appProperties).toEqual(APP_PROPERTIES);
    expect(storage.data.get('mdnotes.rootId')).toBe(rootId);
  });

  it('reuses existing folders instead of creating new ones', async () => {
    const { drive, files } = fakeDrive([
      { id: 'notes', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] },
      { id: 'general', name: 'General', mimeType: FOLDER_MIME, parents: ['notes'] },
    ]);

    await expect(ensureFolders(drive)).resolves.toEqual({ rootId: 'notes', defaultId: 'general' });
    expect(files.size).toBe(2);
  });

  it('renames an Inbox from before to General, keeping the folder and its notes', async () => {
    const { drive, files } = fakeDrive([
      { id: 'notes', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] },
      { id: 'inbox', name: 'Inbox', mimeType: FOLDER_MIME, parents: ['notes'] },
    ]);

    await expect(ensureFolders(drive)).resolves.toEqual({ rootId: 'notes', defaultId: 'inbox' });
    expect(files.get('inbox')!.name).toBe('General');
    expect(files.size).toBe(2);
  });

  it('keeps Inbox as a normal category when General already exists', async () => {
    const { drive, files } = fakeDrive([
      { id: 'notes', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] },
      { id: 'general', name: 'General', mimeType: FOLDER_MIME, parents: ['notes'] },
      { id: 'inbox', name: 'Inbox', mimeType: FOLDER_MIME, parents: ['notes'] },
    ]);

    expect((await ensureFolders(drive)).defaultId).toBe('general');
    expect(files.get('inbox')!.name).toBe('Inbox');
  });

  it('picks the oldest root if there are two', async () => {
    const { drive } = fakeDrive([
      {
        id: 'newer',
        name: 'Notes',
        mimeType: FOLDER_MIME,
        createdTime: '2026-02-01T00:00:00Z',
      },
      { id: 'older', name: 'Notes', mimeType: FOLDER_MIME, createdTime: '2025-01-01T00:00:00Z' },
    ]);
    expect((await ensureFolders(drive)).rootId).toBe('older');
  });

  it('ignores a trashed Notes folder', async () => {
    const { drive } = fakeDrive([
      { id: 'old', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'], trashed: true },
    ]);
    expect((await ensureFolders(drive)).rootId).not.toBe('old');
  });

  it('uses the cached root id without searching', async () => {
    const { drive, calls } = fakeDrive([
      { id: 'cached', name: 'Notes', mimeType: FOLDER_MIME },
      { id: 'general', name: 'General', mimeType: FOLDER_MIME, parents: ['cached'] },
    ]);
    const storage = memoryStorage({ 'mdnotes.rootId': 'cached' });

    expect(await ensureFolders(drive, storage)).toEqual({ rootId: 'cached', defaultId: 'general' });
    const rootSearches = calls.filter((c) => c.url.searchParams.get('q')?.includes("'root'"));
    expect(rootSearches).toHaveLength(0);
  });

  it('searches again when the cached root was trashed or deleted', async () => {
    const { drive } = fakeDrive([
      { id: 'gone', name: 'Notes', mimeType: FOLDER_MIME, trashed: true },
      { id: 'real', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] },
    ]);
    const storage = memoryStorage({ 'mdnotes.rootId': 'gone' });
    expect((await ensureFolders(drive, storage)).rootId).toBe('real');
    expect(storage.data.get('mdnotes.rootId')).toBe('real');

    storage.setItem('mdnotes.rootId', 'missing');
    expect((await ensureFolders(drive, storage)).rootId).toBe('real');
  });
});

describe('findRootFolder', () => {
  it('finds Notes/ and creates nothing', async () => {
    const { drive, files } = fakeDrive([
      { id: 'newer', name: 'Notes', mimeType: FOLDER_MIME, createdTime: '2026-02-01T00:00:00Z' },
      { id: 'older', name: 'Notes', mimeType: FOLDER_MIME, createdTime: '2025-01-01T00:00:00Z' },
      { id: 'inbox', name: 'Inbox', mimeType: FOLDER_MIME, parents: ['older'] },
    ]);
    expect(await findRootFolder(drive)).toBe('older');
    expect(files.size).toBe(3);
    expect(files.get('inbox')!.name).toBe('Inbox');
  });

  it('is null when there is no Notes/ yet', async () => {
    const { drive, files } = fakeDrive([
      { id: 'old', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'], trashed: true },
    ]);
    expect(await findRootFolder(drive)).toBeNull();
    expect(files.size).toBe(1);
  });
});

describe('notes', () => {
  it('round-trips content exactly', async () => {
    const { drive, defaultId } = await withFolders();
    const content =
      '# Plan ☕\n\n- [ ] task\n- [x] done\n\n```ts\nconst a = "b";\n```\n\r\nend  \n';

    const note = await createNote(drive, defaultId, 'Plan', content);

    expect(await readNote(drive, note.id)).toBe(content);
  });

  it('creates <title>.md with markdown type and the app tag', async () => {
    const { drive, files, defaultId } = await withFolders();

    const note = await createNote(drive, defaultId, 'Drive: layer?');

    expect(note).toMatchObject({
      name: 'Drive layer.md',
      title: 'Drive layer',
      folderId: defaultId,
    });
    expect(files.get(note.id)).toMatchObject({
      mimeType: 'text/markdown',
      parents: [defaultId],
      appProperties: APP_PROPERTIES,
      content: '',
    });
  });

  it('adds (2) when a note with the same name exists', async () => {
    const { drive, defaultId } = await withFolders();
    await createNote(drive, defaultId, 'Untitled');
    const second = await createNote(drive, defaultId, 'Untitled');
    expect(second.name).toBe('Untitled (2).md');
  });

  it('saves new content and bumps the version', async () => {
    const { drive, defaultId } = await withFolders();
    const note = await createNote(drive, defaultId, 'A', 'one');

    const saved = await saveNote(drive, note.id, 'two');

    expect(await readNote(drive, note.id)).toBe('two');
    expect(Number(saved.version)).toBeGreaterThan(Number(note.version));
  });

  it('saves app properties in the same request as the content', async () => {
    const { drive, defaultId, files, calls } = await withFolders();
    const note = await createNote(drive, defaultId, 'A', 'one', { pinned: 'true' });
    const before = calls.length;

    const saved = await saveNote(drive, note.id, 'two', { preview: 'two', pinned: null });

    expect(calls.length - before).toBe(1);
    expect(await readNote(drive, note.id)).toBe('two');
    expect(notePreview(saved)).toBe('two');
    expect(files.get(note.id)!.appProperties).toEqual({ ...APP_PROPERTIES, preview: 'two' });
  });

  it('finds notes by their text, in the given folders only', async () => {
    const { drive, defaultId, rootId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    const a = await createNote(drive, defaultId, 'A', 'Buy milk and bread');
    await createNote(drive, defaultId, 'B', 'Only bread');
    const c = await createNote(drive, school.id, 'C', "Milk, the teacher's favourite");

    expect((await searchNoteText(drive, [defaultId, school.id], 'milk')).sort()).toEqual(
      [a.id, c.id].sort(),
    );
    expect(await searchNoteText(drive, [defaultId], 'milk bread')).toEqual([a.id]);
    expect(await searchNoteText(drive, [school.id], "teacher's")).toEqual([c.id]);
    expect(await searchNoteText(drive, [defaultId], '  ')).toEqual([]);
  });

  it('lists only markdown notes in a folder', async () => {
    const { drive, add, defaultId } = await withFolders();
    await createNote(drive, defaultId, 'Mine');
    add({ name: 'Uploaded.md', mimeType: 'application/octet-stream', parents: [defaultId] });
    add({ name: 'Old.markdown', mimeType: 'text/plain', parents: [defaultId] });
    add({ name: 'photo.jpg', mimeType: 'image/jpeg', parents: [defaultId] });
    add({ name: 'Doc', mimeType: 'application/vnd.google-apps.document', parents: [defaultId] });
    add({ name: 'Sub', mimeType: FOLDER_MIME, parents: [defaultId] });
    add({ name: 'Trashed.md', parents: [defaultId], trashed: true });
    add({ name: 'Elsewhere.md', parents: ['root'] });

    const titles = (await listNotes(drive, defaultId)).map((n) => n.title).sort();

    expect(titles).toEqual(['Mine', 'Old', 'Uploaded']);
  });

  it('follows pagination when listing', async () => {
    const { drive, add, defaultId } = await withFolders();
    for (let i = 0; i < 1001; i++) add({ name: `n${i}.md`, parents: [defaultId] });
    expect(await listNotes(drive, defaultId)).toHaveLength(1001);
  });

  it('lists categories by name', async () => {
    const { drive, rootId } = await withFolders();
    await createFolder(drive, rootId, 'School');
    await createFolder(drive, rootId, 'Projects');
    const names = (await listCategories(drive, rootId)).map((c) => c.name);
    expect(names).toEqual(['General', 'Projects', 'School']);
  });

  it('renames, keeping names unique', async () => {
    const { drive, defaultId } = await withFolders();
    await createNote(drive, defaultId, 'Taken');
    const note = await createNote(drive, defaultId, 'Draft');

    const renamed = await renameNote(drive, note, 'Final');
    expect(renamed).toMatchObject({ id: note.id, name: 'Final.md', title: 'Final' });

    const clash = await renameNote(drive, renamed, 'Taken');
    expect(clash.name).toBe('Taken (2).md');
  });

  it('renaming to the same title is a no-op', async () => {
    const { drive, calls, defaultId } = await withFolders();
    const note = await createNote(drive, defaultId, 'Same');
    const before = calls.length;
    expect(await renameNote(drive, note, 'Same')).toBe(note);
    expect(calls.length).toBe(before);
  });

  it('moves a note to another category', async () => {
    const { drive, files, rootId, defaultId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    const note = await createNote(drive, defaultId, 'Essay');

    const moved = await moveNote(drive, note, school.id);

    expect(moved.folderId).toBe(school.id);
    expect(files.get(note.id)!.parents).toEqual([school.id]);
    expect(moved.name).toBe('Essay.md');
  });

  it('renames on move when the name is taken in the target', async () => {
    const { drive, rootId, defaultId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    await createNote(drive, school.id, 'Essay');
    const note = await createNote(drive, defaultId, 'Essay');

    expect((await moveNote(drive, note, school.id)).name).toBe('Essay (2).md');
  });

  it('keeps a .markdown name on move when it is free', async () => {
    const { drive, add, rootId, defaultId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    add({ id: 'old', name: 'Old.markdown', parents: [defaultId] });
    const note = await getNote(drive, 'old');

    expect((await moveNote(drive, { ...note, folderId: defaultId }, school.id)).name).toBe(
      'Old.markdown',
    );
  });

  it('trashes instead of deleting', async () => {
    const { drive, files, calls, defaultId } = await withFolders();
    const note = await createNote(drive, defaultId, 'Bye');

    await trashNote(drive, note.id);

    expect(files.get(note.id)!.trashed).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(await listNotes(drive, defaultId)).toEqual([]);
  });
});

describe('categories', () => {
  it('renames a category folder', async () => {
    const { drive, files, rootId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    expect(await renameFolder(drive, school.id, 'University')).toEqual({
      id: school.id,
      name: 'University',
    });
    expect(files.get(school.id)!.name).toBe('University');
  });

  it('trashes a category folder instead of deleting it', async () => {
    const { drive, files, calls, rootId } = await withFolders();
    const old = await createFolder(drive, rootId, 'Old');
    await trashFolder(drive, old.id);
    expect(files.get(old.id)!.trashed).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect((await listCategories(drive, rootId)).map((c) => c.name)).toEqual(['General']);
  });

  it('reports notes and other files in a folder', async () => {
    const { drive, add, rootId } = await withFolders();
    const school = await createFolder(drive, rootId, 'School');
    await createNote(drive, school.id, 'Essay');
    add({ name: 'photo.jpg', mimeType: 'image/jpeg', parents: [school.id] });
    add({ name: 'Gone.md', parents: [school.id], trashed: true });

    const { notes, otherFiles } = await folderContents(drive, school.id);

    expect(notes.map((n) => n.title)).toEqual(['Essay']);
    expect(otherFiles).toBe(1);
  });

  it('lists the notes of many categories, with the right category on each', async () => {
    const { drive, rootId, defaultId } = await withFolders();
    const ids = [defaultId];
    for (let i = 0; i < 30; i++) ids.push((await createFolder(drive, rootId, `C${i}`)).id);
    for (const id of ids) await createNote(drive, id, `Note in ${id}`);

    const notes = await listNotesIn(drive, ids);

    expect(notes).toHaveLength(31);
    for (const note of notes) expect(note.title).toBe(`Note in ${note.folderId}`);
  });
});

describe('pin and delete', () => {
  it('pins and unpins, keeping the app tag', async () => {
    const { drive, files, defaultId } = await withFolders();
    const note = await createNote(drive, defaultId, 'Plan');
    expect(isPinned(note)).toBe(false);

    const pinned = await setPinned(drive, note, true);
    expect(isPinned(pinned)).toBe(true);
    expect(files.get(note.id)!.appProperties).toEqual({ ...APP_PROPERTIES, pinned: 'true' });
    expect(isPinned((await listNotes(drive, defaultId))[0]!)).toBe(true);

    const unpinned = await setPinned(drive, pinned, false);
    expect(isPinned(unpinned)).toBe(false);
    expect(files.get(note.id)!.appProperties).toEqual(APP_PROPERTIES);
  });

  it('undo after delete takes the note out of the trash, content intact', async () => {
    const { drive, defaultId } = await withFolders();
    const note = await createNote(drive, defaultId, 'Oops', 'keep me');
    await trashNote(drive, note.id);
    expect(await listNotes(drive, defaultId)).toEqual([]);

    const back = await untrashNote(drive, note);

    expect(back.folderId).toBe(defaultId);
    expect((await listNotes(drive, defaultId)).map((n) => n.id)).toEqual([note.id]);
    expect(await readNote(drive, note.id)).toBe('keep me');
  });
});

describe('note type', () => {
  it('marks boards on the file, at creation or later', async () => {
    const { drive, files, defaultId } = await withFolders();
    const board = await createNote(drive, defaultId, 'Trip', 'x', { type: 'board' });
    expect(isBoardNote(board)).toBe(true);
    expect(files.get(board.id)!.appProperties).toEqual({ ...APP_PROPERTIES, type: 'board' });

    const note = await createNote(drive, defaultId, 'Plan');
    expect(isBoardNote(note)).toBe(false);
    const marked = await setNoteProperties(drive, note, { type: 'board' });
    expect(isBoardNote(marked)).toBe(true);
    expect(marked.modifiedTime).toBe(note.modifiedTime);
    const back = await setNoteProperties(drive, note, { type: null });
    expect(isBoardNote(back)).toBe(false);
    expect(files.get(note.id)!.appProperties).toEqual(APP_PROPERTIES);
  });

  it('marks stories like boards, from the first line', async () => {
    const { drive, defaultId } = await withFolders();
    const story = '<!-- notes.md:story -->\n\nA logline.\n\n##\n';
    expect(typeProperties(story)).toEqual({ type: 'story' });
    expect(typeProperties('<!-- notes.md:board -->\n')).toEqual({ type: 'board' });
    expect(typeProperties('Just text')).toEqual({});

    const note = await createNote(drive, defaultId, 'Tale', story, typeProperties(story));
    expect(isStoryNote(note)).toBe(true);
    expect(isBoardNote(note)).toBe(false);
    // A story's preview is its logline; a note's marker removed makes it a note again.
    expect(propertyChanges(note, story)).toEqual({ preview: 'A logline.' });
    expect(propertyChanges(note, 'A logline.')).toEqual({ type: null, preview: 'A logline.' });
  });
});

describe('documentPreview', () => {
  it("shows a story's logline, blank without one", () => {
    const story = '<!-- notes.md:story -->\nThe **town** leans.\n\n## Dawn\nText\n\n# Act two\n';
    expect(documentPreview(story, 'Tale')).toBe('The town leans.');
    expect(documentPreview('<!-- notes.md:story -->\n\n## Dawn\nText\n', 'Tale')).toBe('');
  });

  it("counts a board's cards per column, without the archive", () => {
    const board =
      '<!-- notes.md:board -->\n# To do\n## A\n## B\n# Doing\n# Done\n## C\n# Archive\n## D\n';
    expect(documentPreview(board, 'Trip')).toBe('To do 2 · Doing 0 · Done 1');
    expect(documentPreview(board, 'Trip', 12)).toBe('To do 2 · D');
  });

  it('gives a note its first words', () => {
    expect(documentPreview('# Plan\n\nBuy milk', 'Plan')).toBe('Buy milk');
  });
});

describe('image attachments', () => {
  it('uploads images into Notes/.attachments, which is not a category', async () => {
    const { drive, rootId, files } = await withFolders();
    const folder = await attachmentsFolder(drive, rootId);
    expect(await attachmentsFolder(drive, rootId)).toBe(folder);
    expect((await listCategories(drive, rootId)).map((c) => c.name)).toEqual(['General']);

    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x80, 0x0d, 0x0a]);
    const id = await uploadImage(
      drive,
      folder,
      'Photo.png',
      new Blob([bytes], { type: 'image/png' }),
    );
    const file = files.get(id)!;
    expect(file).toMatchObject({ name: 'Photo.png', parents: [folder], mimeType: 'image/png' });
    const back = await readFileBlob(drive, id);
    expect(new Uint8Array(await back.arrayBuffer())).toEqual(bytes);
  });
});

describe('recently deleted', () => {
  it('lists trashed notes from the given folders, last deleted first, until restored', async () => {
    const { drive, defaultId } = await withFolders();
    const a = await createNote(drive, defaultId, 'A');
    const b = await createNote(drive, defaultId, 'B');
    await createNote(drive, defaultId, 'Kept');
    await trashNote(drive, a.id);
    await new Promise((r) => setTimeout(r, 5));
    await trashNote(drive, b.id);

    const trashed = await listTrashedNotes(drive, [defaultId]);
    expect(trashed.map((t) => t.note.title)).toEqual(['B', 'A']);
    expect(trashed[0]!.note.folderId).toBe(defaultId);
    expect(trashed[0]!.trashedTime).not.toBe('');

    await setTrashed(drive, a.id, false);
    expect((await listTrashedNotes(drive, [defaultId])).map((t) => t.note.title)).toEqual(['B']);
    expect((await listNotes(drive, defaultId)).map((n) => n.title).sort()).toEqual(['A', 'Kept']);
  });
});

describe('listCategoriesAndNotes', () => {
  it('asks for categories and notes at once when the categories are known', async () => {
    const { drive, calls, rootId, defaultId } = await withFolders();
    await createNote(drive, defaultId, 'One');
    calls.length = 0;

    const { categories, notes } = await listCategoriesAndNotes(drive, rootId, [defaultId]);

    expect(categories.map((c) => c.id)).toEqual([defaultId]);
    expect(notes.map((n) => n.title)).toEqual(['One']);
    expect(calls).toHaveLength(2);
  });

  it('fetches the notes of categories that are new, and drops those of deleted ones', async () => {
    const { drive, rootId, defaultId } = await withFolders();
    const old = await createFolder(drive, rootId, 'Old');
    const added = await createFolder(drive, rootId, 'New');
    await createNote(drive, defaultId, 'Kept');
    await createNote(drive, old.id, 'Gone');
    await createNote(drive, added.id, 'Found');
    await trashFolder(drive, old.id);

    const { categories, notes } = await listCategoriesAndNotes(drive, rootId, [defaultId, old.id]);

    expect(categories.map((c) => c.name)).toEqual(['General', 'New']);
    expect(notes.map((n) => n.title).sort()).toEqual(['Found', 'Kept']);
  });

  it('without known categories, lists them first', async () => {
    const { drive, rootId, defaultId } = await withFolders();
    await createNote(drive, defaultId, 'One');
    const { notes } = await listCategoriesAndNotes(drive, rootId);
    expect(notes.map((n) => n.title)).toEqual(['One']);
  });
});

describe('a note’s images', () => {
  const png = () => new Blob([new Uint8Array([1, 2, 3])], { type: 'image/png' });

  async function withImages() {
    const fake = await withFolders();
    const { drive, rootId, defaultId } = fake;
    const folder = await attachmentsFolder(drive, rootId);
    const note = await createNote(drive, defaultId, 'Trip');
    const other = await createNote(drive, defaultId, 'Other');
    const mine = await uploadImage(drive, folder, 'mine.png', png(), note.id);
    const unlinked = await uploadImage(drive, folder, 'unlinked.png', png(), note.id);
    const theirs = await uploadImage(drive, folder, 'theirs.png', png(), other.id);
    const old = await uploadImage(drive, folder, 'old.png', png());
    // A Drive file outside the app's folders, linked as an image.
    const elsewhere = fake.add({ name: 'photo.jpg', mimeType: 'image/jpeg', parents: ['root'] }).id;
    return { ...fake, folder, note, other, mine, unlinked, theirs, old, elsewhere };
  }

  it('marks an uploaded image with the note it belongs to', async () => {
    const { files, mine, old, note } = await withImages();
    expect(files.get(mine)!.appProperties).toEqual({ ...APP_PROPERTIES, note: note.id });
    expect(files.get(old)!.appProperties).toEqual(APP_PROPERTIES);
  });

  it('going to the trash: its own images and unmarked ones it links, nothing else', async () => {
    const { drive, rootId, note, mine, unlinked, theirs, old, elsewhere } = await withImages();
    const linked = [mine, theirs, old, elsewhere, 'missing'];
    const ids = await noteImages(drive, rootId, note.id, linked, false);
    expect(ids.sort()).toEqual([mine, unlinked, old].sort());
  });

  it('coming back: only trashed images the text still links', async () => {
    const { drive, rootId, note, mine, unlinked, old } = await withImages();
    for (const id of [mine, unlinked]) await setTrashed(drive, id, true);
    // `old` was never trashed; `unlinked` was removed from the note before.
    expect(await noteImages(drive, rootId, note.id, [mine, old], true)).toEqual([mine]);
  });

  it('finds nothing when there is no attachments folder', async () => {
    const { drive, rootId } = await withFolders();
    expect(await noteImages(drive, rootId, 'n', ['x'], false)).toEqual([]);
  });

  it('copies the app’s images for a duplicate, marked as the duplicate’s', async () => {
    const { drive, files, rootId, folder, mine, theirs, elsewhere } = await withImages();
    const copies = await copyNoteImages(drive, rootId, [mine, theirs, elsewhere], 'copy-id');
    expect([...copies.keys()].sort()).toEqual([mine, theirs].sort());
    const copy = files.get(copies.get(mine)!)!;
    expect(copy).toMatchObject({ name: 'mine.png', parents: [folder], mimeType: 'image/png' });
    expect(copy.appProperties).toEqual({ ...APP_PROPERTIES, note: 'copy-id' });
    expect(copy.id).not.toBe(mine);
  });
});

describe('createNoteWithImages', () => {
  const text = (ids: (string | null)[]) =>
    ['# Trip', ...ids.map((id, i) => (id ? `![${i}](${id})` : `(left out ${i})`))].join('\n\n');

  it('creates the note, uploads its images as its own, then saves once with them', async () => {
    const { drive, rootId, defaultId, files } = await withFolders();
    const folder = await attachmentsFolder(drive, rootId);
    const upload = (owner: string) =>
      uploadImage(drive, folder, 'a.png', new Blob(['x'], { type: 'image/png' }), owner);
    const {
      note,
      text: saved,
      leftOut,
    } = await createNoteWithImages(drive, defaultId, 'Trip', text, [upload, upload]);
    expect(leftOut).toBe(0);
    expect(await readNote(drive, note.id)).toBe(saved);
    const images = [...files.values()].filter((f) => f.appProperties?.['note'] === note.id);
    expect(images).toHaveLength(2);
    expect(saved).toBe(`# Trip\n\n![0](${images[0]!.id})\n\n![1](${images[1]!.id})`);
    expect(note).toMatchObject({ title: 'Trip', folderId: defaultId });
    expect(notePreview(note)).toBe('');
  });

  it('keeps the note when an image fails to upload, and counts it as left out', async () => {
    const { drive, rootId, defaultId } = await withFolders();
    const folder = await attachmentsFolder(drive, rootId);
    const ok = (owner: string) =>
      uploadImage(drive, folder, 'a.png', new Blob(['x'], { type: 'image/png' }), owner);
    const fails = () => Promise.reject(new Error('Unsupported image'));
    const result = await createNoteWithImages(drive, defaultId, 'Trip', text, [fails, ok]);
    expect(result.leftOut).toBe(1);
    expect(await readNote(drive, result.note.id)).toMatch(/^# Trip\n\n\(left out 0\)\n\n!\[1\]/);
  });

  it('keeps the note as created when every image fails', async () => {
    const { drive, defaultId } = await withFolders();
    const fails = () => Promise.reject(new Error('offline'));
    const result = await createNoteWithImages(drive, defaultId, 'Trip', text, [fails]);
    expect(result).toMatchObject({ leftOut: 1, text: '# Trip\n\n(left out 0)' });
    expect(await readNote(drive, result.note.id)).toBe('# Trip\n\n(left out 0)');
  });

  it('keeps the note without images when the save with them fails', async () => {
    const fake = await withFolders();
    const folder = await attachmentsFolder(fake.drive, fake.rootId);
    const upload = async (owner: string) => {
      const id = await uploadImage(fake.drive, folder, 'a.png', new Blob(['x']), owner);
      fake.setOffline(true);
      return id;
    };
    const result = await createNoteWithImages(fake.drive, fake.defaultId, 'Trip', text, [upload]);
    fake.setOffline(false);
    expect(result).toMatchObject({ leftOut: 1, text: '# Trip\n\n(left out 0)' });
    expect(await readNote(fake.drive, result.note.id)).toBe('# Trip\n\n(left out 0)');
  });

  it('sets the type and preview line of a board', async () => {
    const { drive, defaultId } = await withFolders();
    const board = () => '<!-- notes.md:board -->\n\n# Todo\n\n## Pack\n';
    const { note } = await createNoteWithImages(drive, defaultId, 'Trip', board, []);
    expect(isBoardNote(note)).toBe(true);
    expect(notePreview(note)).toBe('Todo 1');
  });
});
