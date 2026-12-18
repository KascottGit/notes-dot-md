import { readFileSync } from 'node:fs';
import mammoth from 'mammoth';
import { describe, expect, it } from 'vitest';
import { wordFile } from '../ui/wordFiles';
import {
  asBoard,
  asStory,
  fillImages,
  MAX_WORD_BYTES,
  readWordDocument,
  wordFileProblem,
  wordMarkdown,
  type WordNode,
  type WordNote,
} from './wordImport';

// Hand-built trees, shaped like mammoth's.
const text = (value: string): WordNode => ({ type: 'text', value });
const run = (value: string, props: Partial<WordNode> = {}): WordNode => ({
  type: 'run',
  children: [text(value)],
  ...props,
});
const para = (children: WordNode[], props: Partial<WordNode> = {}): WordNode => ({
  type: 'paragraph',
  children,
  ...props,
});
const p = (value: string, props: Partial<WordNode> = {}) => para([run(value)], props);
const heading = (level: number, value: string) => p(value, { styleName: `Heading ${level}` });
const item = (value: string, level = 0, isOrdered = false) =>
  p(value, { numbering: { level: String(level), isOrdered } });
const cell = (children: WordNode[], props: Partial<WordNode> = {}): WordNode => ({
  type: 'tableCell',
  children,
  colSpan: 1,
  rowSpan: 1,
  ...props,
});
const row = (...cells: WordNode[]): WordNode => ({ type: 'tableRow', children: cells });
const image = (alt: string, contentType = 'image/png'): WordNode => ({
  type: 'image',
  altText: alt,
  contentType,
  readAsArrayBuffer: async () => new ArrayBuffer(1),
});

const md = (children: WordNode[], notes: WordNote[] = []) => wordMarkdown({ children, notes }).text;

