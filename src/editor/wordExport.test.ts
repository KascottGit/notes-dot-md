import { describe, expect, it } from 'vitest';
import { BOARD_MARKER, STORY_MARKER } from './board';
import { decodeEntity, exportText, wordBlocks, type Block } from './wordExport';

const t = (text: string, style = {}) => ({ type: 'text' as const, text, ...style });

describe('exportText', () => {
  it('leaves a note as it is', () => {
    expect(exportText('# Hi\n\ntext\n')).toBe('# Hi\n\ntext\n');
  });

  it('drops the board marker and the Archive column', () => {
    const board = `${BOARD_MARKER}\n\n# Todo\n\n## Card\n\n#work 📅 2026-12-24\n\n# Archive\n\n## Old\n\n# Done\n`;
    expect(exportText(board)).toBe('\n# Todo\n\n## Card\n\n#work 📅 2026-12-24\n\n# Done\n');
  });

  it('drops the story marker and keeps its chapters', () => {
    expect(exportText(`${STORY_MARKER}\n\nIntro\n\n# Archive\n\n## Tile\n`)).toBe(
      '\nIntro\n\n# Archive\n\n## Tile\n',
    );
  });
});

describe('wordBlocks', () => {
  it('headings 1 to 6, ATX and setext', () => {
    const blocks = wordBlocks('# One\n\n## Two ##\n\n###### Six\n\nSet\n===\n');
    expect(blocks).toEqual([
      { type: 'heading', level: 1, runs: [t('One')] },
      { type: 'heading', level: 2, runs: [t('Two')] },
      { type: 'heading', level: 6, runs: [t('Six')] },
      { type: 'heading', level: 1, runs: [t('Set')] },
    ]);
  });

  it('inline styles and links', () => {
    const [block] = wordBlocks(
      'a **b *c*** ~~d~~ `e` [f](https://x.org) [g](javascript:x) &amp; &#169;',
    );
    expect(block).toEqual({
      type: 'paragraph',
      quote: false,
      indent: 0,
      runs: [
        t('a '),
        t('b ', { bold: true }),
        t('c', { bold: true, italic: true }),
        t(' '),
        t('d', { strike: true }),
        t(' '),
        t('e', { code: true }),
        t(' '),
        t('f', { link: 'https://x.org' }),
        t(' g & ©'),
      ],
    });
  });

  it('line breaks inside a paragraph, without the indentation or quote marks', () => {
    expect(wordBlocks('one  \ntwo\\\nthree\nfour')[0]).toMatchObject({
      runs: [t('one\ntwo\nthree\nfour')],
    });
    expect(wordBlocks('> one\n> two')[0]).toEqual({
      type: 'paragraph',
      quote: true,
      indent: 0,
      runs: [t('one\ntwo')],
    });
  });

  it('nested bulleted and numbered lists, and tasks', () => {
    const blocks = wordBlocks('- a\n  - b\n    1. c\n    2. d\n- [ ] e\n- [x] f\n\n1. g\n');
    const items = blocks.map((b) =>
      b.type === 'listItem' ? [b.level, b.ordered, b.list, b.task, b.runs] : b,
    );
    expect(items).toEqual([
      [0, false, 1, null, [t('a')]],
      [1, false, 2, null, [t('b')]],
      [2, true, 3, null, [t('c')]],
      [2, true, 3, null, [t('d')]],
      [0, false, 1, false, [t('e')]],
      [0, false, 1, true, [t('f')]],
      [0, true, 4, null, [t('g')]],
    ]);
  });

  it('a second paragraph in a list item is indented under it', () => {
    expect(wordBlocks('- a\n\n  more\n')[1]).toEqual({
      type: 'paragraph',
      quote: false,
      indent: 1,
      runs: [t('more')],
    });
  });

  it('tables, code blocks and rules', () => {
    const blocks = wordBlocks(
      '| A | **B** |\n|:--|--:|\n| 1 |\n\n```js\nlet x;\n  y();\n```\n\n---\n\n    indented\n',
    );
    expect(blocks).toEqual<Block[]>([
      {
        type: 'table',
        align: ['left', 'right'],
        head: [[t('A')], [t('B', { bold: true })]],
        rows: [[[t('1')], []]],
      },
      { type: 'code', text: 'let x;\n  y();' },
      { type: 'rule' },
      { type: 'code', text: 'indented' },
    ]);
  });

  it('images: Drive images by id, others by alt text', () => {
    const [block] = wordBlocks(
      '![Photo](https://drive.google.com/file/d/abc_1/view)\n![x](https://example.com/a.png)',
    );
    expect(block).toMatchObject({
      runs: [
        { type: 'image', alt: 'Photo', driveId: 'abc_1' },
        t('\n'),
        { type: 'image', alt: 'x', driveId: null },
      ],
    });
  });

  it('leaves out comments and link references, keeps frontmatter as code', () => {
    const blocks = wordBlocks('---\ntitle: x\n---\n\n<!-- hidden -->\n\n[a]: https://x.org\n\n[a]');
    expect(blocks).toEqual([
      { type: 'code', text: '---\ntitle: x\n---' },
      { type: 'paragraph', quote: false, indent: 0, runs: [t('a', { link: 'https://x.org' })] },
    ]);
  });

  it('a board: columns and cards as headings 1 and 2, tags and due dates as text, no Archive', () => {
    const board = `${BOARD_MARKER}\n\n# Todo\n\n## Card\n\n#work 📅 2026-12-24\n\n# Archive\n\n## Old\n`;
    expect(wordBlocks(board)).toEqual([
      { type: 'heading', level: 1, runs: [t('Todo')] },
      { type: 'heading', level: 2, runs: [t('Card')] },
      { type: 'paragraph', quote: false, indent: 0, runs: [t('#work 📅 2026-12-24')] },
    ]);
  });

  it('a story: an untitled tile is an empty heading 2', () => {
    expect(wordBlocks(`${STORY_MARKER}\n\n# One\n\n##\n\ntext\n`)).toEqual([
      { type: 'heading', level: 1, runs: [t('One')] },
      { type: 'heading', level: 2, runs: [] },
      { type: 'paragraph', quote: false, indent: 0, runs: [t('text')] },
    ]);
  });
});

describe('decodeEntity', () => {
  it('named and numbered entities', () => {
    expect(decodeEntity('&lt;')).toBe('<');
    expect(decodeEntity('&#x1F600;')).toBe('😀');
    expect(decodeEntity('&nosuch;')).toBe('&nosuch;');
  });
});
