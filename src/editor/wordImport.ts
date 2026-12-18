/**
 * Word import (SPEC "Word import and export"): mammoth's document tree, as
 * plain objects, to markdown; and that markdown as a board or a story.
 * No DOM and no mammoth import: `readWordDocument` is handed the library.
 */
import { BOARD_MARKER, STORY_MARKER } from './board';

// ------------------------------------------------------------ The tree

/** A node of mammoth's document tree: only the fields used here. */
export interface WordNode {
  type: string;
  children?: WordNode[];
  value?: string;
  styleName?: string | null;
  numbering?: { level: string; isOrdered?: boolean } | null;
  isBold?: boolean;
  isItalic?: boolean;
  isStrikethrough?: boolean;
  font?: string | null;
  href?: string;
  checked?: boolean;
  breakType?: string;
  noteType?: string;
  noteId?: string;
  colSpan?: number;
  rowSpan?: number;
  altText?: string;
  contentType?: string;
  readAsArrayBuffer?: () => Promise<ArrayBuffer>;
}

export interface WordNote {
  noteType: string;
  noteId: string;
  body: WordNode[];
}

export interface WordDocument {
  children: WordNode[];
  /** Footnotes and endnotes. */
  notes: WordNote[];
}

/** The part of mammoth used here. `Input`: a file, as mammoth takes it. */
export interface Mammoth<Input> {
  convertToHtml(
    input: Input,
    options: { transformDocument: (doc: unknown) => unknown },
  ): Promise<unknown>;
}

interface MammothDocument {
  children: WordNode[];
  notes?: { resolve: (ref: { noteType: string; noteId: string }) => WordNote | null };
}

/** Files above this size are refused before they are read. */
export const MAX_WORD_BYTES = 20 * 1024 * 1024;

/** Why a file can't be imported, checked from its size and first bytes; null if it may be. */
export function wordFileProblem(size: number, head: Uint8Array): string | null {
  if (size > MAX_WORD_BYTES) return "Can't import this file: it is larger than 20 MB.";
  // A .docx is a zip. Old .doc files and password-protected ones are OLE files.
  const zip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  return zip ? null : "Can't read this file: it's an old .doc or password-protected.";
}

/** Read a `.docx` with mammoth, keeping its document tree (not its HTML). */
export async function readWordDocument<Input>(
  mammoth: Mammoth<Input>,
  input: Input,
): Promise<WordDocument> {
  let tree: MammothDocument | null = null;
  await mammoth.convertToHtml(input, {
    transformDocument: (doc) => {
      tree = doc as MammothDocument;
      return doc;
    },
  });
  const doc = tree as MammothDocument | null;
  if (!doc) throw new Error('No document');
  // The notes that are referred to, in the order they are.
  const notes: WordNote[] = [];
  const seen = new Set<string>();
  const walk = (nodes: WordNode[]) => {
    for (const node of nodes) {
      if (node.type === 'noteReference' && node.noteType && node.noteId) {
        const key = `${node.noteType}-${node.noteId}`;
        const note = seen.has(key)
          ? null
          : doc.notes?.resolve({ noteType: node.noteType, noteId: node.noteId });
        seen.add(key);
        if (note) {
          notes.push(note);
          walk(note.body);
        }
      }
      if (node.children) walk(node.children);
    }
  };
  walk(doc.children);
  return { children: doc.children, notes };
}

// ------------------------------------------------------------ To markdown

export interface WordImage {
  contentType: string;
  alt: string;
  read: () => Promise<ArrayBuffer>;
}

export interface WordMarkdown {
  /** The note's text, each image as a placeholder line (see `fillImages`). */
  text: string;
  images: WordImage[];
}

/** Inline content: text with its styles, an image, or a checkbox. */
type Piece =
  | {
      kind: 'text';
      text: string;
      bold: boolean;
      italic: boolean;
      strike: boolean;
      code: boolean;
      link: string | null;
    }
  | { kind: 'image'; index: number }
  | { kind: 'checkbox'; checked: boolean };

type Style = 'bold' | 'italic' | 'strike';
const MARKS: Record<Style, string> = { bold: '**', italic: '*', strike: '~~' };

const MONO_FONTS =
  /^(consolas|courier( new)?|menlo|monaco|source code pro|lucida console)$|mono|code/i;

