/**
 * Stories (SPEC "Story"): a stack of tiles split into chapters. A story has
 * the shape of a board (`board.ts`), so it is parsed and edited by the same
 * code: `#` headings are chapters, `##` headings are tiles, and tiles before
 * the first chapter form the leading group, `columns[0]`. A bare `##` line is
 * a tile with no title.
 *
 * Like `board.ts`, everything works on the plain text and touches only the
 * lines it is about. No DOM or Svelte code.
 */
import {
  cleanTitle,
  firstTagSpan,
  metaLineSpan,
  removeCard,
  documentMarker,
  moveColumn,
  parseBoard,
  STORY_MARKER,
  type Board,
  type CardRef,
} from './board';
import { TAG_WORD } from './tags';

export { STORY_MARKER };

/** A new story: the marker and one empty tile (the story's title is the note title). */
export const NEW_STORY_TEXT = `${STORY_MARKER}\n\n##\n`;

/** Is this note a story? The marker must be the first line. */
export function isStory(text: string): boolean {
  return documentMarker(text) === 'story';
}

/** The story's chapters, `columns[0]` being the leading group. Only for text that `isStory`. */
export function parseStory(text: string): Board {
  return parseBoard(text);
}

/**
 * Where something new goes in chapter `column`: after its tile `after`, or,
 * with `after` -1, before its first tile (after the heading and intro).
 */
function insertAt(board: Board, column: number, after: number): number | null {
  const chapter = board.columns[column];
  if (!chapter || after < -1 || after >= chapter.cards.length) return null;
  if (after >= 0) return chapter.cards[after]!.block.to;
  return chapter.cards[0]?.block.from ?? chapter.block.to;
}

/** Whole lines at `at` (a line start), with a blank line on each side where text continues. */
function insertLines(text: string, at: number, line: string): string {
  const before = text.slice(0, at);
  const after = text.slice(at);
  let lead = '';
  if (before.length > 0) {
    if (!before.endsWith('\n')) lead = '\n\n';
    else if (!/(^|\n)[ \t]*\n$/.test(before)) lead = '\n';
  }
  const tail = after.length === 0 || /^[ \t]*\n/.test(after) ? '\n' : '\n\n';
  return before + lead + line + tail + after;
}

/**
 * Add a tile in chapter `column` after its tile `after` (-1: first in the
 * chapter). With no title it is a bare `##` line. Returns the new text and
 * where the tile is; the text is unchanged (and `tile.card` -1) for a place
 * that doesn't exist.
 */
export function insertTile(
  text: string,
  column: number,
  after: number,
  title = '',
): { text: string; tile: CardRef } {
  const at = insertAt(parseBoard(text), column, after);
  if (at === null) return { text, tile: { column, card: -1 } };
  const clean = cleanTitle(title);
  return {
    text: insertLines(text, at, clean ? `## ${clean}` : '##'),
    tile: { column, card: after + 1 },
  };
}

/**
 * Start a chapter after tile `after` of chapter `column` (-1: before its
 * first tile). The tiles that followed there in that chapter now belong to
 * the new one. Returns the new text and the chapter's index (-1 and the text
 * unchanged for a place that doesn't exist).
 */
export function insertChapter(
  text: string,
  column: number,
  after: number,
  title = 'Untitled',
): { text: string; chapter: number } {
  const at = insertAt(parseBoard(text), column, after);
  if (at === null) return { text, chapter: -1 };
  return {
    text: insertLines(text, at, `# ${cleanTitle(title) || 'Untitled'}`),
    chapter: column + 1,
  };
}

/** Change a tile's title; an empty one leaves a bare `##` line (a tile with no title). */
export function renameTile(text: string, ref: CardRef, title: string): string {
  const tile = parseBoard(text).columns[ref.column]?.cards[ref.card];
  if (!tile) return text;
  const line = text.slice(tile.heading.from, tile.heading.to);
  const indent = /^ */.exec(line)![0];
  const clean = cleanTitle(title);
  return (
    text.slice(0, tile.heading.from) +
    (clean ? `${indent}## ${clean}` : `${indent}##`) +
    text.slice(tile.heading.to)
  );
}

/** Change a chapter's title (any name; stories have no Archive). Unchanged when empty. */
export function renameChapter(text: string, column: number, title: string): string {
  const chapter = parseBoard(text).columns[column];
  const clean = cleanTitle(title);
  if (column < 1 || !chapter || !clean) return text;
  const line = text.slice(chapter.heading.from, chapter.heading.to);
  const prefix = /^ {0,3}#[ \t]+/.exec(line)?.[0] ?? '# ';
  return text.slice(0, chapter.heading.from) + prefix + clean + text.slice(chapter.heading.to);
}

/** Delete a tile: its lines leave the file (the app offers Undo). */
export function deleteTile(text: string, ref: CardRef): string {
  return removeCard(text, ref);
}

/**
 * Move a chapter (heading, intro and tiles) to before the chapter now at `to`
 * (or to the end). The leading group has no heading, so it stays first.
 */
export function moveChapter(text: string, from: number, to: number): string {
  if (from < 1 || to < 1) return text;
  return moveColumn(text, from, to);
}

/**
 * Delete a chapter's heading. Its tiles (and any text under the heading) stay
 * where they are, so they join the chapter before it, or the leading group.
 */
export function deleteChapter(text: string, column: number): string {
  const chapter = parseBoard(text).columns[column];
  if (column < 1 || !chapter) return text;
  const { from } = chapter.heading;
  const lineEnd = text.indexOf('\n', chapter.heading.to);
  let to = lineEnd === -1 ? text.length : lineEnd + 1;
  // One blank line after the heading goes with it, if one is left before it.
  const blankBefore = from === 0 || /(^|\n)[ \t]*\n$/.test(text.slice(0, from));
  const blankAfter = /^[ \t]*\n/.exec(text.slice(to));
  if (blankBefore && blankAfter) to += blankAfter[0].length;
  // The last line: no blank lines left hanging at the end.
  if (to >= text.length) return text.slice(0, from).replace(/\n(?:[ \t]*\n)+$/, '\n');
  return text.slice(0, from) + text.slice(to);
}

/**
 * A tile's color is its first tag's color. Make `tag` (without `#`) the
 * tile's first tag: it replaces the tag that is first now, or, on a tile
 * with no tag, goes at the start of its metadata line, or on a line of its
 * own before the body. Only that tag's text changes.
 */
export function setTileTag(text: string, ref: CardRef, tag: string): string {
  const tile = parseBoard(text).columns[ref.column]?.cards[ref.card];
  const clean = tag.trim().replace(/^#/, '');
  if (!tile || !TAG_WORD.test(`#${clean}`)) return text;
  if (tile.tags[0]?.toLowerCase() === clean.toLowerCase()) return text;
  const first = firstTagSpan(text, tile);
  if (first) return text.slice(0, first.from) + `#${clean}` + text.slice(first.to);
  const { from, to } = tile.body;
  const meta = metaLineSpan(text.slice(from, to));
  if (meta) return text.slice(0, from + meta.from) + `#${clean} ` + text.slice(from + meta.from);
  if (from === to) {
    // An empty body: the tag right after the heading line.
    const lineEnd = text.indexOf('\n', tile.heading.to);
    if (lineEnd === -1) return `${text}\n#${clean}\n`;
    return text.slice(0, lineEnd + 1) + `#${clean}\n` + text.slice(lineEnd + 1);
  }
  return text.slice(0, from) + `#${clean}\n\n` + text.slice(from);
}
