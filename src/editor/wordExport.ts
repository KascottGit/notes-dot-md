/**
 * Word export (SPEC "Export as Word"): the editor text as a plain list of
 * blocks with inline runs, which `ui/wordFiles.ts` turns into a `.docx`.
 * Parsed with the editor's own markdown language, so it reads the text the
 * way the editor shows it. No DOM and no `docx` import here, so it can be
 * unit-tested.
 */
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import type { SyntaxNode } from '@lezer/common';
import { documentMarker, parseBoard } from './board';
import { markdownSupport } from './language';
import {
  driveFileId,
  linkReferences,
  parseInline,
  parseTable,
  type Align,
  type Inline,
} from './markdown';

/** A piece of text with one set of styles. `\n` in `text` is a line break. */
export interface TextRun {
  type: 'text';
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  /** The link's target (only links that may be opened). */
  link?: string;
}

/** An image: a Drive image by its file id, any other only by its alt text. */
export interface ImageRun {
  type: 'image';
  alt: string;
  driveId: string | null;
}

export type Run = TextRun | ImageRun;

export type Block =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; runs: Run[] }
  /** `indent`: the list level it continues (0: none). */
  | { type: 'paragraph'; runs: Run[]; quote: boolean; indent: number }
  | {
      type: 'listItem';
      /** 0 for the outermost list. */
      level: number;
      ordered: boolean;
      /** Numbered lists count from 1 again in each list: items of one list share this number. */
      list: number;
      /** A task item: done or not. Null for a plain item. */
      task: boolean | null;
      runs: Run[];
      quote: boolean;
    }
  | { type: 'table'; align: Align[]; head: Run[][]; rows: Run[][][] }
  | { type: 'code'; text: string }
  | { type: 'rule' };

/**
 * The text Word gets: a board or story without its marker line, and a board
 * without its Archive column. Everything else stays as it is.
 */
export function exportText(text: string): string {
  const marker = documentMarker(text);
  if (!marker) return text;
  let out = text;
  if (marker === 'board') {
    const archive = parseBoard(text).columns.filter((c) => c.archive);
    for (const column of archive.reverse()) {
      out = out.slice(0, column.block.from) + out.slice(column.block.to);
    }
  }
  return out.replace(/^\uFEFF?[^\n]*\n?/, '');
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  euro: '€',
};

/** The character an entity like `&amp;` or `&#169;` stands for (unknown ones stay as typed). */
export function decodeEntity(entity: string): string {
  const m = /^&(?:#x([\da-f]+)|#(\d+)|(\w+));$/i.exec(entity);
  if (!m) return entity;
  const code = m[1] ? parseInt(m[1], 16) : m[2] ? parseInt(m[2], 10) : null;
  if (code !== null) {
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : entity;
  }
  return ENTITIES[m[3]!] ?? entity;
}

type Style = Omit<TextRun, 'type' | 'text'>;

/** Inline content as runs: soft and hard line breaks become `\n`, line indentation goes. */
function toRuns(inline: Inline[], style: Style = {}): Run[] {
  const runs: Run[] = [];
  const add = (text: string, extra: Style = {}) => {
    if (text) runs.push({ type: 'text', text, ...style, ...extra });
  };
  for (const item of inline) {
    switch (item.type) {
      case 'text':
        add(item.text);
        break;
      case 'entity':
        add(decodeEntity(item.text));
        break;
      case 'code':
        add(item.text, { code: true });
        break;
      case 'strong':
        runs.push(...toRuns(item.children, { ...style, bold: true }));
        break;
      case 'em':
        runs.push(...toRuns(item.children, { ...style, italic: true }));
        break;
      case 'strike':
        runs.push(...toRuns(item.children, { ...style, strike: true }));
        break;
      case 'link': {
        const href = item.href && /^(?:https?:|mailto:)/i.test(item.href) ? item.href : null;
        runs.push(...toRuns(item.children, href ? { ...style, link: href } : style));
        break;
      }
      case 'image':
        runs.push({
          type: 'image',
          alt: item.alt,
          driveId: item.src ? driveFileId(item.src) : null,
        });
        break;
    }
  }
  return tidy(runs);
}

const sameStyle = (a: TextRun, b: TextRun) =>
  a.bold === b.bold &&
  a.italic === b.italic &&
  a.strike === b.strike &&
  a.code === b.code &&
  a.link === b.link;

/** Joins runs of the same style, and cleans line breaks: no spaces around them, none at the ends. */
function tidy(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const run of runs) {
    const last = out.at(-1);
    if (run.type === 'text' && last?.type === 'text' && sameStyle(last, run)) {
      last.text += run.text;
    } else {
      out.push(run.type === 'text' ? { ...run } : run);
    }
  }
  for (const run of out) {
    if (run.type === 'text' && !run.code) run.text = run.text.replace(/[ \t]*\n[ \t]*/g, '\n');
  }
  const first = out[0];
  if (first?.type === 'text') first.text = first.text.replace(/^\s+/, '');
  const last = out.at(-1);
  if (last?.type === 'text') last.text = last.text.replace(/\s+$/, '');
  return out.filter((r) => r.type === 'image' || r.text !== '');
}

