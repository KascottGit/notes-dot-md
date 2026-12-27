/**
 * Board and story edits for the connector (docs/spec/claude.md "Tools"):
 * cards and tiles found by title, then changed with `editor/board.ts` and
 * `editor/story.ts`, so only their lines change. Pure functions, no Drive.
 */
import {
  addCard as addBoardCard,
  archiveCard,
  cleanTitle,
  documentMarker,
  headingFixes,
  moveCard,
  parseBoard,
  renameCard,
  replaceBody,
  setCardTag,
  setDueDate,
  type Board,
  type CardRef,
} from '../../src/editor/board';
import { insertChapter, insertTile, renameTile } from '../../src/editor/story';
import { TAG_WORD } from '../../src/editor/tags';
import { applyFixes, ToolError, type Edit } from './edits';

type Kind = 'board' | 'story';
type Place = { position?: 'top' | 'bottom' | undefined; after?: string | undefined };

const READ_AGAIN = 'Nothing was saved. Read the note again and retry.';
const WORDS = {
  board: { item: 'card', group: 'column', tools: 'card tools' },
  story: { item: 'tile', group: 'chapter', tools: 'tile tools' },
} as const;

/** Refuses a note that is not a `kind`, then edits it with `\n` line endings if all of its are `\r\n`. */
function edit(note: string, kind: Kind, fn: (text: string) => Edit): Edit {
  const actual = documentMarker(note);
  if (actual !== kind) {
    const other = actual ? `This note is a ${actual}; use the ${WORDS[actual].tools}.` : '';
    throw new ToolError(other || `This note is not a ${kind}. Use replace_in_note to edit it.`);
  }
  const crlf = note.includes('\r\n') && !/(?<!\r)\n/.test(note);
  if (!crlf) return fn(note);
  const result = fn(note.replace(/\r\n/g, '\n'));
  return { ...result, text: result.text.replace(/\n/g, '\r\n') };
}

function lf(s: string): string {
  return s.replace(/\r\n?/g, '\n');
}

function same(a: string, b: string): boolean {
  return cleanTitle(a).toLowerCase() === cleanTitle(b).toLowerCase();
}

function groupName(board: Board, kind: Kind, column: number): string {
  return kind === 'story' && column === 0
    ? 'the leading group'
    : `"${board.columns[column]!.title}"`;
}

function isArchiveName(name: string): boolean {
  return same(name, 'Archive');
}

/** A column or chapter by title (any case). In a story, `""` is the leading group. */
function findGroup(board: Board, kind: Kind, name: string): number {
  const { group } = WORDS[kind];
  if (kind === 'story' && !cleanTitle(name)) return 0;
  if (!cleanTitle(name)) throw new ToolError(`${group} is empty. Give its title.`);
  const matches = board.columns.flatMap((c, i) =>
    (kind === 'board' || i > 0) && same(c.title, name) ? [i] : [],
  );
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1) {
    throw new ToolError(
      `There are ${matches.length} ${group}s "${cleanTitle(name)}". ${READ_AGAIN}`,
    );
  }
  const names = board.columns
    .filter((c, i) => !c.archive && (kind === 'board' || i > 0))
    .map((c) => `"${c.title}"`);
  throw new ToolError(
    `There is no ${group} "${cleanTitle(name)}". ${group[0]!.toUpperCase()}${group.slice(1)}s: ${names.join(', ') || 'none'}${kind === 'story' ? ' (and "" for the tiles before the first chapter)' : ''}. ${READ_AGAIN}`,
  );
}