describe('wordMarkdown', () => {
  it('turns Heading 1–6 and Title into # to ######', () => {
    expect(
      md([
        p('Plan', { styleName: 'Title' }),
        ...[1, 2, 3, 4, 5, 6].map((n) => heading(n, `H${n}`)),
        p('Body'),
      ]),
    ).toBe('# Plan\n\n# H1\n\n## H2\n\n### H3\n\n#### H4\n\n##### H5\n\n###### H6\n\nBody\n');
  });

  it('keeps bold, italic, strikethrough, code and links', () => {
    const tree = [
      para([
        run('Some '),
        run('bold', { isBold: true }),
        run(' and '),
        run('both ', { isBold: true, isItalic: true }),
        run('italic', { isItalic: true }),
        run(', '),
        run('gone', { isStrikethrough: true }),
        run(', '),
        run('x = 1', { font: 'Courier New' }),
        run(', '),
        run('y', { styleName: 'Inline Code' }),
        run(' and a '),
        { type: 'hyperlink', href: 'https://example.com/a', children: [run('link')] },
        run('.'),
      ]),
    ];
    expect(md(tree)).toBe(
      'Some **bold** and ***both*** *italic*, ~~gone~~, `x = 1`, `y` and a [link](https://example.com/a).\n',
    );
  });

  it('escapes text that markdown would read as formatting', () => {
    expect(md([p('# not a heading'), p('2 * 3 and a_b and _c_ [x](y)'), p('- no')])).toBe(
      '\\# not a heading\n\n2 \\* 3 and a_b and \\_c\\_ [x]\\(y)\n\n\\- no\n',
    );
  });

  it('turns a paragraph of only code into a fenced block, joining neighbours', () => {
    expect(
      md([
        p('Before'),
        para([run('let a = 1;', { font: 'Consolas' })]),
        para([run('a++;', { font: 'Menlo' })]),
        p('After'),
      ]),
    ).toBe('Before\n\n```\nlet a = 1;\na++;\n```\n\nAfter\n');
  });

  it('nests bulleted and numbered lists', () => {
    expect(
      md([
        item('Clothes'),
        item('Socks', 1),
        item('Wool', 2),
        item('Tickets'),
        p('Then'),
        item('First', 0, true),
        item('Sub', 1, true),
        item('Second', 0, true),
      ]),
    ).toBe(
      '- Clothes\n  - Socks\n    - Wool\n- Tickets\n\nThen\n\n1. First\n   1. Sub\n2. Second\n',
    );
  });

  it('turns Word checkboxes and box characters in list items into tasks', () => {
    expect(
      md([
        para([{ type: 'checkbox', checked: true }, run(' Passport')]),
        para([{ type: 'checkbox', checked: false }, run(' Charger')]),
        item('☐ Book'),
        item('☒ Pay'),
        item('☑ Pack', 1),
        p('☐ not a list'),
      ]),
    ).toBe('- [x] Passport\n- [ ] Charger\n- [ ] Book\n- [x] Pay\n  - [x] Pack\n\n☐ not a list\n');
  });

  it('makes tables GFM tables: first row as header, merged cells split, breaks as spaces', () => {
    const table: WordNode = {
      type: 'table',
      children: [
        row(cell([p('Item')]), cell([p('Price')]), cell([p('Note')])),
        row(
          cell([p('Train'), p('return')], { rowSpan: 2 }),
          cell([para([run('40'), { type: 'break', breakType: 'line' }, run('EUR')])]),
          cell([p('a|b')]),
        ),
        row(cell([p('12')]), cell([p('')])),
        row(cell([p('Total')], { colSpan: 3 })),
      ],
    };
    expect(md([table])).toBe(
      [
        '| Item | Price | Note |',
        '| --- | --- | --- |',
        '| Train return | 40 EUR | a\\|b |',
        '|  | 12 |  |',
        '| Total |  |  |',
        '',
      ].join('\n'),
    );
  });

  it('puts footnotes as numbered paragraphs after a --- at the end', () => {
    const ref = (id: string): WordNode => ({
      type: 'noteReference',
      noteType: 'footnote',
      noteId: id,
    });
    const note = (id: string, value: string): WordNote => ({
      noteType: 'footnote',
      noteId: id,
      body: [p(value)],
    });
    expect(
      md(
        [para([run('One'), ref('7')]), para([run('Two'), ref('3')])],
        [note('3', 'Second.'), note('7', 'First.')],
      ),
    ).toBe('One[1]\n\nTwo[2]\n\n---\n\n1. First.\n2. Second.\n');
  });

  it('puts each image on a line of its own, as a placeholder', () => {
    const result = wordMarkdown({
      children: [
        para([run('Before '), { type: 'run', children: [image('Map')] }, run(' after')]),
        { ...item('Photo'), children: [run('Photo'), image('Cat', 'image/jpeg')] },
      ],
      notes: [],
    });
    expect(result.text).toBe(
      'Before\n\n![Map](word-image:0)\n\nafter\n\n- Photo\n  ![Cat](word-image:1)\n',
    );
    expect(result.images.map((i) => [i.alt, i.contentType])).toEqual([
      ['Map', 'image/png'],
      ['Cat', 'image/jpeg'],
    ]);
  });

  it('keeps lines that look like markdown as text, in paragraphs, list items and headings', () => {
    const br: WordNode = { type: 'break', breakType: 'line' };
    expect(
      md([
        p('---'),
        item('1. Step one'),
        item('# not a heading'),
        para([run('Title'), br, run('more')], { styleName: 'Heading 1' }),
        para([{ type: 'hyperlink', href: 'https://a.b', children: [run('see [1] here')] }]),
      ]),
    ).toBe(
      '\\---\n\n- 1\\. Step one\n- \\# not a heading\n\n# Title more\n\n[see \\[1\\] here](https://a.b)\n',
    );
  });

  it('fences code with more backticks than it holds, and keeps images in code paragraphs', () => {
    const code = (value: string) => para([run(value, { font: 'Consolas' })]);
    const result = wordMarkdown({
      children: [code('```js'), para([run('x'), image('Chart')], { styleName: 'Source Code' })],
      notes: [],
    });
    expect(result.text).toBe('````\n```js\nx\n````\n\n![Chart](word-image:0)\n');
    expect(result.images).toHaveLength(1);
  });

  it('leaves out empty paragraphs, page breaks and comments', () => {
    expect(
      md([
        p(''),
        para([run('A'), { type: 'break', breakType: 'page' }, { type: 'commentReference' }]),
        p('   '),
        p('B'),
      ]),
    ).toBe('A\n\nB\n');
  });
});

