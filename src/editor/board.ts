/**
 * Task boards (SPEC "Task board"). A board is a note whose first
 * line is the board marker. `# ` headings are columns, `## ` headings are
 * cards, and everything under a card heading is the card's markdown body.
 *
 * Everything here works on the plain text and returns new text. Edits only
 * touch the lines they are about, so the rest of the file stays exactly as it
 * was. No DOM or Svelte code, so the board view, tests and tools can share it.
 */
import { findTags, TAG_WORD } from './tags';

export const BOARD_MARKER = '<!-- notes.md:board -->';
/** A story (SPEC "Story") has the same shape as a board; `story.ts` builds on this module. */
export const STORY_MARKER = '<!-- notes.md:story -->';
export const ARCHIVE_TITLE = 'Archive';
export const NEW_BOARD_TEXT = `${BOARD_MARKER}\n\n# Todo\n\n# Ongoing\n\n# Done\n`;

/** Character offsets into the text, `to` exclusive. */
export interface Span {
  from: number;
  to: number;
}

export interface CardMeta {
  tags: string[];
  /** YYYY-MM-DD, or null. */
  due: string | null;
}

export interface BoardCard {
  title: string;
  /** The heading line, without its line break. */
  heading: Span;
  /** The body without trailing blank lines (empty span right after the heading if none). */
  body: Span;
  /** Heading line up to the next column or card heading (or the end). */
  block: Span;
  meta: CardMeta;
  tasks: { done: number; total: number };
  /** Every `#tag` in the title and body (not in code), without the `#`, as first written. */
  tags: string[];
  /** Images on the card's image board, in order (the image lines at the end of its body). */
  attachments: Attachment[];
}

/** An image attached to a card: a Drive file, as an image line at the end of the card body. */
export interface Attachment {
  /** The Drive file id. */
  id: string;
  alt: string;
}

export interface BoardColumn {
  title: string;
  heading: Span;
  /** Text between the column heading and its first card. */
  intro: Span;
  block: Span;
  cards: BoardCard[];
  /** The hidden `# Archive` column. */
  archive: boolean;
}

/**
 * A board, or a story. In a story, `columns[0]` is always the leading group:
 * the tiles before the first chapter, with no heading (an empty `heading` span
 * where its tiles start) and no intro; the other columns are its chapters.
 */
export interface Board {
  /** Text between the marker line and the first column (in a story, the first heading). */
  intro: Span;
  columns: BoardColumn[];
}

/** The document type its first line marks, if any. */
export function documentMarker(text: string): 'board' | 'story' | null {
  const first = (text.replace(/^\uFEFF/, '').split('\n', 1)[0] ?? '').trim();
  return first === BOARD_MARKER ? 'board' : first === STORY_MARKER ? 'story' : null;
}

/** Is this note a board? The marker must be the first line. */
export function isBoard(text: string): boolean {
  return documentMarker(text) === 'board';
}

interface Line {
  from: number;
  /** End of the line's text, before its line break. */
  to: number;
  text: string;
}

