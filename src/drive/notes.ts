/**
 * Notes and categories on Google Drive.
 *
 *   My Drive/Notes/            app root
 *   My Drive/Notes/General/    default category (called Inbox before 2026-10-30)
 *   My Drive/Notes/<category>/<title>.md
 *
 * Notes are identified by Drive file id, never by path or title.
 * Nothing is ever hard-deleted: delete means `trashed: true`.
 */
import { documentMarker, parseBoard, visibleColumns } from '../editor/board';
import { cutToBytes, previewText } from '../editor/markdown';
import type { DriveClient } from './client';
import {
  fileNameForTitle,
  isMarkdownFileName,
  quoteQuery,
  titleFromFileName,
  uniqueFileName,
} from './names';

export const ROOT_FOLDER_NAME = 'Notes';
export const DEFAULT_FOLDER_NAME = 'General';
/** The default category's old name. A folder by that name is renamed on the next start. */
export const OLD_DEFAULT_FOLDER_NAME = 'Inbox';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const NOTE_MIME = 'text/markdown';
/** Tag on every file and folder the app creates. */
export const APP_PROPERTIES = { app: 'mdnotes' } as const;

/** Where the root id is cached (localStorage in the app). No browser types, so the connector can share this file. */
type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const ROOT_ID_KEY = 'mdnotes.rootId';
const FILES = '/drive/v3/files';
const UPLOAD = '/upload/drive/v3/files';
const NOTE_FIELDS =
  'id,name,mimeType,createdTime,modifiedTime,version,parents,appProperties,capabilities(canEdit)';
const FOLDER_FIELDS = 'id,name';

export interface Note {
  id: string;
  /** Filename, including `.md`. The source of truth for the title. */
  name: string;
  /** Filename without the extension. */
  title: string;
  /** Category folder id. */
  folderId: string;
  createdTime: string;
  modifiedTime: string;
  /** Drive's version counter; changes on every content or metadata change. */
  version: string;
  canEdit: boolean;
  appProperties: Record<string, string>;
}

export interface Category {
  id: string;
  name: string;
}

export interface Folders {
  rootId: string;
  defaultId: string;
}

interface DriveFile {
  id: string;
  name: string;
  mimeType?: string;
  createdTime?: string;
  modifiedTime?: string;
  version?: string;
  parents?: string[];
  trashed?: boolean;
  trashedTime?: string;
  appProperties?: Record<string, string>;
  capabilities?: { canEdit?: boolean };
}

interface FileList {
  files: DriveFile[];
  nextPageToken?: string;
}

function toNote(file: DriveFile, folderId?: string): Note {
  return {
    id: file.id,
    name: file.name,
    title: titleFromFileName(file.name),
    folderId: folderId ?? file.parents?.[0] ?? '',
    createdTime: file.createdTime ?? '',
    modifiedTime: file.modifiedTime ?? '',
    version: file.version ?? '',
    canEdit: file.capabilities?.canEdit ?? true,
    appProperties: file.appProperties ?? {},
  };
}

/** Markdown notes only. With the full Drive scope, folders can hold anything. */
function isNoteFile(file: DriveFile): boolean {
  if (file.mimeType === FOLDER_MIME || file.mimeType?.startsWith('application/vnd.google-apps.')) {
    return false;
  }
  return file.mimeType === NOTE_MIME || isMarkdownFileName(file.name);
}