const placeholder = (index: number, alt: string) =>
  `![${alt.replace(/[[\]\n]/g, ' ').trim()}](word-image:${index})`;

/**
 * The document as markdown: headings, inline styles and links, nested lists,
 * tasks, tables, code, images (as placeholders) and footnotes after a `---`.
 */
export function wordMarkdown(doc: WordDocument): WordMarkdown {
  const images: WordImage[] = [];
  /** Footnote number by note key, in the order they are first referred to. */
  const footnotes = new Map<string, number>();

  function pieces(nodes: WordNode[], run: Partial<WordNode> = {}, link: string | null = null) {
    const out: Piece[] = [];
    const text = (value: string) => {
      const code = MONO_FONTS.test(run.font ?? '') || /code/i.test(run.styleName ?? '');
      out.push({
        kind: 'text',
        text: value,
        bold: !!run.isBold,
        italic: !!run.isItalic,
        strike: !!run.isStrikethrough,
        code,
        link,
      });
    };
    for (const node of nodes) {
      switch (node.type) {
        case 'run':
          out.push(...pieces(node.children ?? [], node, link));
          break;
        case 'hyperlink':
          // A link to a place in the document itself stays plain text.
          out.push(...pieces(node.children ?? [], run, node.href || null));
          break;
        case 'text':
          text(node.value ?? '');
          break;
        case 'tab':
          text(' ');
          break;
        case 'break':
          if (node.breakType === 'line') text('\n');
          break;
        case 'checkbox':
          out.push({ kind: 'checkbox', checked: !!node.checked });
          break;
        case 'image':
          if (node.readAsArrayBuffer) {
            const read = node.readAsArrayBuffer;
            out.push({ kind: 'image', index: images.length });
            images.push({
              contentType: node.contentType ?? '',
              alt: node.altText ?? '',
              read: () => read(),
            });
          }
          break;
        case 'noteReference': {
          const key = `${node.noteType}-${node.noteId}`;
          if (!doc.notes.some((n) => `${n.noteType}-${n.noteId}` === key)) break;
          if (!footnotes.has(key)) footnotes.set(key, footnotes.size + 1);
          out.push(plain(`[${footnotes.get(key)}]`));
          break;
        }
        default:
          // Anything else that holds content (e.g. a deleted run's text is
          // already gone; bookmarks and comment marks have none).
          if (node.children) out.push(...pieces(node.children, run, link));
      }
    }
    return out;
  }

  const blocks: Block[] = [];
  /** Open lists: the indent of each level's content. */
  let list: { indent: number; ordered: boolean; count: number }[] = [];

  function add(block: Block) {
    if (block.kind !== 'item') list = [];
    blocks.push(block);
  }

  function addImages(parts: Piece[], indent = '') {
    for (const p of parts) {
      if (p.kind === 'image') {
        const image = images[p.index]!;
        add({ kind: indent ? 'item' : 'para', text: indent + placeholder(p.index, image.alt) });
      }
    }
  }

  function paragraph(node: WordNode) {
    const parts = pieces(node.children ?? []);
    const style = node.styleName ?? '';
    const heading = /^heading ([1-6])$/i.exec(style)?.[1] ?? (/^title$/i.test(style) ? '1' : null);
    if (heading) {
      const text = inline(parts.filter((p) => p.kind !== 'image'))
        .replace(/\s*\n\s*/g, ' ')
        .trim();
      if (text) add({ kind: 'para', text: `${'#'.repeat(Number(heading))} ${text}` });
      addImages(parts);
      return;
    }
    // Code: a code-styled paragraph, or one of only code text.
    const texts = parts.filter((p) => p.kind === 'text');
    const codeOnly =
      texts.some((p) => p.text.trim()) &&
      parts.every((p) => p.kind === 'text' && (p.code || !p.text.trim()));
    if (/code|preformatted/i.test(style) || codeOnly) {
      add({ kind: 'code', text: texts.map((p) => p.text).join('') });
      addImages(parts);
      return;
    }
    // A checkbox, or a box character in a list item, at the start: a task.
    let task: boolean | null = null;
    const first = parts.findIndex((p) => p.kind !== 'text' || p.text.trim());
    const lead = parts[first];
    if (lead?.kind === 'checkbox') {
      task = lead.checked;
      parts.splice(first, 1);
    } else if (lead?.kind === 'text' && node.numbering) {
      const box = /^\s*([☐☒☑])\s*/.exec(lead.text);
      if (box) {
        task = box[1] !== '☐';
        parts[first] = { ...lead, text: lead.text.slice(box[0].length) };
      }
    }
    if (node.numbering || task !== null) {
      listItem(parts, node.numbering, task);
      return;
    }
    // Images go on lines of their own, between the text before and after them.
    let start = 0;
    const flush = (end: number) => {
      const text = inline(parts.slice(start, end)).trim();
      if (text) add({ kind: 'para', text: escapeLineStart(text) });
    };
    parts.forEach((p, i) => {
      if (p.kind !== 'image') return;
      flush(i);
      addImages([p]);
      start = i + 1;
    });
    flush(parts.length);
  }

  function listItem(parts: Piece[], numbering: WordNode['numbering'], task: boolean | null) {
    // A level deeper than the next one down follows it.
    const level = Math.min(Number(numbering?.level ?? 0) || 0, list.length);
    list = list.slice(0, level + 1);
    const indent = level ? list[level - 1]!.indent : 0;
    const ordered = task === null && !!numbering?.isOrdered;
    let open = list[level];
    if (!open || open.ordered !== ordered) {
      open = { indent: 0, ordered, count: 0 };
      list[level] = open;
    }
    open.count++;
    const marker = task !== null ? `- [${task ? 'x' : ' '}] ` : ordered ? `${open.count}. ` : '- ';
    // Content under a task lines up with its text after the marker (`- `).
    open.indent = indent + (task !== null ? 2 : marker.length);
    const pad = ' '.repeat(indent);
    const contentPad = ' '.repeat(open.indent);
    const text = escapeLineStart(inline(parts.filter((p) => p.kind !== 'image')).trim()).replace(
      /\n/g,
      `\n${contentPad}`,
    );
    blocks.push({ kind: 'item', text: `${pad}${marker}${text}`.trimEnd() });
    for (const p of parts) {
      if (p.kind === 'image') {
        blocks.push({
          kind: 'item',
          text: contentPad + placeholder(p.index, images[p.index]!.alt),
        });
      }
    }
  }

  function table(node: WordNode) {
    const grid: string[][] = [];
    const cellImages: Piece[] = [];
    (node.children ?? []).forEach((row, r) => {
      grid[r] ??= [];
      let c = 0;
      for (const cell of row.children ?? []) {
        while (grid[r]![c] !== undefined) c++;
        const parts = cellPieces(cell);
        cellImages.push(...parts.filter((p) => p.kind === 'image'));
        const text = inline(parts.filter((p) => p.kind !== 'image'))
          .replace(/\s*\n\s*/g, ' ')
          .trim()
          .replace(/\|/g, '\\|');
        // A merged cell is split: its text in the first, the others empty.
        for (let dr = 0; dr < (cell.rowSpan ?? 1); dr++) {
          for (let dc = 0; dc < (cell.colSpan ?? 1); dc++) {
            const row = (grid[r + dr] ??= []);
            row[c + dc] = dr === 0 && dc === 0 ? text : '';
          }
        }
        c += cell.colSpan ?? 1;
      }
    });
    const width = Math.max(0, ...grid.map((row) => row.length));
    if (width === 0) return;
    const line = (row: string[]) =>
      `| ${Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ')} |`;
    const [head = [], ...rows] = grid;
    add({
      kind: 'para',
      text: [line(head), `|${' --- |'.repeat(width)}`, ...rows.map(line)].join('\n'),
    });
    addImages(cellImages);
  }

  /** A cell's content as one line of pieces (nested tables included). */
  function cellPieces(cell: WordNode): Piece[] {
    const out: Piece[] = [];
    for (const child of cell.children ?? []) {
      if (child.type === 'paragraph') {
        const parts = pieces(child.children ?? []).map((p) =>
          p.kind === 'checkbox' ? plain(p.checked ? '☑' : '☐') : p,
        );
        if (out.length && parts.length) out.push(plain(' '));
        out.push(...parts);
      } else {
        for (const row of child.children ?? []) {
          for (const inner of row.children ?? []) {
            if (out.length) out.push(plain(' '));
            out.push(...cellPieces(inner));
          }
        }
      }
    }
    return out;
  }

  for (const node of doc.children) {
    if (node.type === 'paragraph') paragraph(node);
    else if (node.type === 'table') table(node);
  }

  // Footnotes, numbered in the order they are referred to.
  const ordered = [...footnotes.keys()];
  if (ordered.length) {
    add({ kind: 'para', text: '---' });
    for (const key of ordered) {
      const note = doc.notes.find((n) => `${n.noteType}-${n.noteId}` === key)!;
      const parts = note.body.flatMap((p) => [
        plain(' '),
        ...cellPieces({ type: 'cell', children: [p] }),
      ]);
      const text = inline(parts.filter((p) => p.kind !== 'image'))
        .replace(/\s*\n\s*/g, ' ')
        .trim();
      blocks.push({ kind: 'item', text: `${footnotes.get(key)}. ${text}` });
      addImages(parts);
    }
  }

  return { text: joinBlocks(blocks), images };
}

