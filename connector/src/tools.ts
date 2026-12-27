/**
 * The connector's tools as plain functions over a `DriveClient`, so they are
 * tested against `drive/fakeDrive.ts`. No Cloudflare or MCP code.
 *
 * The worker only touches `Notes/`: it finds it and never creates, renames
 * or moves folders, and every id it is given is checked to be a note in a
 * category under `Notes/` first.
 */
import type { DriveClient } from '../../src/drive/client';
import { DriveError } from '../../src/drive/client';
import {
  createNote,
  DEFAULT_FOLDER_NAME,
  documentPreview,
  findRootFolder,
  FOLDER_MIME,
  getNote,
  getNoteVersion,
  listCategories,
  listNotesIn,
  noteKind,
  notePreview,
  NOTE_MIME,
  propertyChanges,
  readNote,
  saveNote,
  searchNoteText,
  typeProperties,
  type Category,
  type Note,
} from '../../src/drive/notes';
import {
  BOARD_MARKER,
  documentMarker,
  NEW_BOARD_TEXT,
  parseBoard,
  STORY_MARKER,
  type Board,
} from '../../src/editor/board';
import { NEW_STORY_TEXT, parseStory } from '../../src/editor/story';
import { isMarkdownFileName, titleFromFileName } from '../../src/drive/names';
import {
  addCard,
  addChapter,
  addTile,
  moveCardTo,
  moveTileTo,
  updateCard,
  updateTile,
} from './cards';
import { appendToNote, checkTask, replaceInNote, ToolError, type Edit } from './edits';

export { ToolError };

export const NO_NOTES_FOLDER =
  'There is no Notes folder in this Google Drive yet. Open the notes.md app once to create it.';
export const NOT_A_NOTE =
  'That id is not a note in notes.md (a markdown file in a category under Notes/).';

async function rootFolder(drive: DriveClient): Promise<string> {
  const root = await findRootFolder(drive);
  if (!root) throw new ToolError(NO_NOTES_FOLDER);
  return root;
}

export interface ListedNote {
  id: string;
  title: string;
  category: string;
  kind: 'note' | 'board' | 'story';
  modified: string;
  preview: string;
}

export interface NoteList {
  categories: string[];
  notes: ListedNote[];
}

function categoryNamed(all: Category[], name: string): Category {
  const wanted = name.trim().toLowerCase();
  const found = all.find((c) => c.name.toLowerCase() === wanted);
  if (!found) {
    throw new ToolError(
      `There is no category "${name}". Categories: ${all.map((c) => c.name).join(', ')}.`,
    );
  }
  return found;
}

function listed(note: Note, category: string): ListedNote {
  return {
    id: note.id,
    title: note.title,
    category,
    kind: noteKind(note),
    modified: note.modifiedTime,
    preview: notePreview(note),
  };
}

/** The categories to look in: all, or the one named (any case). */
async function categoriesFor(
  drive: DriveClient,
  category: string | undefined,
): Promise<Category[]> {
  const all = await listCategories(drive, await rootFolder(drive));
  return category?.trim() ? [categoryNamed(all, category)] : all;
}

async function notesIn(drive: DriveClient, categories: Category[]): Promise<ListedNote[]> {
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const notes = categories.length ? await listNotesIn(drive, [...names.keys()]) : [];
  return notes
    .filter((n) => names.has(n.folderId))
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
    .map((n) => listed(n, names.get(n.folderId)!));
}

/** Categories, then notes (newest first). With `category`, only that one, matched by name in any case. */
export async function listNotesTool(
  drive: DriveClient,
  args: { category?: string | undefined },
): Promise<NoteList> {
  const categories = await categoriesFor(drive, args.category);
  return { categories: categories.map((c) => c.name), notes: await notesIn(drive, categories) };
}

/** Notes whose text or title has every word of `query` (Drive full-text search), newest first. */
export async function searchNotesTool(
  drive: DriveClient,
  args: { query: string; category?: string | undefined },
): Promise<{ notes: ListedNote[] }> {
  if (!args.query.trim()) throw new ToolError('query is empty. Give words to search for.');
  const categories = await categoriesFor(drive, args.category);
  const [ids, notes] = await Promise.all([
    searchNoteText(
      drive,
      categories.map((c) => c.id),
      args.query,
    ),
    notesIn(drive, categories),
  ]);
  const found = new Set(ids);
  return { notes: notes.filter((n) => found.has(n.id)) };
}

