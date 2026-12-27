/**
 * The connector's text edits (docs/spec/claude.md "Rules every write follows"):
 * each finds its own place in the note's text as it is now, or refuses.
 * Pure functions, no Drive.
 */
import {
  documentMarker,
  headingFixes,
  linesWithCode,
  parseBoard,
  type Span,
} from '../../src/editor/board';

/** A refusal Claude should read and act on, not a crash. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolError';
  }
}

export interface Edit {
  text: string;
  /** What changed, in one line, e.g. "Ticked: buy milk". */
  change: string;
}

const READ_AGAIN = 'Nothing was saved. Read the note again and retry.';

/** `\r\n` if the note has any, else `\n`. */
function lineEnding(text: string): string {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function withLineEnding(text: string, eol: string): string {
  return text.replace(/\r?\n/g, eol);
}

function occurrences(text: string, part: string): number[] {
  const found: number[] = [];
  for (let i = text.indexOf(part); i !== -1; i = text.indexOf(part, i + 1)) found.push(i);
  return found;
}

function clip(s: string, max = 60): string {
  const line = s.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** Heading lines of a board's columns and cards (a story's chapters and tiles), and its marker line. */
function structureLines(text: string): Span[] {
  const board = parseBoard(text);
  const firstLine = text.indexOf('\n');
  const spans: Span[] = [{ from: 0, to: firstLine === -1 ? text.length : firstLine }];
  for (const column of board.columns) {
    if (column.heading.to > column.heading.from) spans.push(column.heading);
    for (const card of column.cards) spans.push(card.heading);
  }
  return spans;
}

function structure(text: string): string {
  const board = parseBoard(text);
  return JSON.stringify([
    documentMarker(text),
    board.columns.map((c) => [c.title, c.cards.map((card) => card.title)]),
  ]);
}

/** Apply `{from, insert}` fixes (in order) to a string. */
export function applyFixes(text: string, fixes: { from: number; insert: string }[]): string {
  let out = '';
  let at = 0;
  for (const fix of fixes) {
    out += text.slice(at, fix.from) + fix.insert;
    at = fix.from;
  }
  return out + text.slice(at);
}

/** Replace the one occurrence of `oldText`. In a board or story, only inside card and tile bodies. */
export function replaceInNote(note: string, oldText: string, newText: string): Edit {
  if (!oldText) throw new ToolError('old_text is empty. Give the exact text to replace.');
  const eol = lineEnding(note);
  let find = oldText;
  let found = occurrences(note, find);
  if (!found.length && eol === '\r\n' && /(?<!\r)\n/.test(oldText)) {
    find = withLineEnding(oldText, eol);
    found = occurrences(note, find);
  }
  if (!found.length) throw new ToolError(`old_text is not in the note. ${READ_AGAIN}`);
  if (found.length > 1) {
    throw new ToolError(
      `old_text occurs ${found.length} times in the note. Include more of the text around it so it occurs once. ${READ_AGAIN}`,
    );
  }
  const from = found[0]!;
  const to = from + find.length;
  const insert = withLineEnding(newText, eol);
  const kind = documentMarker(note);
  if (kind) {
    const touches = structureLines(note).some((s) => from <= s.to && to > s.from);
    if (touches) {
      const what = kind === 'board' ? 'column or card heading' : 'chapter or tile heading';
      throw new ToolError(
        `old_text includes a ${what} or the ${kind} marker line. replace_in_note only edits the text inside a ${kind === 'board' ? 'card' : 'tile'}. ${READ_AGAIN}`,
      );
    }
  }
  let text = note.slice(0, from) + insert + note.slice(to);
  if (kind) {
    // On the whole text, so code fences and line starts are seen where the new text lands.
    const end = from + insert.length;
    const fixes = headingFixes(text, 'pasted').filter((f) => f.from >= from && f.from < end);
    text = applyFixes(text, fixes);
  }
  if (kind && structure(text) !== structure(note)) {
    throw new ToolError(
      `That change would alter the ${kind}'s headings (for example a code block left open). ${READ_AGAIN}`,
    );
  }
  return { text, change: `Replaced: ${clip(oldText)}` };
}

const ATX = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;

function headingOf(line: string): { level: number; text: string } | null {
  const m = ATX.exec(line.replace(/\r$/, ''));
  if (!m) return null;
  return { level: m[1]!.length, text: (m[2] ?? '').replace(/^#+$/, '').trim() };
}

/** Add text at the end of the note, or at the end of the section under `heading`. Not in boards or stories. */
export function appendToNote(note: string, added: string, heading?: string): Edit {
  const kind = documentMarker(note);
  if (kind) {
    throw new ToolError(
      `This note is a ${kind}. append_to_note works on notes only; to change a ${kind === 'board' ? 'card' : 'tile'}'s text use replace_in_note, and to add one ${kind === 'board' ? 'add_card' : 'add_tile'}.`,
    );
  }
  const eol = lineEnding(note);
  const body = withLineEnding(added, eol).replace(/^(\r?\n)+|(\r?\n)+$/g, '');
  if (!body.trim()) throw new ToolError('text is empty. Give the text to add.');

  const lines = linesWithCode(note);
  let first = 0;
  let end = lines.length;
  let where = 'the end of the note';
  const wanted = heading
    ?.replace(/^\s*#+\s*/, '')
    .trim()
    .toLowerCase();
  if (heading?.trim() && !wanted)
    throw new ToolError('heading is empty. Give its text without the #s.');
  if (wanted) {
    const matches = lines
      .map((line, i) => ({ i, h: line.code ? null : headingOf(line.text) }))
      .filter((m) => m.h && m.h.text.toLowerCase() === wanted);
    if (!matches.length) throw new ToolError(`There is no heading "${heading}". ${READ_AGAIN}`);
    if (matches.length > 1) {
      throw new ToolError(
        `There are ${matches.length} headings "${heading}"; append_to_note needs one. Use replace_in_note instead.`,
      );
    }
    const { i, h } = matches[0]!;
    first = i + 1;
    for (let j = first; j < lines.length; j++) {
      const next = lines[j]!.code ? null : headingOf(lines[j]!.text);
      if (next && next.level <= h!.level) {
        end = j;
        break;
      }
    }
    where = `the end of "${h!.text}"`;
    first = i;
  }
  // After the last non-blank line of the place (the heading itself if its section is empty).
  let last = end - 1;
  while (last >= first && lines[last]!.text.trim() === '') last--;
  let text: string;
  if (last < first) {
    text = body + (note.endsWith('\n') ? eol : '');
  } else {
    const at = lines[last]!.to - (lines[last]!.text.endsWith('\r') ? 1 : 0);
    text = note.slice(0, at) + eol + eol + body + note.slice(at);
  }
  return { text, change: `Added at ${where}: ${clip(body)}` };
}

const TASK = /^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])(.*)$/;

function taskText(s: string): string {
  return s
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+\[[ xX]\]/, '')
    .trim()
    .toLowerCase();
}

/** Tick (`done`) or untick the one task item whose text is `task`. */
export function checkTask(note: string, task: string, done: boolean): Edit {
  const wanted = taskText(task);
  if (!wanted) throw new ToolError('task is empty. Give the task text.');
  const matches = linesWithCode(note).flatMap((line) => {
    if (line.code) return [];
    const m = TASK.exec(line.text.replace(/\r$/, ''));
    if (!m || m[4]!.trim().toLowerCase() !== wanted) return [];
    return [{ at: line.from + m[1]!.length, done: m[2] !== ' ', label: m[4]!.trim() }];
  });
  if (!matches.length) throw new ToolError(`There is no task "${task.trim()}". ${READ_AGAIN}`);
  if (matches.length > 1) {
    throw new ToolError(
      `There are ${matches.length} tasks "${task.trim()}"; check_task needs one. Use replace_in_note with more of the text around it.`,
    );
  }
  const { at, done: was, label } = matches[0]!;
  if (was === done) return { text: note, change: `Already ${done ? 'done' : 'open'}: ${label}` };
  const text = note.slice(0, at) + (done ? 'x' : ' ') + note.slice(at + 1);
  return { text, change: `${done ? 'Ticked' : 'Unticked'}: ${label}` };
}