/** The one card or tile named `title` (in `group`, if given); an untitled tile by `position` in its chapter. */
function findItem(
  board: Board,
  kind: Kind,
  title: string | undefined,
  group: string | undefined,
  position?: number,
): CardRef {
  const { item, group: groupWord } = WORDS[kind];
  if (!cleanTitle(title ?? '')) {
    if (kind === 'board' || position === undefined) {
      throw new ToolError(
        kind === 'board'
          ? 'card is empty. Give the card title.'
          : 'tile is empty. Give the tile title, or for a tile with no title its chapter and position.',
      );
    }
    if (group === undefined) {
      throw new ToolError(
        'Give the chapter of the tile with no title ("" for the tiles before the first chapter).',
      );
    }
    const column = findGroup(board, kind, group);
    const tile = board.columns[column]!.cards[position - 1];
    const where = groupName(board, kind, column);
    if (!tile) {
      throw new ToolError(`There is no tile at position ${position} in ${where}. ${READ_AGAIN}`);
    }
    if (tile.title) {
      throw new ToolError(
        `The tile at position ${position} in ${where} has a title now, "${tile.title}". ${READ_AGAIN}`,
      );
    }
    return { column, card: position - 1 };
  }
  const name = cleanTitle(title!);
  const scoped = group !== undefined;
  const columns = scoped ? [findGroup(board, kind, group)] : board.columns.map((_, i) => i);
  if (scoped && board.columns[columns[0]!]!.archive) {
    throw new ToolError('Archived cards cannot be changed with this connector.');
  }
  const matches: CardRef[] = [];
  let archived = false;
  for (const column of columns) {
    board.columns[column]!.cards.forEach((card, i) => {
      if (!same(card.title, name)) return;
      if (board.columns[column]!.archive) archived = true;
      else matches.push({ column, card: i });
    });
  }
  const inGroup = scoped ? ` in ${groupName(board, kind, columns[0]!)}` : '';
  if (!matches.length) {
    if (archived)
      throw new ToolError(
        `The card "${name}" is archived; archived cards cannot be changed with this connector.`,
      );
    throw new ToolError(`There is no ${item} "${name}"${inGroup}. ${READ_AGAIN}`);
  }
  if (matches.length > 1) {
    const where = [...new Set(matches.map((m) => groupName(board, kind, m.column)))];
    const hint = !scoped && where.length > 1 ? `Give the ${groupWord} to say which. ` : '';
    throw new ToolError(
      `There are ${matches.length} ${item}s "${name}"${inGroup || `, in ${where.join(', ')}`}. ${hint}${READ_AGAIN}`,
    );
  }
  return matches[0]!;
}

/** Where an item goes among the other items of `column`, and how to say so. */
function place(
  board: Board,
  kind: Kind,
  column: number,
  moving: CardRef | null,
  { position, after }: Place,
): { index: number; words: string } {
  const others = board.columns[column]!.cards.filter(
    (_, i) => !(moving && moving.column === column && moving.card === i),
  );
  if (after !== undefined && position !== undefined) {
    throw new ToolError('Give position or after, not both.');
  }
  if (after !== undefined) {
    const matches = others.flatMap((c, i) =>
      cleanTitle(after) && same(c.title, after) ? [i] : [],
    );
    const where = groupName(board, kind, column);
    if (matches.length !== 1) {
      const what = matches.length
        ? `There are ${matches.length} ${WORDS[kind].item}s`
        : `There is no ${WORDS[kind].item}`;
      throw new ToolError(`${what} "${cleanTitle(after)}" in ${where} to go after. ${READ_AGAIN}`);
    }
    return { index: matches[0]! + 1, words: `after "${others[matches[0]!]!.title}"` };
  }
  if (position === 'top') return { index: 0, words: 'at the top' };
  return { index: others.length, words: 'at the end' };
}