/** Run a files.list query and follow every page. */
async function listAll(drive: DriveClient, q: string, fields: string): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const params = new URLSearchParams({
      q,
      fields: `nextPageToken,files(${fields})`,
      pageSize: '1000',
      spaces: 'drive',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await drive.json<FileList>(`${FILES}?${params}`);
    files.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
}

async function findFolder(
  drive: DriveClient,
  parentId: string,
  name: string,
): Promise<DriveFile | null> {
  const q = [
    `name = ${quoteQuery(name)}`,
    `mimeType = '${FOLDER_MIME}'`,
    `${quoteQuery(parentId)} in parents`,
    'trashed = false',
  ].join(' and ');
  const params = new URLSearchParams({
    q,
    fields: `files(${FOLDER_FIELDS})`,
    orderBy: 'createdTime', // If two devices both created one, always pick the oldest.
    pageSize: '1',
    spaces: 'drive',
  });
  const { files } = await drive.json<FileList>(`${FILES}?${params}`);
  return files[0] ?? null;
}

/** Create a folder, tagged as the app's. */
export async function createFolder(
  drive: DriveClient,
  parentId: string,
  name: string,
): Promise<Category> {
  const file = await drive.json<DriveFile>(`${FILES}?fields=${FOLDER_FIELDS}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name,
      mimeType: FOLDER_MIME,
      parents: [parentId],
      appProperties: APP_PROPERTIES,
    }),
  });
  return { id: file.id, name: file.name };
}

async function isLiveFolder(drive: DriveClient, id: string): Promise<boolean> {
  try {
    const file = await drive.json<DriveFile>(`${FILES}/${id}?fields=id,mimeType,trashed`);
    return file.mimeType === FOLDER_MIME && !file.trashed;
  } catch {
    return false; // Deleted, or another account's folder.
  }
}

/**
 * Find (or on first run, create) `Notes/` and `Notes/General/`. An `Inbox/`
 * from before the rename becomes `General/`: same folder, same notes.
 * The root id is cached in localStorage and re-checked on every start.
 */
export async function ensureFolders(
  drive: DriveClient,
  storage: StorageLike | null = null,
): Promise<Folders> {
  let rootId = readCache(storage);
  if (!rootId || !(await isLiveFolder(drive, rootId))) {
    const found = await findFolder(drive, 'root', ROOT_FOLDER_NAME);
    rootId = found?.id ?? (await createFolder(drive, 'root', ROOT_FOLDER_NAME)).id;
    writeCache(storage, rootId);
  }
  let general: { id: string } | null = await findFolder(drive, rootId, DEFAULT_FOLDER_NAME);
  if (!general) {
    const old = await findFolder(drive, rootId, OLD_DEFAULT_FOLDER_NAME);
    general = old
      ? await renameFolder(drive, old.id, DEFAULT_FOLDER_NAME)
      : await createFolder(drive, rootId, DEFAULT_FOLDER_NAME);
  }
  return { rootId, defaultId: general.id };
}

/**
 * Find `Notes/` without creating or changing anything, for tools other than
 * the app (the connector). Null if there is none yet. Picks the same folder
 * as `ensureFolders` when there are several.
 */
export async function findRootFolder(drive: DriveClient): Promise<string | null> {
  return (await findFolder(drive, 'root', ROOT_FOLDER_NAME))?.id ?? null;
}

/** Forget the cached root id, e.g. on sign out. */
export function clearFolderCache(storage: StorageLike | null): void {
  try {
    storage?.removeItem(ROOT_ID_KEY);
  } catch {
    // Ignore blocked storage.
  }
}

function readCache(storage: StorageLike | null): string | null {
  try {
    return storage?.getItem(ROOT_ID_KEY) ?? null;
  } catch {
    return null;
  }
}

function writeCache(storage: StorageLike | null, rootId: string) {
  try {
    storage?.setItem(ROOT_ID_KEY, rootId);
  } catch {
    // The cache only saves one request per start.
  }
}

/**
 * Category folders directly under `Notes/`, sorted by name. Folders whose
 * name starts with `.` are the app's own (`.attachments`), not categories.
 */
export async function listCategories(drive: DriveClient, rootId: string): Promise<Category[]> {
  const q = `${quoteQuery(rootId)} in parents and mimeType = '${FOLDER_MIME}' and trashed = false`;
  const files = await listAll(drive, q, FOLDER_FIELDS);
  return files
    .filter((f) => !f.name.startsWith('.'))
    .map((f) => ({ id: f.id, name: f.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Rename a category folder. */
export async function renameFolder(
  drive: DriveClient,
  id: string,
  name: string,
): Promise<Category> {
  const file = await drive.json<DriveFile>(`${FILES}/${id}?fields=${FOLDER_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return { id: file.id, name: file.name };
}

/** Move a category folder to the Drive trash. Never hard-deletes. */
export async function trashFolder(drive: DriveClient, id: string): Promise<void> {
  await drive.request(`${FILES}/${id}?fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
}

/** What a folder holds: notes, and other files (images, folders, Docs...). */
export async function folderContents(
  drive: DriveClient,
  folderId: string,
): Promise<{ notes: Note[]; otherFiles: number }> {
  const q = `${quoteQuery(folderId)} in parents and trashed = false`;
  const files = await listAll(drive, q, NOTE_FIELDS);
  const notes = files.filter(isNoteFile).map((f) => toNote(f, folderId));
  return { notes, otherFiles: files.length - notes.length };
}

/**
 * Markdown notes in all the given category folders, in as few requests as
 * possible (Drive queries can OR several parents together).
 */
export async function listNotesIn(drive: DriveClient, folderIds: string[]): Promise<Note[]> {
  const known = new Set(folderIds);
  const chunks: string[][] = [];
  for (let i = 0; i < folderIds.length; i += 25) chunks.push(folderIds.slice(i, i + 25));
  const pages = await Promise.all(
    chunks.map((ids) => {
      const parents = ids.map((id) => `${quoteQuery(id)} in parents`).join(' or ');
      return listAll(drive, `(${parents}) and trashed = false`, NOTE_FIELDS);
    }),
  );
  return pages
    .flat()
    .filter(isNoteFile)
    .map((f) =>
      toNote(
        f,
        f.parents?.find((p) => known.has(p)),
      ),
    );
}

/**
 * Categories and their notes. With the category ids known from last time
 * (the saved list), both are asked for at once; only categories that are new
 * since then cost another request.
 */
export async function listCategoriesAndNotes(
  drive: DriveClient,
  rootId: string,
  knownIds: string[] = [],
): Promise<{ categories: Category[]; notes: Note[] }> {
  const [categories, guessed] = await Promise.all([
    listCategories(drive, rootId),
    // A folder that is gone may fail the request; then ask again below.
    knownIds.length ? listNotesIn(drive, knownIds).catch(() => null) : null,
  ]);
  const ids = categories.map((c) => c.id);
  if (!guessed) return { categories, notes: await listNotesIn(drive, ids) };
  const current = new Set(ids);
  const known = new Set(knownIds);
  const added = ids.filter((id) => !known.has(id));
  const more = added.length ? await listNotesIn(drive, added) : [];
  return {
    categories,
    notes: [...guessed.filter((n) => current.has(n.folderId)), ...more],
  };
}

/**
 * Ids of notes in the given folders whose text (or name) has every word of
 * `query`, using Drive's full-text search. Drive matches whole words and
 * word starts, and indexes new text after a short delay.
 */
export async function searchNoteText(
  drive: DriveClient,
  folderIds: string[],
  query: string,
): Promise<string[]> {
  const words = query.split(/\s+/).filter(Boolean);
  if (words.length === 0 || folderIds.length === 0) return [];
  const text = words.map((w) => `fullText contains ${quoteQuery(w)}`).join(' and ');
  const chunks: string[][] = [];
  for (let i = 0; i < folderIds.length; i += 25) chunks.push(folderIds.slice(i, i + 25));
  const pages = await Promise.all(
    chunks.map((ids) => {
      const parents = ids.map((id) => `${quoteQuery(id)} in parents`).join(' or ');
      return listAll(drive, `(${parents}) and trashed = false and ${text}`, 'id');
    }),
  );
  return pages.flat().map((f) => f.id);
}

/** A note in the Drive trash, with when it was moved there. */
export interface TrashedNote {
  note: Note;
  trashedTime: string;
}

/**
 * Notes in the Drive trash that came from the given category folders (a
 * trashed file keeps its folder), most recently deleted first. Drive empties
 * its trash after 30 days.
 */
export async function listTrashedNotes(
  drive: DriveClient,
  folderIds: string[],
): Promise<TrashedNote[]> {
  const known = new Set(folderIds);
  const chunks: string[][] = [];
  for (let i = 0; i < folderIds.length; i += 25) chunks.push(folderIds.slice(i, i + 25));
  const pages = await Promise.all(
    chunks.map((ids) => {
      const parents = ids.map((id) => `${quoteQuery(id)} in parents`).join(' or ');
      return listAll(drive, `(${parents}) and trashed = true`, `${NOTE_FIELDS},trashedTime`);
    }),
  );
  return pages
    .flat()
    .filter(isNoteFile)
    .map((f) => ({
      note: toNote(
        f,
        f.parents?.find((p) => known.has(p)),
      ),
      trashedTime: f.trashedTime ?? '',
    }))
    .sort((a, b) => b.trashedTime.localeCompare(a.trashedTime));
}

/** Markdown notes in one category folder. */
export async function listNotes(drive: DriveClient, folderId: string): Promise<Note[]> {
  const q = `${quoteQuery(folderId)} in parents and trashed = false`;
  const files = await listAll(drive, q, NOTE_FIELDS);
  return files.filter(isNoteFile).map((f) => toNote(f, folderId));
}

/** Current metadata of one note. */
export async function getNote(drive: DriveClient, id: string): Promise<Note> {
  return toNote(await drive.json<DriveFile>(`${FILES}/${id}?fields=${NOTE_FIELDS}`));
}

/** Just the version and modified time, for conflict checks before saving. */
export async function getNoteVersion(
  drive: DriveClient,
  id: string,
): Promise<{ version: string; modifiedTime: string }> {
  return drive.json(`${FILES}/${id}?fields=version,modifiedTime`);
}

/** The note's markdown text, exactly as stored. */
export async function readNote(drive: DriveClient, id: string): Promise<string> {
  const res = await drive.request(`${FILES}/${id}?alt=media`);
  return res.text();
}

/** Names already used in a folder, for duplicate checks. */
async function namesInFolder(drive: DriveClient, folderId: string): Promise<string[]> {
  const q = `${quoteQuery(folderId)} in parents and trashed = false`;
  return (await listAll(drive, q, 'name')).map((f) => f.name);
}

/** Create a note as `<title>.md` in a category, with ` (2)` etc. if the name is taken. */
export async function createNote(
  drive: DriveClient,
  folderId: string,
  title: string,
  content = '',
  /** Extra app properties, e.g. `{ type: 'board' }`. */
  properties: Record<string, string> = {},
): Promise<Note> {
  const name = uniqueFileName(title, await namesInFolder(drive, folderId));
  const metadata = {
    name,
    mimeType: NOTE_MIME,
    parents: [folderId],
    appProperties: { ...APP_PROPERTIES, ...properties },
  };
  const file = await drive.json<DriveFile>(
    `${UPLOAD}?uploadType=multipart&fields=${NOTE_FIELDS}`,
    multipart('POST', metadata, content),
  );
  return toNote(file, folderId);
}

/** A multipart upload: metadata and content in one request. */
function multipart(
  method: string,
  metadata: object,
  content: string,
  type = NOTE_MIME,
): RequestInit {
  const boundary = `mdnotes-${crypto.randomUUID()}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${type}; charset=UTF-8`,
    '',
    content,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return {
    method,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  };
}

/** App properties to change: a value sets it, null removes it. */
export type PropertyChanges = Record<string, string | null>;

/**
 * Replace a note's content, and change app properties in the same request
 * when given. Returns the new metadata (with the new version).
 * The conflict check before saving lives in the save logic (M3).
 */
export async function saveNote(
  drive: DriveClient,
  id: string,
  content: string,
  properties: PropertyChanges = {},
): Promise<Note> {
  const withProperties = Object.keys(properties).length > 0;
  const init: RequestInit = withProperties
    ? multipart('PATCH', { appProperties: properties }, content)
    : {
        method: 'PATCH',
        headers: { 'Content-Type': `${NOTE_MIME}; charset=UTF-8` },
        body: content,
      };
  const type = withProperties ? 'multipart' : 'media';
  const file = await drive.json<DriveFile>(
    `${UPLOAD}/${id}?uploadType=${type}&fields=${NOTE_FIELDS}`,
    init,
  );
  return toNote(file);
}

/** Rename a note. The new name gets ` (2)` etc. if another file in the folder has it. */
export async function renameNote(drive: DriveClient, note: Note, title: string): Promise<Note> {
  if (fileNameForTitle(title) === note.name) return note;
  const taken = (await namesInFolder(drive, note.folderId)).filter((n) => n !== note.name);
  const name = uniqueFileName(title, taken);
  const file = await drive.json<DriveFile>(`${FILES}/${note.id}?fields=${NOTE_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  });
  return toNote(file, note.folderId);
}

/** Move a note to another category, renaming it if the name is taken there. */
export async function moveNote(drive: DriveClient, note: Note, toFolderId: string): Promise<Note> {
  if (toFolderId === note.folderId) return note;
  const taken = await namesInFolder(drive, toFolderId);
  const clash = taken.some((n) => n.toLowerCase() === note.name.toLowerCase());
  const name = clash ? uniqueFileName(note.title, taken) : note.name;
  const params = new URLSearchParams({
    addParents: toFolderId,
    removeParents: note.folderId,
    fields: NOTE_FIELDS,
  });
  const file = await drive.json<DriveFile>(`${FILES}/${note.id}?${params}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(name === note.name ? {} : { name }),
  });
  return toNote(file, toFolderId);
}

/** Pinned notes are listed first. Stored on the file, so pins sync between devices. */
export function isPinned(note: Note): boolean {
  return note.appProperties['pinned'] === 'true';
}

/** Pin or unpin a note (`appProperties.pinned`). */
export async function setPinned(drive: DriveClient, note: Note, pinned: boolean): Promise<Note> {
  const file = await drive.json<DriveFile>(`${FILES}/${note.id}?fields=${NOTE_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    // null removes the property.
    body: JSON.stringify({ appProperties: { pinned: pinned ? 'true' : null } }),
  });
  return toNote(file, note.folderId);
}

/**
 * Is this note a board? Marked on the file (`appProperties.type`), so the
 * list can show it without reading every note. The board marker on the
 * note's first line is what counts; the app keeps this in step with it.
 */
export function isBoardNote(note: Note): boolean {
  return note.appProperties['type'] === 'board';
}

/** Is this note a story? Marked on the file like a board (`appProperties.type`). */
export function isStoryNote(note: Note): boolean {
  return note.appProperties['type'] === 'story';
}

export type NoteKind = 'note' | 'board' | 'story';

/** What the note is, from the mark on the file. */
export function noteKind(note: Note): NoteKind {
  return isBoardNote(note) ? 'board' : isStoryNote(note) ? 'story' : 'note';
}

/** Each kind's name and icon (`ui/icons.ts`), as the New menu and the list show them. */
export const NOTE_KINDS = {
  note: { label: 'Note', icon: 'text' },
  board: { label: 'Board', icon: 'board' },
  story: { label: 'Story', icon: 'story' },
} as const satisfies Record<NoteKind, { label: string; icon: string }>;

/** The `type` app property a text calls for: its first line's marker, if any. */
export function typeProperties(text: string): Record<string, string> {
  const type = documentMarker(text);
  return type ? { type } : {};
}

/** Drive allows 124 bytes per app property, key and value together. */
export const PREVIEW_MAX_BYTES = 124 - 'preview'.length;

/** The first words of the note, stored on the file when the app saves it. '' if none. */
export function notePreview(note: Note): string {
  return note.appProperties['preview'] ?? '';
}

/**
 * The preview line for the list (SPEC "Preview line"): a note's first words,
 * a story's logline (its intro), a board's columns with their card counts
 * (`To do 5 · Doing 2 · Done 12`, the archive left out).
 */
export function documentPreview(text: string, title: string, maxBytes = PREVIEW_MAX_BYTES): string {
  const type = documentMarker(text);
  if (!type) return previewText(text, title, maxBytes);
  const board = parseBoard(text);
  if (type === 'story')
    return previewText(text.slice(board.intro.from, board.intro.to), '', maxBytes);
  const counts = visibleColumns(board).map(
    ({ column }) => `${column.title} ${column.cards.length}`,
  );
  return cutToBytes(counts.join(' · '), maxBytes);
}

/**
 * App properties that follow from a note's text and differ from what the file
 * has: the type (board or story) and the preview line for the list.
 * A `tags` list from an earlier version is removed. Sent along with every
 * save, by the app and by the connector.
 */
export function propertyChanges(note: Note, text: string): PropertyChanges {
  const type = documentMarker(text);
  const preview = documentPreview(text, note.title);
  const wanted: PropertyChanges = {
    type,
    preview: preview || null,
    tags: null,
  };
  const changes: PropertyChanges = {};
  for (const [key, value] of Object.entries(wanted)) {
    if ((note.appProperties[key] ?? null) !== value) changes[key] = value;
  }
  return changes;
}

/**
 * Correct app properties the app keeps in step with the text (board type,
 * preview). The app does this by itself, so the note keeps its modified time
 * (and place in the list).
 */
export async function setNoteProperties(
  drive: DriveClient,
  note: Note,
  properties: PropertyChanges,
): Promise<Note> {
  const file = await drive.json<DriveFile>(`${FILES}/${note.id}?fields=${NOTE_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appProperties: properties, modifiedTime: note.modifiedTime }),
  });
  return toNote(file, note.folderId);
}

/** Where card images are kept: `Notes/.attachments/` (not a category). */
export const ATTACHMENTS_FOLDER = '.attachments';

/** The attachments folder's id, created the first time. */
export async function attachmentsFolder(drive: DriveClient, rootId: string): Promise<string> {
  const found = await findFolder(drive, rootId, ATTACHMENTS_FOLDER);
  return found?.id ?? (await createFolder(drive, rootId, ATTACHMENTS_FOLDER)).id;
}

/** The app property on an image file that names the note or board it belongs to (its file id). */
export const IMAGE_OWNER = 'note';

const imageProperties = (owner: string | undefined) =>
  owner ? { ...APP_PROPERTIES, [IMAGE_OWNER]: owner } : APP_PROPERTIES;

/**
 * Upload an image file. Returns its Drive file id. `owner` is the note or
 * board it is added to, so it can follow that note to the trash.
 */
export async function uploadImage(
  drive: DriveClient,
  folderId: string,
  name: string,
  image: Blob,
  owner?: string,
): Promise<string> {
  const boundary = `mdnotes-${crypto.randomUUID()}`;
  const metadata = { name, parents: [folderId], appProperties: imageProperties(owner) };
  const head = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    `Content-Type: ${image.type || 'application/octet-stream'}`,
    '',
    '',
  ].join('\r\n');
  const file = await drive.json<DriveFile>(`${UPLOAD}?uploadType=multipart&fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body: new Blob([head, image, `\r\n--${boundary}--\r\n`]),
  });
  return file.id;
}

/** How many requests about single images run at the same time. */
const IMAGE_BATCH = 8;

async function inBatches<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += IMAGE_BATCH) {
    out.push(...(await Promise.all(items.slice(i, i + IMAGE_BATCH).map(run))));
  }
  return out;
}