interface FileMeta {
  id: string;
  name: string;
  mimeType?: string;
  parents?: string[];
  trashed?: boolean;
}

/**
 * The note's metadata, if `id` is a live markdown file directly in a category
 * under `Notes/`. Throws `ToolError(NOT_A_NOTE)` otherwise.
 */
export async function checkNote(
  drive: DriveClient,
  id: string,
): Promise<{ file: FileMeta; category: string }> {
  if (!/^[\w-]+$/.test(id)) throw new ToolError(NOT_A_NOTE);
  const root = await rootFolder(drive);
  let file: FileMeta;
  try {
    file = await drive.json<FileMeta>(
      `/drive/v3/files/${id}?fields=id,name,mimeType,parents,trashed`,
    );
  } catch (e) {
    if (e instanceof DriveError && (e.status === 404 || e.status === 400)) {
      throw new ToolError(NOT_A_NOTE);
    }
    throw e;
  }
  const markdown =
    file.mimeType === NOTE_MIME ||
    (isMarkdownFileName(file.name) && !file.mimeType?.startsWith('application/vnd.google-apps.'));
  if (file.trashed || file.mimeType === FOLDER_MIME || !markdown) throw new ToolError(NOT_A_NOTE);
  const categories = await listCategories(drive, root);
  const category = categories.find((c) => file.parents?.includes(c.id));
  if (!category) throw new ToolError(NOT_A_NOTE);
  return { file, category: category.name };
}

export interface CardSummary {
  title: string;
  due: string | null;
  tags: string[];
  tasks: { done: number; total: number };
}

export interface ColumnSummary {
  title: string;
  archive: boolean;
  cards: CardSummary[];
}

export interface ChapterSummary {
  /** Null for the leading group: the tiles before the first chapter. */
  title: string | null;
  tiles: { title: string; tag: string | null }[];
}

export interface ReadResult {
  id: string;
  title: string;
  category: string;
  kind: 'note' | 'board' | 'story';
  /** The note's markdown, exactly as stored. */
  text: string;
  columns?: ColumnSummary[];
  chapters?: ChapterSummary[];
}

function columnsOf(board: Board): ColumnSummary[] {
  return board.columns.map((c) => ({
    title: c.title,
    archive: c.archive,
    cards: c.cards.map((card) => ({
      title: card.title,
      due: card.meta.due,
      tags: card.tags,
      tasks: card.tasks,
    })),
  }));
}

function chaptersOf(story: Board): ChapterSummary[] {
  return story.columns
    .map((c, i) => ({
      title: i === 0 ? null : c.title,
      tiles: c.cards.map((tile) => ({ title: tile.title, tag: tile.tags[0] ?? null })),
    }))
    .filter((c, i) => i > 0 || c.tiles.length > 0);
}

/** A note's text, byte for byte; for a board its columns and cards, for a story its chapters and tiles. */
export async function readNoteTool(drive: DriveClient, args: { id: string }): Promise<ReadResult> {
  const { file, category } = await checkNote(drive, args.id);
  const text = await readNote(drive, file.id);
  // The text's marker decides, like the app.
  const kind = documentMarker(text) ?? 'note';
  const result: ReadResult = {
    id: file.id,
    title: titleFromFileName(file.name),
    category,
    kind,
    text,
  };
  if (kind === 'board') result.columns = columnsOf(parseBoard(text));
  if (kind === 'story') result.chapters = chaptersOf(parseStory(text));
  return result;
}

export interface WriteResult {
  id: string;
  title: string;
  kind: 'note' | 'board' | 'story';
  modified: string;
  /** What changed, in one line. */
  change: string;
}

export const NOTE_CHANGING = 'The note is changing right now; try again.';
const ATTEMPTS = 3;

/**
 * The one save loop of every write: the edit is applied to the note as it is
 * in Drive now; if its version moved between reading and saving, start over
 * from the new text. The file id, preview and type stay right (one request).
 */