function splitLines(text: string, offset = 0): Line[] {
  const lines: Line[] = [];
  let from = 0;
  for (;;) {
    const end = text.indexOf('\n', from);
    const to = end === -1 ? text.length : end;
    lines.push({ from: offset + from, to: offset + to, text: text.slice(from, to) });
    if (end === -1) return lines;
    from = end + 1;
  }
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Which lines are inside fenced code (including the fence lines), the way
 * CommonMark sees it: an unclosed fence runs to the end of the text. Also
 * returns the fence left open at the end, if any.
 */
function scanCode(lines: readonly Line[]): { inCode: boolean[]; open: string | null } {
  const inCode: boolean[] = [];
  let open: string | null = null;
  for (const line of lines) {
    const fence = FENCE.exec(line.text)?.[1];
    if (open) {
      inCode.push(true);
      // A closing fence: same character, at least as long, nothing after it.
      if (
        fence &&
        fence[0] === open[0] &&
        fence.length >= open.length &&
        line.text.trim() === fence
      ) {
        open = null;
      }
    } else if (
      fence &&
      !(fence[0] === '`' && line.text.slice(line.text.indexOf(fence) + fence.length).includes('`'))
    ) {
      inCode.push(true);
      open = fence;
    } else {
      inCode.push(false);
    }
  }
  return { inCode, open };
}

const codeLines = (lines: readonly Line[]) => scanCode(lines).inCode;

/** The fence a text leaves open at its end, e.g. "```", or null. */
export function openFence(text: string): string | null {
  return scanCode(splitLines(text)).open;
}

/**
 * A column (`# `) or card (`## `) heading. A space must follow the hashes, so
 * typing `#tag` at the start of a line is not a heading.
 */
const BOARD_HEADING = /^ {0,3}(#{1,2})[ \t]/;
/** In a story, a bare `##` line is also a tile: one with no title. */
const UNTITLED_TILE = /^ {0,3}##[ \t]*$/;

function headingLevel(line: string, story: boolean): 1 | 2 | 0 {
  const m = BOARD_HEADING.exec(line);
  if (m) return m[1]!.length as 1 | 2;
  return story && UNTITLED_TILE.test(line) ? 2 : 0;
}

/** Heading text without the hashes and an optional closing `##` sequence. */
function headingText(line: string): string {
  return line
    .replace(/^ {0,3}#{1,2}[ \t]+/, '')
    .replace(/[ \t]+#+[ \t]*$/, '')
    .replace(/^#+[ \t]*$/, '')
    .trim();
}

const isBlank = (line: Line) => line.text.trim() === '';

/** From the line after `lines[start]` to the end of the last non-blank line before `end`. */
function contentSpan(lines: readonly Line[], start: number, end: number, textEnd: number): Span {
  const from = start + 1 < lines.length ? lines[start + 1]!.from : textEnd;
  let last = end - 1;
  while (last > start && isBlank(lines[last]!)) last--;
  return { from, to: last > start ? lines[last]!.to : from };
}

/**
 * Columns and cards of a board. A story (its marker on the first line) parses
 * the same way, with three differences: cards before the first `#` heading form
 * the leading group (`columns[0]`, always there), a bare `##` line is a card
 * with no title, and no column is the Archive.
 */
export function parseBoard(text: string): Board {
  const marker = documentMarker(text);
  const story = marker === 'story';
  const lines = splitLines(text);
  const inCode = codeLines(lines);
  const headings: { index: number; level: 1 | 2 }[] = [];
  lines.forEach((line, i) => {
    if (i === 0 && marker) return;
    const level = inCode[i] ? 0 : headingLevel(line.text, story);
    if (level) headings.push({ index: i, level });
  });

  const lineStart = (i: number) => (i < lines.length ? lines[i]!.from : text.length);
  const firstColumn = headings.findIndex((h) => h.level === 1);
  // A story's leading group starts at its first heading of either level.
  const first = story ? (headings.length ? 0 : -1) : firstColumn;
  const introStart = marker ? 0 : -1;
  const introEnd = first === -1 ? lines.length : headings[first]!.index;
  const intro = contentSpan(lines, introStart, introEnd, text.length);

  const columns: BoardColumn[] = [];
  if (story) {
    const at = lineStart(introEnd);
    const end = firstColumn === -1 ? lines.length : headings[firstColumn]!.index;
    columns.push({
      title: '',
      heading: { from: at, to: at },
      intro: { from: at, to: at },
      block: { from: at, to: lineStart(end) },
      cards: [],
      archive: false,
    });
  }
  for (let h = Math.max(first, 0); first !== -1 && h < headings.length; h++) {
    const head = headings[h]!;
    const line = lines[head.index]!;
    // Where this heading's section ends: the next heading of any level.
    const next = h + 1 < headings.length ? headings[h + 1]!.index : lines.length;
    if (head.level === 1) {
      const title = headingText(line.text);
      let columnEnd = lines.length;
      for (let k = h + 1; k < headings.length; k++) {
        if (headings[k]!.level === 1) {
          columnEnd = headings[k]!.index;
          break;
        }
      }
      columns.push({
        title,
        heading: { from: line.from, to: line.to },
        intro: contentSpan(lines, head.index, next, text.length),
        block: { from: line.from, to: lineStart(columnEnd) },
        cards: [],
        archive: !story && title.toLowerCase() === ARCHIVE_TITLE.toLowerCase(),
      });
    } else {
      const body = contentSpan(lines, head.index, next, text.length);
      const bodyText = text.slice(body.from, body.to);
      const title = headingText(line.text);
      const tagLines = [title];
      for (let k = head.index + 1; k < next; k++) if (!inCode[k]) tagLines.push(lines[k]!.text);
      columns.at(-1)!.cards.push({
        title,
        heading: { from: line.from, to: line.to },
        body,
        block: { from: line.from, to: lineStart(next) },
        meta: parseMeta(bodyText),
        tasks: countTasks(bodyText),
        tags: uniqueTags(tagLines),
        attachments: splitAttachments(bodyText).attachments,
      });
    }
  }
  return { intro, columns };
}

/**
 * The tags a whole note or board uses, without `#`, each once (any case),
 * most used first. Not in fenced or inline code.
 */
export function documentTags(text: string): string[] {
  const lines = splitLines(text);
  const inCode = codeLines(lines);
  const counts = new Map<string, { tag: string; count: number; first: number }>();
  lines.forEach((line, i) => {
    if (inCode[i]) return;
    const plain = line.text.replace(/`[^`]*`/g, (code) => ' '.repeat(code.length));
    for (const t of findTags(plain)) {
      const tag = plain.slice(t.from + 1, t.to);
      const entry = counts.get(tag.toLowerCase());
      if (entry) entry.count++;
      else counts.set(tag.toLowerCase(), { tag, count: 1, first: counts.size });
    }
  });
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.first - b.first)
    .map((e) => e.tag);
}

/** Tags in some lines, each once (case-insensitive), without the `#`. */
function uniqueTags(lines: readonly string[]): string[] {
  const seen = new Map<string, string>();
  for (const line of lines) {
    for (const t of findTags(line)) {
      const tag = line.slice(t.from + 1, t.to);
      if (!seen.has(tag.toLowerCase())) seen.set(tag.toLowerCase(), tag);
    }
  }
  return [...seen.values()];
}

/**
 * Where a card's first tag is in the text (`#` included): the one `tags[0]`
 * names, found the same way (title first, then the body, not in fenced code).
 */
export function firstTagSpan(text: string, card: BoardCard): Span | null {
  const lines = splitLines(text.slice(card.block.from, card.block.to), card.block.from);
  const inCode = codeLines(lines);
  for (const [i, line] of lines.entries()) {
    if (i > 0 && inCode[i]) continue;
    const found = findTags(line.text)[0];
    if (found) return { from: line.from + found.from, to: line.from + found.to };
  }
  return null;
}

/** Does a card have this tag (without `#`, any case)? */
export function hasTag(card: BoardCard, tag: string): boolean {
  const wanted = tag.toLowerCase();
  return card.tags.some((t) => t.toLowerCase() === wanted);
}

/** The tags used on the shown columns' cards, most used first, with how many cards have each. */
export function boardTags(board: Board): { tag: string; count: number }[] {
  const counts = new Map<string, { tag: string; count: number }>();
  for (const { column } of visibleColumns(board)) {
    for (const card of column.cards) {
      for (const tag of card.tags) {
        const entry = counts.get(tag.toLowerCase());
        if (entry) entry.count++;
        else counts.set(tag.toLowerCase(), { tag, count: 1 });
      }
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * The tag filter row's tags: those the cards use (most used first), then the
 * saved tags no card uses yet (A–Z, count 0), so a tag just added shows. The
 * chosen tag stays first while nothing has it, so it can be cleared.
 */
export function filterTags(
  board: Board,
  saved: readonly string[],
  chosen: string | null,
): { tag: string; count: number }[] {
  const found = boardTags(board);
  const has = (tag: string) => found.some((t) => t.tag.toLowerCase() === tag.toLowerCase());
  for (const tag of [...saved].sort((a, b) => a.localeCompare(b))) {
    if (!has(tag)) found.push({ tag, count: 0 });
  }
  if (chosen && !has(chosen)) found.unshift({ tag: chosen, count: 0 });
  return found;
}

/** The columns the board view shows (all but Archive), with their index in `board.columns`. */
export function visibleColumns(board: Board): { column: BoardColumn; index: number }[] {
  return board.columns
    .map((column, index) => ({ column, index }))
    .filter(({ column }) => !column.archive);
}

/** The column whose cards count as done: the last one the board shows. */
export function doneColumnIndex(board: Board): number {
  return visibleColumns(board).at(-1)?.index ?? -1;
}

// ---------------------------------------------------------------- Metadata

const DUE = /^\u{1F4C5}️?$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today's date as `YYYY-MM-DD`, in local time (as due dates are written). */
export function localDate(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** A due date compared with today (both `YYYY-MM-DD`). */
export function dueStatus(due: string, today: string): 'overdue' | 'today' | 'later' {
  if (due < today) return 'overdue';
  return due === today ? 'today' : 'later';
}

/** The tokens of a metadata line, or null if the line is something else. */
function metaTokens(line: string): CardMeta | null {
  const words = line.trim().split(/\s+/);
  if (words.length === 0 || words[0] === '') return null;
  const meta: CardMeta = { tags: [], due: null };
  for (let i = 0; i < words.length; i++) {
    const word = words[i]!;
    if (TAG_WORD.test(word)) {
      meta.tags.push(word.slice(1));
    } else if (DUE.test(word) && DATE.test(words[i + 1] ?? '')) {
      meta.due = words[++i]!;
    } else {
      return null;
    }
  }
  return meta;
}

/** Index of the metadata line in `lines` (the first non-blank one), or -1. */
function metaLineIndex(lines: readonly Line[]): number {
  const first = lines.findIndex((l) => !isBlank(l));
  return first !== -1 && metaTokens(lines[first]!.text) ? first : -1;
}

/** Tags and due date from a card body's first non-empty line. */
export function parseMeta(body: string): CardMeta {
  const lines = splitLines(body);
  const index = metaLineIndex(lines);
  return index === -1 ? { tags: [], due: null } : metaTokens(lines[index]!.text)!;
}

/** Where the metadata line is in a body, if it has one (for styling it as chips). */
export function metaLineSpan(body: string): Span | null {
  const lines = splitLines(body);
  const index = metaLineIndex(lines);
  return index === -1 ? null : { from: lines[index]!.from, to: lines[index]!.to };
}

/** Set (or with null, remove) the due date in a card body's metadata line. */
export function setDueDate(body: string, date: string | null): string {
  const lines = splitLines(body);
  const index = metaLineIndex(lines);
  const due = date ? `\u{1F4C5} ${date}` : '';
  if (index === -1) {
    if (!due) return body;
    if (body.trim() === '') return due;
    return `${due}\n${isBlank(lines[0]!) ? '' : '\n'}${body}`;
  }
  const line = lines[index]!;
  const kept = line.text
    .trim()
    .replace(/\u{1F4C5}️?\s+\d{4}-\d{2}-\d{2}/u, '')
    .trim()
    .replace(/\s+/g, ' ');
  const next = [kept, due].filter(Boolean).join(' ');
  if (next) return body.slice(0, line.from) + next + body.slice(line.to);
  // Nothing left on the line: remove it and the blank line after it.
  let end = line.to;
  if (body[end] === '\n') end++;
  if (body[end] === '\n') end++;
  return body.slice(0, line.from) + body.slice(end);
}

const TASK = /^\s*(?:[-*+]|\d+[.)])\s+\[([ xX])\]/;

/** Checklist items in a body, outside code. */
export function countTasks(body: string): { done: number; total: number } {
  const lines = splitLines(body);
  const inCode = codeLines(lines);
  let done = 0;
  let total = 0;
  lines.forEach((line, i) => {
    const m = inCode[i] ? null : TASK.exec(line.text);
    if (!m) return;
    total++;
    if (m[1] !== ' ') done++;
  });
  return { done, total };
}

// ---------------------------------------------------------------- Card bodies

/**
 * Inserts that keep a card body from starting a new column or card: every
 * `# ` or `## ` line outside code becomes a deeper heading. Typed headings
 * become `### `; pasted ones move down two levels (`#` → `###`, `##` → `####`).
 */
export function headingFixes(
  body: string,
  mode: 'typed' | 'pasted',
): { from: number; insert: string }[] {
  const lines = splitLines(body);
  const inCode = codeLines(lines);
  const fixes: { from: number; insert: string }[] = [];
  lines.forEach((line, i) => {
    if (inCode[i]) return;
    const m = BOARD_HEADING.exec(line.text);
    // A bare `##` is a tile with no title in a story (and an empty heading anywhere).
    const bare = !m && UNTITLED_TILE.test(line.text);
    if (!m && !bare) return;
    const hashes = m ? m[1]!.length : 2;
    // Right after the existing hashes (a match ends with the space after them).
    fixes.push({
      from: m ? line.from + m[0].length - 1 : line.from + line.text.indexOf('##') + 2,
      insert: '#'.repeat(mode === 'pasted' ? 2 : 3 - hashes),
    });
  });
  return fixes;
}

// ---------------------------------------------------------- Image attachments

/** An attachment line: `![alt](https://drive.google.com/file/d/<id>/view)`. */
const ATTACHMENT_LINE =
  /^!\[([^\]\n]*)\]\(https:\/\/drive\.google\.com\/file\/d\/([\w-]+)\/view\)[ \t]*$/;

export function attachmentLine(attachment: Attachment): string {
  const alt = attachment.alt.replace(/[[\]\n]/g, ' ');
  return `![${alt}](https://drive.google.com/file/d/${attachment.id}/view)`;
}

/**
 * A card body split into its text and its attachments: the image lines at
 * the end (with blank lines between them), as long as they are not in code.
 */
export function splitAttachments(body: string): { text: string; attachments: Attachment[] } {
  const lines = splitLines(body);
  const inCode = codeLines(lines);
  let start = lines.length;
  while (start > 0) {
    const line = lines[start - 1]!;
    if (!isBlank(line) && (inCode[start - 1] || !ATTACHMENT_LINE.test(line.text))) break;
    start--;
  }
  const attachments: Attachment[] = [];
  for (let i = start; i < lines.length; i++) {
    const m = ATTACHMENT_LINE.exec(lines[i]!.text);
    if (m) attachments.push({ alt: m[1]!, id: m[2]! });
  }
  if (attachments.length === 0) return { text: body, attachments };
  const text = start === 0 ? '' : body.slice(0, lines[start - 1]!.to);
  return { text: text.replace(/(?:\n[ \t]*)+$/, ''), attachments };
}

/** A card body from its text and attachments (the attachments after a blank line). */
export function joinAttachments(text: string, attachments: readonly Attachment[]): string {
  if (attachments.length === 0) return text;
  const lines = attachments.map(attachmentLine).join('\n');
  const trimmed = text.replace(/(?:\n[ \t]*)+$/, '');
  return trimmed.trim() ? `${trimmed}\n\n${lines}` : lines;
}

/** Set a card's attachments (in this order), changing only that card's body. */
export function setAttachments(
  text: string,
  ref: CardRef,
  attachments: readonly Attachment[],
): string {
  const card = parseBoard(text).columns[ref.column]?.cards[ref.card];
  if (!card) return text;
  const body = splitAttachments(text.slice(card.body.from, card.body.to)).text;
  return replaceBody(text, card.body, joinAttachments(body, attachments));
}

/**
 * The text a card body is saved as: no trailing blank lines (the blank line
 * before the next card stays in the file), and a code block left open is
 * closed, so the cards after it don't turn into code.
 */
export function bodyForFile(body: string): string {
  const trimmed = body.replace(/(?:\n[ \t]*)+$/, '').replace(/^[ \t]+$/, '');
  const fence = openFence(trimmed);
  return fence ? `${trimmed}\n${fence}` : trimmed;
}

/** Replace the text in `span` (a card body or intro) with `body`, keeping the lines around it. */
export function replaceBody(text: string, span: Span, body: string): string {
  const next = bodyForFile(body);
  const before = text.slice(0, span.from);
  const after = text.slice(span.to);
  if (span.from === span.to) {
    if (!next) return text;
    // Was empty. If the heading is the last line, start a new line first.
    const lead = span.from > 0 && text[span.from - 1] !== '\n' ? '\n' : '';
    // Keep a blank line before whatever follows.
    const tail = after.length === 0 ? '' : /^[ \t]*\n/.test(after) ? '\n' : '\n\n';
    return before + lead + next + tail + after;
  }
  if (!next) {
    // Now empty: drop the body's lines along with their line break.
    return before + (after.startsWith('\n') ? after.slice(1) : after);
  }
  return before + next + after;
}

// ---------------------------------------------------------------- Moving lines

/** Put `block` (whole lines) at `at`, with a blank line on each side where text continues. */
function insertBlock(text: string, at: number, block: string): string {
  let piece = block.endsWith('\n') ? block : `${block}\n`;
  const before = text.slice(0, at);
  const after = text.slice(at);
  if (after.length > 0 && !/\n[ \t]*\n$/.test(piece)) piece += '\n';
  // At the end of the file, one line break is enough.
  if (after.length === 0) piece = piece.replace(/\n(?:[ \t]*\n)+$/, '\n');
  let lead = '';
  if (before.length > 0) {
    if (!before.endsWith('\n')) lead = '\n\n';
    else if (!/(^|\n)[ \t]*\n$/.test(before)) lead = '\n';
  }
  return before + lead + piece + after;
}

function removeSpan(text: string, span: Span): { text: string; block: string } {
  const before = text.slice(0, span.from);
  return {
    // Taken from the end: no blank lines left hanging there.
    text:
      span.to >= text.length
        ? before.replace(/\n(?:[ \t]*\n)+$/, '\n')
        : before + text.slice(span.to),
    block: text.slice(span.from, span.to),
  };
}

/** A card's key in the board view, with the title it was given for. */
export interface KeyedCard {
  key: string;
  title: string;
}

/**
 * A key for every card (per column, in order) that stays with the card when
 * the board changes, so the view moves a card instead of building it again.
 * Cards have no id in the file, so each is matched to a card of the board
 * before (`prev`): one with the same title (at the same place first), else
 * the one that was at its place (a rename); a card matching none is new.
 */
export function cardKeys(
  board: Board,
  prev: readonly (readonly KeyedCard[])[],
  fresh: () => string,
): KeyedCard[][] {
  const old = prev.flatMap((cards, column) =>
    cards.map((card, index) => ({ ...card, column, index, used: false })),
  );
  const byTitle = new Map<string, typeof old>();
  for (const o of old) {
    const list = byTitle.get(o.title);
    if (list) list.push(o);
    else byTitle.set(o.title, [o]);
  }
  const keys: (string | null)[][] = board.columns.map((c) => c.cards.map(() => null));
  const each = (fn: (title: string, column: number, index: number) => void) =>
    board.columns.forEach((c, column) =>
      c.cards.forEach((card, index) => {
        if (keys[column]![index] === null) fn(card.title, column, index);
      }),
    );
  const take = (o: (typeof old)[number] | undefined, column: number, index: number) => {
    if (!o) return;
    o.used = true;
    keys[column]![index] = o.key;
  };
  const at = (column: number, index: number) => (o: (typeof old)[number]) =>
    !o.used && o.column === column && o.index === index;
  // Same title at the same place, then the same title anywhere, then the same place.
  each((title, column, index) => take(byTitle.get(title)?.find(at(column, index)), column, index));
  each((title, column, index) =>
    take(
      byTitle.get(title)?.find((o) => !o.used),
      column,
      index,
    ),
  );
  each((_title, column, index) => take(old.find(at(column, index)), column, index));
  return board.columns.map((c, column) =>
    c.cards.map((card, index) => ({ key: keys[column]![index] ?? fresh(), title: card.title })),
  );
}

export interface CardRef {
  /** Index in `board.columns` (Archive included). */
  column: number;
  card: number;
}

/**
 * Move a card's lines (heading and body) to `to.column`, at position
 * `to.card` among that column's other cards.
 */
export function moveCard(text: string, from: CardRef, to: CardRef): string {
  const board = parseBoard(text);
  const card = board.columns[from.column]?.cards[from.card];
  if (!card || !board.columns[to.column]) return text;
  if (from.column === to.column && from.card === to.card) return text;
  const removed = removeSpan(text, card.block);
  const after = parseBoard(removed.text).columns[to.column]!;
  const target = after.cards[to.card];
  const at = target ? target.block.from : after.block.to;
  return insertBlock(removed.text, at, removed.block);
}

/** Move a column (heading, intro and cards) to before the column now at `to` (or to the end). */
export function moveColumn(text: string, from: number, to: number): string {
  const board = parseBoard(text);
  const column = board.columns[from];
  if (!column || from === to) return text;
  const removed = removeSpan(text, column.block);
  const rest = parseBoard(removed.text).columns;
  const target = rest[to];
  const at = target ? target.heading.from : (rest.at(-1)?.block.to ?? removed.text.length);
  return insertBlock(removed.text, at, removed.block);
}

/** One-line card title: no line breaks. */
export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

/** Add a card at the end of a column. Returns the new text and the card's position. */
export function addCard(
  text: string,
  column: number,
  title = 'Untitled',
): { text: string; card: CardRef } {
  const board = parseBoard(text);
  const col = board.columns[column];
  if (!col) return { text, card: { column, card: -1 } };
  const next = insertBlock(text, col.block.to, `## ${cleanTitle(title) || 'Untitled'}\n`);
  return { text: next, card: { column, card: col.cards.length } };
}

/** Change a card's title, keeping its heading marker. */
export function renameCard(text: string, ref: CardRef, title: string): string {
  const card = parseBoard(text).columns[ref.column]?.cards[ref.card];
  const clean = cleanTitle(title);
  if (!card || !clean) return text;
  const line = text.slice(card.heading.from, card.heading.to);
  const prefix = /^ {0,3}##[ \t]+/.exec(line)?.[0] ?? '## ';
  return text.slice(0, card.heading.from) + prefix + clean + text.slice(card.heading.to);
}

/**
 * "Delete" a card: move it to the end of the hidden Archive column, which is
 * added at the end of the file if there is none.
 */
export function archiveCard(text: string, ref: CardRef): string {
  let board = parseBoard(text);
  if (!board.columns[ref.column]?.cards[ref.card]) return text;
  let next = text;
  let archive = board.columns.findIndex((c) => c.archive);
  if (archive === -1) {
    next = insertBlock(text, text.length, `# ${ARCHIVE_TITLE}\n`);
    board = parseBoard(next);
    archive = board.columns.length - 1;
  }
  if (archive === ref.column) return text;
  return moveCard(next, ref, { column: archive, card: board.columns[archive]!.cards.length });
}

/**
 * Take a card (by its position in the Archive column) back out, to the end of
 * the first column the board shows. Unchanged when there is no such column.
 */
export function restoreCard(text: string, card: number): string {
  const board = parseBoard(text);
  const archive = board.columns.findIndex((c) => c.archive);
  const target = visibleColumns(board)[0];
  if (archive === -1 || !target || !board.columns[archive]!.cards[card]) return text;
  return moveCard(
    text,
    { column: archive, card },
    { column: target.index, card: target.column.cards.length },
  );
}

/**
 * Remove an archived card (by its position in the Archive column) from the
 * board for good: its lines leave the file. Unchanged if there is no such card.
 */
export function deleteArchivedCard(text: string, card: number): string {
  const archive = parseBoard(text).columns.findIndex((c) => c.archive);
  return archive === -1 ? text : removeCard(text, { column: archive, card });
}

/** Take a card's lines (heading and body) out of the text. Unchanged if there is no such card. */
export function removeCard(text: string, ref: CardRef): string {
  const found = parseBoard(text).columns[ref.column]?.cards[ref.card];
  return found ? removeSpan(text, found.block).text : text;
}

// ---------------------------------------------------------------- Columns

/** A column title that would hide the column, or none at all. */
export function isReservedTitle(title: string): boolean {
  return cleanTitle(title).toLowerCase() === ARCHIVE_TITLE.toLowerCase();
}

/**
 * Add an empty column after the shown ones (before Archive, if there is one).
 * Returns the new text and the column's index in `board.columns`.
 */
export function addColumn(text: string, title = 'Untitled'): { text: string; column: number } {
  const board = parseBoard(text);
  const clean = cleanTitle(title);
  const name = clean && !isReservedTitle(clean) ? clean : 'Untitled';
  const archive = board.columns.findIndex((c) => c.archive);
  const at = archive === -1 ? text.length : board.columns[archive]!.heading.from;
  const next = insertBlock(text, at, `# ${name}\n`);
  return { text: next, column: archive === -1 ? board.columns.length : archive };
}

/** Change a column's title, keeping its heading marker. Not to "Archive", which would hide it. */
export function renameColumn(text: string, column: number, title: string): string {
  const col = parseBoard(text).columns[column];
  const clean = cleanTitle(title);
  if (!col || col.archive || !clean || isReservedTitle(clean)) return text;
  const line = text.slice(col.heading.from, col.heading.to);
  const prefix = /^ {0,3}#[ \t]+/.exec(line)?.[0] ?? '# ';
  return text.slice(0, col.heading.from) + prefix + clean + text.slice(col.heading.to);
}

/**
 * Delete a column. Its cards move to the Archive column (in order), and any
 * text between its heading and first card becomes an archived card with the
 * column's title, so no text is lost.
 */
export function deleteColumn(text: string, column: number): string {
  const col = parseBoard(text).columns[column];
  if (!col || col.archive) return text;
  let next = text;
  for (let i = 0; i < col.cards.length; i++) next = archiveCard(next, { column, card: 0 });
  const left = parseBoard(next).columns[column]!;
  const intro = next.slice(left.intro.from, left.intro.to).replace(/^(?:[ \t]*\n)+/, '');
  next = removeSpan(next, left.block).text;
  if (intro.trim()) {
    let board = parseBoard(next);
    let archive = board.columns.findIndex((c) => c.archive);
    if (archive === -1) {
      next = insertBlock(next, next.length, `# ${ARCHIVE_TITLE}\n`);
      board = parseBoard(next);
      archive = board.columns.length - 1;
    }
    const added = addCard(next, archive, left.title);
    const card = parseBoard(added.text).columns[archive]!.cards[added.card.card]!;
    next = replaceBody(added.text, card.body, intro);
  }
  return next;
}

/**
 * A card's or tile's color is its first tag's color. Make `tag` (without
 * `#`) its first tag: it replaces the tag that is first now, or, on a tile
 * with no tag, goes at the start of its metadata line, or on a line of its
 * own before the body. Only that tag's text changes.
 */
export function setCardTag(text: string, ref: CardRef, tag: string): string {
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