/**
 * Which of the linked files are the app's own images: files in
 * `Notes/.attachments/`. A link to any other Drive file is left out (the
 * app only touches the Notes folder), as is a file that can't be read.
 */
async function attachedImages(
  drive: DriveClient,
  folderId: string,
  ids: readonly string[],
): Promise<DriveFile[]> {
  const files = await inBatches([...new Set(ids)], (id) =>
    drive
      .json<DriveFile>(`${FILES}/${id}?fields=id,name,parents,trashed,appProperties`)
      .catch(() => null),
  );
  return files.filter((f): f is DriveFile => !!f?.parents?.includes(folderId));
}

/**
 * The images that go to the trash with a note (`trashed: false`), or come
 * back out with it (`trashed: true`).
 * - Going: the images uploaded for this note (marked with its id), plus
 *   images linked in its text that carry no mark (uploaded by an earlier
 *   version). An image marked for another note stays.
 * - Coming back: only those still linked in the text, so an image removed
 *   from the note earlier stays in the trash.
 * `linkedIds` are the Drive image ids in the note's text.
 */
export async function noteImages(
  drive: DriveClient,
  rootId: string,
  noteId: string,
  linkedIds: readonly string[],
  trashed: boolean,
): Promise<string[]> {
  const folder = await findFolder(drive, rootId, ATTACHMENTS_FOLDER);
  if (!folder) return [];
  const linked = (await attachedImages(drive, folder.id, linkedIds))
    .filter((f) => !!f.trashed === trashed)
    .filter((f) => (f.appProperties?.[IMAGE_OWNER] ?? noteId) === noteId)
    .map((f) => f.id);
  if (trashed) return linked;
  const q = [
    `${quoteQuery(folder.id)} in parents`,
    'trashed = false',
    `appProperties has { key=${quoteQuery(IMAGE_OWNER)} and value=${quoteQuery(noteId)} }`,
  ].join(' and ');
  const owned = (await listAll(drive, q, 'id')).map((f) => f.id);
  return [...new Set([...owned, ...linked])];
}