/** A body as the card editor saves it: `\n` lines, `#` / `##` lines two levels deeper. */
function cleanBody(body: string): string {
  const text = lf(body);
  return applyFixes(text, headingFixes(text, 'pasted'));
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function checkDue(due: string): string | null {
  const date = due.trim();
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const real = new Date(Date.UTC(y!, m! - 1, d!));
  if (
    !DATE.test(date) ||
    real.getUTCFullYear() !== y ||
    real.getUTCMonth() !== m! - 1 ||
    real.getUTCDate() !== d
  ) {
    throw new ToolError(`due must be a date as YYYY-MM-DD (or "" to remove it), not "${due}".`);
  }
  return date;
}

function checkTag(tag: string): string {
  const clean = tag.trim().replace(/^#/, '');
  if (!TAG_WORD.test(`#${clean}`)) {
    throw new ToolError(`"${tag}" is not a tag. A tag is one word, like work or to-do.`);
  }
  return clean;
}

function bodyOf(text: string, ref: CardRef): string {
  const card = parseBoard(text).columns[ref.column]!.cards[ref.card]!;
  return text.slice(card.body.from, card.body.to);
}

function setBody(text: string, ref: CardRef, body: string): string {
  const card = parseBoard(text).columns[ref.column]!.cards[ref.card]!;
  const next = replaceBody(text, card.body, body);
  // replaceBody drops the file's last line break when the body is the last thing in it.
  return text.endsWith('\n') && !next.endsWith('\n') ? `${next}\n` : next;
}

/** Tag, body and due date of a new card or tile at `ref`. */
function fill(
  text: string,
  ref: CardRef,
  args: { body?: string | undefined; tag?: string | undefined; due?: string | undefined },
): string {
  let next = text;
  if (args.tag !== undefined && args.tag.trim()) next = setCardTag(next, ref, checkTag(args.tag));
  let body = args.body === undefined ? '' : cleanBody(args.body);
  const due = args.due === undefined ? null : checkDue(args.due);
  if (due) body = setDueDate(body, due);
  return body.trim() ? setBody(next, ref, body) : next;
}

function titleAt(text: string, ref: CardRef): string {
  return parseBoard(text).columns[ref.column]!.cards[ref.card]!.title;
}

// ---------------------------------------------------------------- Boards

export function addCard(
  note: string,
  args: {
    column: string;
    title: string;
    body?: string | undefined;
    tag?: string | undefined;
    due?: string | undefined;
  } & Place,
): Edit {
  return edit(note, 'board', (text) => {
    const title = cleanTitle(args.title);
    if (!title) throw new ToolError('title is empty. Give the card a title.');
    if (isArchiveName(args.column)) {
      throw new ToolError('Cards cannot be added to Archive. Add it to another column.');
    }
    const board = parseBoard(text);
    const column = findGroup(board, 'board', args.column);
    const { index, words } = place(board, 'board', column, null, args);
    const added = addBoardCard(text, column, title);
    let next = fill(added.text, added.card, args);
    next = moveCard(next, added.card, { column, card: index });
    return {
      text: next,
      change: `Added: ${title} → ${board.columns[column]!.title}, ${words}`,
    };
  });
}

export function moveCardTo(
  note: string,
  args: { card: string; column?: string | undefined; to_column: string } & Place,
): Edit {
  return edit(note, 'board', (text) => {
    const board = parseBoard(text);
    const ref = findItem(board, 'board', args.card, args.column);
    const title = board.columns[ref.column]!.cards[ref.card]!.title;
    if (isArchiveName(args.to_column)) {
      if (args.position !== undefined || args.after !== undefined) {
        throw new ToolError(
          'Archived cards go at the end of Archive; leave out position and after.',
        );
      }
      return { text: archiveCard(text, ref), change: `Archived: ${title}` };
    }
    const column = findGroup(board, 'board', args.to_column);
    const { index, words } = place(board, 'board', column, ref, args);
    const next = moveCard(text, ref, { column, card: index });
    const to = board.columns[column]!.title;
    return {
      text: next,
      change: next === text ? `Already there: ${title}` : `Moved: ${title} → ${to}, ${words}`,
    };
  });
}

export function updateCard(
  note: string,
  args: {
    card: string;
    column?: string | undefined;
    new_title?: string | undefined;
    tag?: string | undefined;
    due?: string | undefined;
  },
): Edit {
  return edit(note, 'board', (text) => {
    const ref = findItem(parseBoard(text), 'board', args.card, args.column);
    const was = titleAt(text, ref);
    const changes: string[] = [];
    let next = text;
    if (args.new_title !== undefined) {
      const title = cleanTitle(args.new_title);
      if (!title) throw new ToolError('new_title is empty. Give the new title.');
      next = renameCard(next, ref, title);
      changes.push(`renamed to "${title}"`);
    }
    if (args.tag !== undefined) {
      const tag = checkTag(args.tag);
      next = setCardTag(next, ref, tag);
      changes.push(`tag #${tag}`);
    }
    if (args.due !== undefined) {
      const due = checkDue(args.due);
      next = setBody(next, ref, setDueDate(bodyOf(next, ref), due));
      changes.push(due ? `due ${due}` : 'no due date');
    }
    if (!changes.length) throw new ToolError('Nothing to change: give new_title, tag or due.');
    return { text: next, change: `Updated: ${was}, ${changes.join(', ')}` };
  });
}

// ---------------------------------------------------------------- Stories

function tileName(title: string): string {
  return title || '(no title)';
}

export function addTile(
  note: string,
  args: {
    chapter?: string | undefined;
    title?: string | undefined;
    body?: string | undefined;
    tag?: string | undefined;
  } & Place,
): Edit {
  return edit(note, 'story', (text) => {
    const board = parseBoard(text);
    const column = findGroup(board, 'story', args.chapter ?? '');
    const { index, words } = place(board, 'story', column, null, args);
    const title = cleanTitle(args.title ?? '');
    const added = insertTile(text, column, index - 1, title);
    const next = fill(added.text, added.tile, args);
    return {
      text: next,
      change: `Added: ${tileName(title)} → ${groupName(board, 'story', column)}, ${words}`,
    };
  });
}

export function moveTileTo(
  note: string,
  args: {
    tile?: string | undefined;
    chapter?: string | undefined;
    tile_position?: number | undefined;
    to_chapter: string;
  } & Place,
): Edit {
  return edit(note, 'story', (text) => {
    const board = parseBoard(text);
    const ref = findItem(board, 'story', args.tile, args.chapter, args.tile_position);
    const title = board.columns[ref.column]!.cards[ref.card]!.title;
    const column = findGroup(board, 'story', args.to_chapter);
    const { index, words } = place(board, 'story', column, ref, args);
    const next = moveCard(text, ref, { column, card: index });
    const to = groupName(board, 'story', column);
    return {
      text: next,
      change:
        next === text
          ? `Already there: ${tileName(title)}`
          : `Moved: ${tileName(title)} → ${to}, ${words}`,
    };
  });
}

export function updateTile(
  note: string,
  args: {
    tile?: string | undefined;
    chapter?: string | undefined;
    position?: number | undefined;
    new_title?: string | undefined;
    tag?: string | undefined;
  },
): Edit {
  return edit(note, 'story', (text) => {
    const ref = findItem(parseBoard(text), 'story', args.tile, args.chapter, args.position);
    const was = titleAt(text, ref);
    const changes: string[] = [];
    let next = text;
    if (args.new_title !== undefined) {
      const title = cleanTitle(args.new_title);
      next = renameTile(next, ref, title);
      changes.push(title ? `renamed to "${title}"` : 'title removed');
    }
    if (args.tag !== undefined) {
      const tag = checkTag(args.tag);
      next = setCardTag(next, ref, tag);
      changes.push(`tag #${tag}`);
    }
    if (!changes.length) throw new ToolError('Nothing to change: give new_title or tag.');
    return { text: next, change: `Updated: ${tileName(was)}, ${changes.join(', ')}` };
  });
}

export function addChapter(
  note: string,
  args: { title: string; after?: string | undefined },
): Edit {
  return edit(note, 'story', (text) => {
    const title = cleanTitle(args.title);
    if (!title) throw new ToolError('title is empty. Give the chapter a title.');
    const board = parseBoard(text);
    let ref: CardRef;
    let words = 'at the end';
    if (args.after !== undefined) {
      ref = findItem(board, 'story', args.after, undefined);
      words = `after "${titleAt(text, ref)}"`;
    } else {
      const column = board.columns.length - 1;
      ref = { column, card: board.columns[column]!.cards.length - 1 };
    }
    const next = insertChapter(text, ref.column, ref.card, title).text;
    return { text: next, change: `Added chapter: ${title}, ${words}` };
  });
}