/**
 * The editor text as blocks for Word. Boards and stories first go through
 * `exportText`. HTML comments and link reference lines are left out; other
 * HTML stays as its text.
 */
export function wordBlocks(text: string): Block[] {
  const doc = exportText(text);
  const state = EditorState.create({ doc, extensions: [markdownSupport()] });
  const tree = ensureSyntaxTree(state, doc.length, 10_000);
  if (!tree) return doc.trim() ? [paragraph([{ type: 'text', text: doc.trim() }])] : [];
  const refs = linkReferences(state);
  const slice = (from: number, to: number) => doc.slice(from, to);
  const inline = (node: SyntaxNode, from = node.from, to = node.to) =>
    toRuns(parseInline(state, node, from, to, refs));
  const blocks: Block[] = [];
  let lists = 0;

  function paragraph(runs: Run[], quote = false, indent = 0): Block {
    return { type: 'paragraph', runs, quote, indent };
  }

  function code(node: SyntaxNode) {
    const lines = slice(node.from, node.to).split('\n');
    let body: string[];
    if (node.name === 'FencedCode') {
      // The fence's own indentation (in a list item) comes off every line.
      const indent = (
        doc.slice(doc.lastIndexOf('\n', node.from - 1) + 1, node.from).match(/^ */)?.[0] ?? ''
      ).length;
      body = lines.slice(1);
      if (body.length && /^\s*(`{3,}|~{3,})\s*$/.test(body.at(-1)!)) body.pop();
      body = body.map((l) => l.replace(new RegExp(`^ {0,${indent}}`), ''));
    } else if (node.name === 'Frontmatter') {
      body = lines;
    } else {
      body = lines.map((l, i) => (i === 0 ? l : l.replace(/^ {0,4}/, '')));
    }
    blocks.push({ type: 'code', text: body.join('\n').replace(/^\uFEFF/, '') });
  }

  function walk(node: SyntaxNode, quote: boolean, level: number) {
    const name = node.name;
    const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name);
    if (heading) {
      const marks = node.getChildren('HeaderMark');
      let from = node.from;
      let to = node.to;
      if (name.startsWith('ATX')) {
        if (marks[0]) from = marks[0].to;
        if (marks.length > 1) to = marks.at(-1)!.from;
      } else if (marks[0]) {
        to = marks[0].from;
      }
      const lvl = Number(heading[1]) as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level: lvl, runs: inline(node, from, to) });
    } else if (name === 'Paragraph') {
      const runs = inline(node);
      if (runs.length) blocks.push(paragraph(runs, quote, level));
    } else if (name === 'Blockquote') {
      for (let c = node.firstChild; c; c = c.nextSibling) walk(c, true, level);
    } else if (name === 'BulletList' || name === 'OrderedList') {
      const list = ++lists;
      for (let item = node.firstChild; item; item = item.nextSibling) {
        if (item.name === 'ListItem') listItem(item, name === 'OrderedList', list, quote, level);
      }
    } else if (name === 'FencedCode' || name === 'CodeBlock' || name === 'Frontmatter') {
      code(node);
    } else if (name === 'HorizontalRule') {
      blocks.push({ type: 'rule' });
    } else if (name === 'Table') {
      const table = parseTable(state, node, refs);
      if (table) {
        blocks.push({
          type: 'table',
          align: table.align,
          head: table.head.map((cell) => toRuns(cell)),
          rows: table.rows.map((row) => row.map((cell) => toRuns(cell))),
        });
      }
    } else if (name === 'HTMLBlock' || name === 'ProcessingInstructionBlock') {
      const text = slice(node.from, node.to).trim();
      if (text) blocks.push(paragraph([{ type: 'text', text }], quote, level));
    }
    // CommentBlock, LinkReference: not shown in the editor either.
  }

  function listItem(
    item: SyntaxNode,
    ordered: boolean,
    list: number,
    quote: boolean,
    level: number,
  ) {
    let first = true;
    const push = (task: boolean | null, runs: Run[]) =>
      blocks.push({ type: 'listItem', level, ordered, list, task, runs, quote });
    for (let c = item.firstChild; c; c = c.nextSibling) {
      if (c.name === 'ListMark') continue;
      if (first && c.name === 'Task') {
        const marker = c.getChild('TaskMarker');
        const done = marker ? /x/i.test(slice(marker.from, marker.to)) : false;
        push(done, inline(c, marker ? marker.to : c.from));
      } else if (first && c.name === 'Paragraph') {
        push(null, inline(c));
      } else {
        if (first) push(null, []);
        walk(c, quote, level + 1);
      }
      first = false;
    }
    if (first) push(null, []);
  }

  for (let c = tree.topNode.firstChild; c; c = c.nextSibling) walk(c, false, 0);
  return blocks;
}