/**
 * Copy the app's own images linked in a text, for a duplicate of the note:
 * each note has its own image files, so deleting one doesn't take the
 * other's images along. Returns old id → new id for the copies made; an
 * image that can't be copied is left out (the duplicate keeps its link).
 */
export async function copyNoteImages(
  drive: DriveClient,
  rootId: string,
  linkedIds: readonly string[],
  owner: string,
): Promise<Map<string, string>> {
  const copies = new Map<string, string>();
  const folder = linkedIds.length ? await findFolder(drive, rootId, ATTACHMENTS_FOLDER) : null;
  if (!folder) return copies;
  const images = (await attachedImages(drive, folder.id, linkedIds)).filter((f) => !f.trashed);
  await inBatches(images, async (image) => {
    try {
      const copy = await drive.json<DriveFile>(`${FILES}/${image.id}/copy?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: image.name,
          parents: [folder.id],
          appProperties: imageProperties(owner),
        }),
      });
      copies.set(image.id, copy.id);
    } catch {
      // Keeps the link to the original image.
    }
  });
  return copies;
}

/** Download a file's content, e.g. an attached image. */
export async function readFileBlob(drive: DriveClient, id: string): Promise<Blob> {
  const res = await drive.request(`${FILES}/${id}?alt=media`);
  return res.blob();
}

/** Take a note back out of the Drive trash (the Undo after deleting). */
export async function untrashNote(drive: DriveClient, note: Note): Promise<Note> {
  const file = await drive.json<DriveFile>(`${FILES}/${note.id}?fields=${NOTE_FIELDS}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: false }),
  });
  return toNote(file, note.folderId);
}