type Block = { kind: 'para' | 'item' | 'code'; text: string };

function plain(text: string): Piece {
  return { kind: 'text', text, bold: false, italic: false, strike: false, code: false, link: null };
}

/** Blocks with a blank line between them; list items and code lines stay together. */
function joinBlocks(blocks: Block[]): string {
  let out = '';
  let fence = '```';
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const prev = blocks[i - 1];
    if (block.kind === 'code') {
      if (prev?.kind !== 'code') {
        // Longer than any run of backticks in the block's lines.
        let end = i;
        while (blocks[end + 1]?.kind === 'code') end++;
        const inside = blocks.slice(i, end + 1).map((b) => b.text);
        const longest = Math.max(
          2,
          ...inside.flatMap((t) => t.match(/`+/g) ?? []).map((m) => m.length),
        );
        fence = '`'.repeat(longest + 1);
        out += `${out ? '\n\n' : ''}${fence}\n`;
      } else out += '\n';
      out += block.text;
      if (blocks[i + 1]?.kind !== 'code') out += `\n${fence}`;
      continue;
    }
    if (prev) out += prev.kind === 'item' && block.kind === 'item' ? '\n' : '\n\n';
    out += block.text;
  }
  return out ? `${out}\n` : '';
}

/** Text pieces as inline markdown: styles as `**` / `*` / `~~`, code spans, links. */
function inline(parts: Piece[]): string {
  let out = '';
  let i = 0;
  while (i < parts.length) {
    const p = parts[i]!;
    if (p.kind !== 'text') {
      if (p.kind === 'checkbox') out += p.checked ? '☑' : '☐';
      i++;
      continue;
    }
    // A link's pieces together.
    let j = i;
    const group: Extract<Piece, { kind: 'text' }>[] = [];
    while (j < parts.length) {
      const q = parts[j]!;
      if (q.kind !== 'text' || q.link !== p.link) break;
      group.push(q);
      j++;
    }
    const text = styled(group);
    if (p.link && text.trim()) {
      const href = /[\s()<>]/.test(p.link)
        ? `<${p.link.replace(/[<>]/g, encodeURIComponent)}>`
        : p.link;
      const lead = /^\s*/.exec(text)![0];
      const trail = /\s*$/.exec(text)![0];
      out += `${lead}[${text.trim().replace(/(?<!\\)([[\]])/g, '\\$1')}](${href})${trail}`;
    } else {
      out += text;
    }
    i = j;
  }
  return out;
}

/** Styled text, with markers opened and closed around words (never around spaces). */
function styled(parts: Extract<Piece, { kind: 'text' }>[]): string {
  // Neighbours with the same styles as one piece.
  const merged: typeof parts = [];
  for (const p of parts) {
    const last = merged[merged.length - 1];
    if (
      last &&
      last.bold === p.bold &&
      last.italic === p.italic &&
      last.strike === p.strike &&
      last.code === p.code
    ) {
      merged[merged.length - 1] = { ...last, text: last.text + p.text };
    } else merged.push(p);
  }
  let out = '';
  let pending = '';
  const stack: Style[] = [];
  const setStyles = (want: Set<Style>) => {
    // Close from the top until only wanted styles are left, then open the rest.
    while (stack.some((s) => !want.has(s))) out += MARKS[stack.pop()!];
    out += pending;
    pending = '';
    for (const s of ['bold', 'italic', 'strike'] as const) {
      if (want.has(s) && !stack.includes(s)) {
        stack.push(s);
        out += MARKS[s];
      }
    }
  };
  for (const p of merged) {
    const lead = /^\s*/.exec(p.text)![0];
    const core = p.text.slice(lead.length).trimEnd();
    const trail = p.text.slice(lead.length + core.length);
    pending += lead;
    if (!core) {
      pending += trail;
      continue;
    }
    const want = new Set<Style>();
    if (p.bold) want.add('bold');
    if (p.italic) want.add('italic');
    if (p.strike) want.add('strike');
    setStyles(want);
    out += p.code ? codeSpan(core) : escapeInline(core);
    pending = trail;
  }
  setStyles(new Set());
  return out + pending;
}

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Escape what markdown would read as formatting inside a line. */
function escapeInline(text: string): string {
  return (
    text
      .replace(/([\\`*])/g, '\\$1')
      // Brackets are only a link when `(` follows.
      .replace(/\]\(/g, ']\\(')
      .replace(/~~/g, '\\~\\~')
      .replace(/<(?=[a-zA-Z/!?])/g, '\\<')
      .replace(/(^|[^\p{L}\p{N}])_|_(?=[^\p{L}\p{N}]|$)/gu, (m) => m.replace('_', '\\_'))
  );
}

/** Escape what markdown would read as a heading, list, quote or rule at a line's start. */
function escapeLineStart(text: string): string {
  return text
    .split('\n')
    .map((line) =>
      line
        .replace(/^(\s*)(#{1,6}(?:\s|$)|[-+>]\s|[-+](?=$)|(?=[-_=]{3,}\s*$))/, '$1\\$2')
        .replace(/^(\s*\d+)([.)])(\s|$)/, '$1\\$2$3'),
    )
    .join('\n');
}

// ------------------------------------------------------------ Images

const PLACEHOLDER_LINE = /^[ \t]*!\[([^\]]*)\]\(word-image:(\d+)\)[ \t]*$/;

/**
 * The text with each image placeholder replaced: by `line(index, alt)`, or,
 * where that gives null (left out), the line removed along with a blank
 * line it leaves behind.
 */
export function fillImages(
  text: string,
  line: (index: number, alt: string) => string | null,
): string {
  const out: string[] = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const m = PLACEHOLDER_LINE.exec(raw);
    if (!m) {
      out.push(raw);
      continue;
    }
    const indent = /^[ \t]*/.exec(raw)![0];
    const replacement = line(Number(m[2]), m[1]!);
    if (replacement !== null) {
      out.push(indent + replacement);
      continue;
    }
    // Removed: don't leave two blank lines (or one at the start) behind.
    const next = lines[i + 1];
    if ((out.length === 0 || out[out.length - 1] === '') && (next === '' || next === undefined)) {
      if (next === '') i++;
      else if (out.length) out.pop();
    }
  }
  return out.join('\n');
}

// ------------------------------------------------------------ Board and story

/** Each line with whether it is inside a fenced code block. */
function headingLevels(lines: string[]): (number | null)[] {
  let fence: string | null = null;
  return lines.map((line) => {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1]![0] === fence[0] && f[1]!.length >= fence.length) fence = null;
      return null;
    }
    if (f) {
      fence = f[1]!;
      return null;
    }
    const h = /^(#{1,6})(?:\s|$)/.exec(line);
    return h ? h[1]!.length : null;
  });
}

/**
 * The text as a board (SPEC "Word import and export", "As a board"): the
 * marker on top; Heading 1s are columns and Heading 2s cards. Heading 2s
 * before any Heading 1 get a `# Todo` column put in front of them.
 */
export function asBoard(text: string): string {
  const lines = text.split('\n');
  const levels = headingLevels(lines);
  const firstH1 = levels.indexOf(1);
  const firstH2 = levels.indexOf(2);
  if (firstH2 !== -1 && (firstH1 === -1 || firstH2 < firstH1)) {
    lines.splice(firstH2, 0, '# Todo', '');
  }
  return `${BOARD_MARKER}\n\n${lines.join('\n')}`;
}

/** The text as a story: the marker on top; Heading 1s are chapters, Heading 2s tiles. */
export function asStory(text: string): string {
  return `${STORY_MARKER}\n\n${text}`;
}