describe('fillImages', () => {
  const text = 'Before\n\n![Map](word-image:0)\n\nafter\n\n- Photo\n  ![Cat](word-image:1)\n';

  it('puts the image lines in', () => {
    expect(fillImages(text, (i, alt) => `![${alt}](id${i})`)).toBe(
      'Before\n\n![Map](id0)\n\nafter\n\n- Photo\n  ![Cat](id1)\n',
    );
  });

  it('removes images left out without leaving blank lines behind', () => {
    expect(fillImages(text, () => null)).toBe('Before\n\nafter\n\n- Photo\n');
    expect(fillImages('![a](word-image:0)\n\nText\n', () => null)).toBe('Text\n');
    expect(fillImages('Text\n\n![a](word-image:0)\n', () => null)).toBe('Text\n');
  });
});

describe('asBoard and asStory', () => {
  it('Heading 1s become columns and Heading 2s cards, text before them the top text', () => {
    const text = 'Intro\n\n# Todo\n\n## Pack\n### Details\nSocks\n\n# Done\n';
    expect(asBoard(text)).toBe(`<!-- notes.md:board -->\n\n${text}`);
  });

  it('puts a # Todo column in front of Heading 2s before any Heading 1', () => {
    expect(asBoard('Intro\n\n## Pack\n\n## Book\n\n# Done\n\n## Rest\n')).toBe(
      '<!-- notes.md:board -->\n\nIntro\n\n# Todo\n\n## Pack\n\n## Book\n\n# Done\n\n## Rest\n',
    );
  });

  it('with no Heading 2, each Heading 1 is a column with its text', () => {
    expect(asBoard('# Ideas\nSome text\n\n# Later\n```\n## not a card\n```\n')).toBe(
      '<!-- notes.md:board -->\n\n# Ideas\nSome text\n\n# Later\n```\n## not a card\n```\n',
    );
  });

  it('a story: the marker on top', () => {
    expect(asStory('Logline\n\n# Act one\n\n## Scene\n')).toBe(
      '<!-- notes.md:story -->\n\nLogline\n\n# Act one\n\n## Scene\n',
    );
  });
});

describe('wordFileProblem', () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04]);

  it('takes a zip file up to 20 MB', () => {
    expect(wordFileProblem(1000, zip)).toBeNull();
    expect(wordFileProblem(MAX_WORD_BYTES, zip)).toBeNull();
  });

  it('refuses files over 20 MB', () => {
    expect(wordFileProblem(MAX_WORD_BYTES + 1, zip)).toMatch(/larger than 20 MB/);
  });

  it('refuses a file that is not a zip (old .doc, password-protected)', () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]);
    expect(wordFileProblem(1000, ole)).toMatch(/old \.doc or password-protected/);
    expect(wordFileProblem(0, new Uint8Array())).not.toBeNull();
  });
});

describe('with mammoth', () => {
  it('reads the sample document', async () => {
    const buffer = readFileSync(new URL('./fixtures/sample.docx', import.meta.url));
    const result = wordMarkdown(await readWordDocument(mammoth, { buffer }));
    expect(result.text).toBe(
      [
        '# Trip plan',
        '',
        'Some **bold**, *italic*, ~~gone~~ and `code` with a [link](https://example.com).[1]',
        '',
        'Changes kept.',
        '',
        '## Packing',
        '',
        '- Clothes',
        '  - Socks',
        '- Tickets',
        '1. First',
        '2. Second',
        '- [x] Passport',
        '- [ ] Charger',
        '',
        '### Costs',
        '',
        '| Item | Price |',
        '| --- | --- |',
        '| Train return | 40 |',
        '| Total |  |',
        '',
        '![Map](word-image:0)',
        '',
        '---',
        '',
        '1. A footnote.',
        '',
      ].join('\n'),
    );
    expect(result.images).toHaveLength(1);
    expect(result.images[0]!.contentType).toBe('image/png');
    expect(new Uint8Array(await result.images[0]!.read()).slice(1, 4)).toEqual(
      new Uint8Array([0x50, 0x4e, 0x47]),
    );
  });

  it('gives back the headings and lists of a note exported as Word', async () => {
    const note =
      '# Plan\n\n## Pack\n\n- Clothes\n  - Socks\n- [x] Passport\n\n1. One\n2. Two\n\n### Later\n\nText\n';
    const blob = await wordFile(note, 'Plan');
    const buffer = Buffer.from(await blob.arrayBuffer());
    const back = wordMarkdown(await readWordDocument(mammoth, { buffer })).text;
    expect(back).toBe(
      '# Plan\n\n## Pack\n\n- Clothes\n  - Socks\n- [x] Passport\n1. One\n2. Two\n\n### Later\n\nText\n',
    );
  });
});