async function editNote(
  drive: DriveClient,
  id: string,
  edit: (text: string) => Edit,
): Promise<WriteResult> {
  await checkNote(drive, id);
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const note = await getNote(drive, id);
    const text = await readNote(drive, id);
    const { text: next, change } = edit(text);
    const result = (n: Note): WriteResult => ({
      id: n.id,
      title: n.title,
      kind: documentMarker(next) ?? 'note',
      modified: n.modifiedTime,
      change,
    });
    if (next === text) return result(note);
    const now = await getNoteVersion(drive, id);
    if (now.version !== note.version) continue;
    return result(await saveNote(drive, id, next, propertyChanges(note, next)));
  }
  throw new ToolError(NOTE_CHANGING);
}

export function appendToNoteTool(
  drive: DriveClient,
  args: { id: string; text: string; heading?: string | undefined },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => appendToNote(text, args.text, args.heading));
}

export function replaceInNoteTool(
  drive: DriveClient,
  args: { id: string; old_text: string; new_text: string },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => replaceInNote(text, args.old_text, args.new_text));
}

export function checkTaskTool(
  drive: DriveClient,
  args: { id: string; task: string; done: boolean },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => checkTask(text, args.task, args.done));
}

type Placed = { position?: 'top' | 'bottom' | undefined; after?: string | undefined };

export function addCardTool(
  drive: DriveClient,
  args: {
    id: string;
    column: string;
    title: string;
    body?: string | undefined;
    tag?: string | undefined;
    due?: string | undefined;
  } & Placed,
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => addCard(text, args));
}

export function moveCardTool(
  drive: DriveClient,
  args: { id: string; card: string; column?: string | undefined; to_column: string } & Placed,
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => moveCardTo(text, args));
}

export function updateCardTool(
  drive: DriveClient,
  args: {
    id: string;
    card: string;
    column?: string | undefined;
    new_title?: string | undefined;
    tag?: string | undefined;
    due?: string | undefined;
  },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => updateCard(text, args));
}

export function addTileTool(
  drive: DriveClient,
  args: {
    id: string;
    chapter?: string | undefined;
    title?: string | undefined;
    body?: string | undefined;
    tag?: string | undefined;
  } & Placed,
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => addTile(text, args));
}

export function moveTileTool(
  drive: DriveClient,
  args: {
    id: string;
    tile?: string | undefined;
    chapter?: string | undefined;
    tile_position?: number | undefined;
    to_chapter: string;
  } & Placed,
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => moveTileTo(text, args));
}

export function updateTileTool(
  drive: DriveClient,
  args: {
    id: string;
    tile?: string | undefined;
    chapter?: string | undefined;
    position?: number | undefined;
    new_title?: string | undefined;
    tag?: string | undefined;
  },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => updateTile(text, args));
}

export function addChapterTool(
  drive: DriveClient,
  args: { id: string; title: string; after?: string | undefined },
): Promise<WriteResult> {
  return editNote(drive, args.id, (text) => addChapter(text, args));
}

const MARKERS = { board: BOARD_MARKER, story: STORY_MARKER } as const;
const NEW_TEXT = { board: NEW_BOARD_TEXT, story: NEW_STORY_TEXT } as const;

/** A note, board or story in an existing category (General by default), named like the app does. */
export async function createNoteTool(
  drive: DriveClient,
  args: {
    title: string;
    category?: string | undefined;
    kind?: 'note' | 'board' | 'story' | undefined;
    text?: string | undefined;
  },
): Promise<ListedNote> {
  const given = args.text ?? '';
  const marked = documentMarker(given);
  const kind = args.kind ?? marked ?? 'note';
  if (marked && marked !== kind) {
    throw new ToolError(`text starts with the ${marked} marker, but kind is ${kind}.`);
  }
  let text = given;
  if (kind !== 'note' && !marked) {
    const eol = given.includes('\r\n') ? '\r\n' : '\n';
    text = given.trim() ? `${MARKERS[kind]}${eol}${eol}${given}` : NEW_TEXT[kind];
  }
  const all = await listCategories(drive, await rootFolder(drive));
  const category = categoryNamed(all, args.category?.trim() || DEFAULT_FOLDER_NAME);
  const preview = documentPreview(text, args.title.trim());
  const note = await createNote(drive, category.id, args.title, text, {
    ...typeProperties(text),
    ...(preview ? { preview } : {}),
  });
  return listed(note, category.name);
}