/** Move a note to the Drive trash. Never hard-deletes. */
export async function trashNote(drive: DriveClient, id: string): Promise<void> {
  await setTrashed(drive, id, true);
}

/** Move any file (e.g. a card image) to the Drive trash, or take it back out. */
export async function setTrashed(drive: DriveClient, id: string, trashed: boolean): Promise<void> {
  await drive.request(`${FILES}/${id}?fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed }),
  });
}

/**
 * A new note with its text, and the type and preview line that any save of
 * that text sets (imports, SPEC "Import from the device").
 */
export async function createNoteFromText(
  drive: DriveClient,
  folderId: string,
  title: string,
  text: string,
): Promise<Note> {
  const preview = documentPreview(text, title);
  return createNote(drive, folderId, title, text, {
    ...typeProperties(text),
    ...(preview ? { preview } : {}),
  });
}

/**
 * A new note made with its images (SPEC "Word import and export"): created
 * with the text without them, then each image uploaded with the new note as
 * its owner, then saved once with them in. An image that fails to upload is
 * left out and the note is kept. If that last save fails, the note stays as
 * it was created and its uploaded images go to the trash.
 *
 * `text` gives the text for the images' ids (null where one is left out);
 * `uploads` upload each image for an owner note id and resolve to its id.
 */
export async function createNoteWithImages(
  drive: DriveClient,
  folderId: string,
  title: string,
  text: (ids: (string | null)[]) => string,
  uploads: ((owner: string) => Promise<string>)[],
): Promise<{ note: Note; text: string; leftOut: number }> {
  const bare = text(uploads.map(() => null));
  const note = await createNoteFromText(drive, folderId, title, bare);
  if (uploads.length === 0) return { note, text: bare, leftOut: 0 };
  const ids: (string | null)[] = [];
  for (const upload of uploads) {
    try {
      ids.push(await upload(note.id));
    } catch (err) {
      console.warn("Couldn't upload an image:", err);
      ids.push(null);
    }
  }
  const uploaded = ids.filter((id): id is string => id !== null);
  if (uploaded.length === 0) return { note, text: bare, leftOut: uploads.length };
  const full = text(ids);
  try {
    const saved = await saveNote(drive, note.id, full, propertyChanges(note, full));
    return { note: { ...saved, folderId }, text: full, leftOut: uploads.length - uploaded.length };
  } catch (err) {
    console.warn("Couldn't save the note with its images:", err);
    await Promise.allSettled(uploaded.map((id) => setTrashed(drive, id, true)));
    return { note, text: bare, leftOut: uploads.length };
  }
}
