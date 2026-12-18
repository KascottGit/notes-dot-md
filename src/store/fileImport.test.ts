import { describe, expect, it } from 'vitest';
import { fakeDrive } from '../drive/fakeDrive';
import { ensureFolders, type Note } from '../drive/notes';
import { IMPORT_MAX_BYTES, planImport, runImport, type ImportItem } from './fileImport';

const item = (path: string, text = 'x', size = text.length): ImportItem<string> => {
  const parts = path.split('/');
  return { file: text, name: parts.at(-1)!, size, dirs: parts.slice(0, -1) };
};

const categories = [
  { id: 'general', name: 'General' },
  { id: 'work', name: 'Work' },
];

describe('planImport', () => {
  it('takes markdown and text files, titled after the file name, in the selected category', () => {
    const plan = planImport(
      [item('a.md'), item('b.markdown'), item('c.TXT'), item('d.pdf'), item('e.png')],
      categories,
      'work',
      () => [],
    );
    expect(plan.notes.map((n) => [n.title, n.target])).toEqual([
      ['a', { id: 'work' }],
      ['b', { id: 'work' }],
      ['c', { id: 'work' }],
    ]);
  });

  it('adds (2) on clashes with the category and with each other', () => {
    const plan = planImport([item('Plan.md'), item('plan.txt')], categories, 'work', (id) =>
      id === 'work' ? ['Plan.md'] : [],
    );
    expect(plan.notes.map((n) => n.title)).toEqual(['Plan (2)', 'plan (3)']);
  });

  it('cleans titles like any note name', () => {
    const plan = planImport([item('a: b?.md')], categories, 'general', () => []);
    expect(plan.notes[0]!.title).toBe('a b');
  });

  it('makes top-level folders categories, reusing one with the same name in any case', () => {
    const plan = planImport(
      [
        item('root.md'),
        item('work/a.md'),
        item('Ideas/b.md'),
        item('ideas/deep/er/c.md'),
        item('Ideas/c.md'),
      ],
      categories,
      'general',
      () => [],
    );
    expect(plan.newCategories).toEqual(['Ideas']);
    expect(plan.notes.map((n) => [n.title, n.target])).toEqual([
      ['root', { id: 'general' }],
      ['a', { id: 'work' }],
      ['b', { newCategory: 'Ideas' }],
      ['c', { newCategory: 'Ideas' }],
      ['c (2)', { newCategory: 'Ideas' }],
    ]);
  });

  it('skips hidden files and folders', () => {
    const plan = planImport(
      [item('.obsidian/app.md'), item('a/.git/x.md'), item('.hidden.md'), item('ok.md')],
      categories,
      'general',
      () => [],
    );
    expect(plan.notes.map((n) => n.title)).toEqual(['ok']);
    expect(plan.newCategories).toEqual([]);
  });

  it('names files over 1 MB instead of importing them', () => {
    const plan = planImport(
      [item('big.md', 'x', IMPORT_MAX_BYTES + 1), item('small.md')],
      categories,
      'general',
      () => [],
    );
    expect(plan.tooBig).toEqual(['big.md']);
    expect(plan.notes.map((n) => n.title)).toEqual(['small']);
  });
});

describe('runImport', () => {
  it('creates each note with its exact text, type and preview, and new categories', async () => {
    const { drive, files } = fakeDrive();
    const { rootId, defaultId } = await ensureFolders(drive);
    const board = '<!-- notes.md:board -->\n# To do\n## Card\n';
    const plan = planImport(
      [item('a.md', '# Hi\r\nthere  \n'), item('Ideas/b.md', board), item('Ideas/bad.md', 'FAIL')],
      [{ id: defaultId, name: 'General' }],
      defaultId,
      () => [],
    );
    const created: Note[] = [];
    const progress: number[] = [];
    const result = await runImport(plan, {
      drive,
      rootId,
      read: async (text) => {
        if (text === 'FAIL') throw new Error('unreadable');
        return text;
      },
      createdCategory: () => {},
      created: (note) => created.push(note),
      progress: (done) => progress.push(done),
    });

    expect(result.failed).toEqual(['bad.md']);
    expect(result.categories.map((c) => c.name)).toEqual(['Ideas']);
    expect(progress).toEqual([1, 2, 3]);
    const a = result.notes.find((n) => n.title === 'a')!;
    const b = result.notes.find((n) => n.title === 'b')!;
    expect(files.get(a.id)!.content).toBe('# Hi\r\nthere  \n');
    expect(a.folderId).toBe(defaultId);
    expect(a.appProperties['preview']).toBe('Hi there');
    expect(files.get(b.id)!.content).toBe(board);
    expect(b.folderId).toBe(result.categories[0]!.id);
    expect(b.appProperties['type']).toBe('board');
    expect(created).toHaveLength(2);
  });
});
