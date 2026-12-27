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
  findRootFolder,
  FOLDER_MIME,
  listCategoriesAndNotes,
  listCategories,
  noteKind,
  notePreview,
  NOTE_MIME,
  readNote,
} from '../../src/drive/notes';
import { documentMarker, parseBoard, type Board } from '../../src/editor/board';
import { parseStory } from '../../src/editor/story';
import { isMarkdownFileName, titleFromFileName } from '../../src/drive/names';

/** A refusal Claude should read and act on, not a crash. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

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

/** Categories, then notes (newest first). With `category`, only that one, matched by name in any case. */
export async function listNotesTool(
  drive: DriveClient,
  args: { category?: string | undefined },
): Promise<NoteList> {
  const root = await rootFolder(drive);
  const all = await listCategoriesAndNotes(drive, root);
  const names = new Map(all.categories.map((c) => [c.id, c.name]));
  let categories = all.categories;
  const wanted = args.category?.trim().toLowerCase();
  if (wanted) {
    categories = categories.filter((c) => c.name.toLowerCase() === wanted);
    if (!categories.length) {
      throw new ToolError(
        `There is no category "${args.category}". Categories: ${all.categories.map((c) => c.name).join(', ')}.`,
      );
    }
  }
  const ids = new Set(categories.map((c) => c.id));
  const notes = all.notes
    .filter((n) => ids.has(n.folderId))
    .sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime))
    .map((n) => ({
      id: n.id,
      title: n.title,
      category: names.get(n.folderId) ?? '',
      kind: noteKind(n),
      modified: n.modifiedTime,
      preview: notePreview(n),
    }));
  return { categories: categories.map((c) => c.name), notes };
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
