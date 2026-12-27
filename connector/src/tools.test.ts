import { describe, expect, it } from 'vitest';
import { createDriveClient } from '../../src/drive/client';
import { fakeDrive } from '../../src/drive/fakeDrive';
import { FOLDER_MIME } from '../../src/drive/notes';
import { BOARD_MARKER, NEW_BOARD_TEXT, STORY_MARKER } from '../../src/editor/board';
import { NEW_STORY_TEXT } from '../../src/editor/story';
import {
  addCardTool,
  addChapterTool,
  addTileTool,
  appendToNoteTool,
  checkTaskTool,
  createNoteTool,
  listNotesTool,
  moveCardTool,
  moveTileTool,
  NO_NOTES_FOLDER,
  NOT_A_NOTE,
  NOTE_CHANGING,
  readNoteTool,
  replaceInNoteTool,
  searchNotesTool,
  updateCardTool,
  updateTileTool,
} from './tools';

const BOARD = `${BOARD_MARKER}

# To do

## Write intro
#work 📅 2026-12-31

- [x] outline
- [ ] draft

# Done

## Ship it
`;

const STORY = `${STORY_MARKER}
A short logline.

## Opening #mood

# Chapter one

## The call #plot
`;

function drive() {
  return fakeDrive([
    { id: 'notes', name: 'Notes', mimeType: FOLDER_MIME, parents: ['root'] },
    { id: 'general', name: 'General', mimeType: FOLDER_MIME, parents: ['notes'] },
    { id: 'work', name: 'Work', mimeType: FOLDER_MIME, parents: ['notes'] },
    { id: 'att', name: '.attachments', mimeType: FOLDER_MIME, parents: ['notes'] },
    {
      id: 'n1',
      name: 'Groceries.md',
      parents: ['general'],
      content: '- [ ] milk\r\n- [x] eggs  \n',
      appProperties: { preview: 'milk eggs' },
    },
    {
      id: 'b1',
      name: 'Plan.md',
      parents: ['work'],
      content: BOARD,
      appProperties: { type: 'board' },
    },
    {
      id: 's1',
      name: 'Tale.md',
      parents: ['work'],
      content: STORY,
      appProperties: { type: 'story' },
    },
    { id: 'gone', name: 'Old.md', parents: ['general'], trashed: true, content: 'x' },
    { id: 'outside', name: 'Elsewhere.md', parents: ['root'], content: 'x' },
    { id: 'img', name: 'pic.png', mimeType: 'image/png', parents: ['att'] },
    {
      id: 'doc',
      name: 'Doc',
      mimeType: 'application/vnd.google-apps.document',
      parents: ['general'],
    },
  ]);
}

describe('list_notes', () => {
  it('lists categories and notes, newest first', async () => {
    const result = await listNotesTool(drive().drive, {});
    expect(result.categories).toEqual(['General', 'Work']);
    expect(result.notes.map((n) => n.id)).toEqual(['s1', 'b1', 'n1']);
    expect(result.notes[2]).toEqual({
      id: 'n1',
      title: 'Groceries',
      category: 'General',
      kind: 'note',
      modified: expect.any(String),
      preview: 'milk eggs',
    });
    expect(result.notes.map((n) => n.kind)).toEqual(['story', 'board', 'note']);
  });

  it('filters by category name, any case', async () => {
    const result = await listNotesTool(drive().drive, { category: 'work' });
    expect(result.categories).toEqual(['Work']);
    expect(result.notes.map((n) => n.id)).toEqual(['s1', 'b1']);
  });

  it('names the categories when one is not found', async () => {
    await expect(listNotesTool(drive().drive, { category: 'Nope' })).rejects.toThrow(
      'Categories: General, Work.',
    );
  });

  it('says to open the app once when there is no Notes folder', async () => {
    await expect(listNotesTool(fakeDrive().drive, {})).rejects.toThrow(NO_NOTES_FOLDER);
    await expect(readNoteTool(fakeDrive().drive, { id: 'n1' })).rejects.toThrow(NO_NOTES_FOLDER);
  });

  it('only reads, never writes', async () => {
    const fake = drive();
    await listNotesTool(fake.drive, {});
    await readNoteTool(fake.drive, { id: 'b1' });
    expect(fake.calls.every((c) => c.method === 'GET')).toBe(true);
  });
});

describe('read_note', () => {
  it('returns the text byte for byte', async () => {
    const result = await readNoteTool(drive().drive, { id: 'n1' });
    expect(result).toEqual({
      id: 'n1',
      title: 'Groceries',
      category: 'General',
      kind: 'note',
      text: '- [ ] milk\r\n- [x] eggs  \n',
    });
  });

  it("returns a board's columns and cards", async () => {
    const result = await readNoteTool(drive().drive, { id: 'b1' });
    expect(result.kind).toBe('board');
    expect(result.text).toBe(BOARD);
    expect(result.columns).toEqual([
      {
        title: 'To do',
        archive: false,
        cards: [
          { title: 'Write intro', due: '2026-12-31', tags: ['work'], tasks: { done: 1, total: 2 } },
        ],
      },
      {
        title: 'Done',
        archive: false,
        cards: [{ title: 'Ship it', due: null, tags: [], tasks: { done: 0, total: 0 } }],
      },
    ]);
  });

  it("returns a story's chapters and tiles", async () => {
    const result = await readNoteTool(drive().drive, { id: 's1' });
    expect(result.kind).toBe('story');
    expect(result.text).toBe(STORY);
    expect(result.chapters).toEqual([
      { title: null, tiles: [{ title: 'Opening #mood', tag: 'mood' }] },
      { title: 'Chapter one', tiles: [{ title: 'The call #plot', tag: 'plot' }] },
    ]);
  });

  it('takes the kind from the text, not the mark on the file', async () => {
    const fake = drive();
    fake.files.get('n1')!.content = BOARD;
    expect((await readNoteTool(fake.drive, { id: 'n1' })).kind).toBe('board');
    fake.files.get('b1')!.content = 'plain now';
    const plain = await readNoteTool(fake.drive, { id: 'b1' });
    expect(plain.kind).toBe('note');
    expect(plain.columns).toBeUndefined();
  });

  it('refuses ids that are not notes in a category', async () => {
    const d = drive().drive;
    for (const id of ['outside', 'general', 'notes', 'gone', 'img', 'doc', 'missing', '../x']) {
      await expect(readNoteTool(d, { id }), id).rejects.toThrow(NOT_A_NOTE);
    }
  });
});

/** A drive whose note `id` is changed by "someone else" right before each version check. */
function racing(fake: ReturnType<typeof drive>, id: string, times: number) {
  let left = times;
  const fetchFn: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    if (
      left > 0 &&
      url.pathname.endsWith(`/${id}`) &&
      url.searchParams.get('fields') === 'version,modifiedTime'
    ) {
      left--;
      const f = fake.files.get(id)!;
      f.content = `elsewhere ${times - left}\n${f.content}`;
      f.version++;
    }
    return fake.fetch(input, init);
  };
  return createDriveClient({ getToken: async () => 'token', invalidate: () => {} }, fetchFn);
}

const writes = (fake: ReturnType<typeof drive>) => fake.calls.filter((c) => c.method !== 'GET');

describe('writes', () => {
  it('keeps the file id and changes only the named lines', async () => {
    const fake = drive();
    const count = fake.files.size;
    const r = await checkTaskTool(fake.drive, { id: 'n1', task: 'milk', done: true });
    expect(r).toEqual({
      id: 'n1',
      title: 'Groceries',
      kind: 'note',
      modified: fake.files.get('n1')!.modifiedTime,
      change: 'Ticked: milk',
    });
    expect(fake.files.get('n1')!.content).toBe('- [x] milk\r\n- [x] eggs  \n');
    expect(fake.files.size).toBe(count);
    expect(writes(fake)).toHaveLength(1);
  });

  it('updates preview and type in the same request', async () => {
    const fake = drive();
    await replaceInNoteTool(fake.drive, { id: 'n1', old_text: '- [ ] milk', new_text: 'Bread' });
    const saves = writes(fake);
    expect(saves).toHaveLength(1);
    expect(saves[0]!.url.searchParams.get('uploadType')).toBe('multipart');
    expect(fake.files.get('n1')!.appProperties?.['preview']).toMatch(/^Bread/);

    await replaceInNoteTool(fake.drive, {
      id: 'b1',
      old_text: '- [ ] draft',
      new_text: '- [x] draft',
    });
    expect(fake.files.get('b1')!.appProperties?.['preview']).toBe('To do 1 · Done 1');
  });

  it('starts over from the new text when the note changes before saving', async () => {
    const fake = drive();
    const d = racing(fake, 'n1', 2);
    await appendToNoteTool(d, { id: 'n1', text: '- [ ] tea' });
    expect(fake.files.get('n1')!.content).toBe(
      'elsewhere 2\nelsewhere 1\n- [ ] milk\r\n- [x] eggs  \r\n\r\n- [ ] tea\n',
    );
    expect(writes(fake)).toHaveLength(1);
  });

  it('fails with nothing saved after three changes in a row', async () => {
    const fake = drive();
    const d = racing(fake, 'n1', 3);
    await expect(checkTaskTool(d, { id: 'n1', task: 'milk', done: true })).rejects.toThrow(
      NOTE_CHANGING,
    );
    expect(writes(fake)).toHaveLength(0);
  });

  it('refuses a place that is gone, and saves nothing', async () => {
    const fake = drive();
    await expect(
      replaceInNoteTool(fake.drive, { id: 'n1', old_text: 'butter', new_text: 'x' }),
    ).rejects.toThrow('Read the note again');
    await expect(appendToNoteTool(fake.drive, { id: 'b1', text: 'x' })).rejects.toThrow('board');
    expect(writes(fake)).toHaveLength(0);
  });

  it('saves nothing when the task is already in that state', async () => {
    const fake = drive();
    const r = await checkTaskTool(fake.drive, { id: 'n1', task: 'eggs', done: true });
    expect(r.change).toBe('Already done: eggs');
    expect(writes(fake)).toHaveLength(0);
  });

  it('refuses ids outside Notes/ before reading anything', async () => {
    for (const id of ['outside', 'gone', 'general', '../x']) {
      const fake = drive();
      await expect(checkTaskTool(fake.drive, { id, task: 'x', done: true }), id).rejects.toThrow(
        NOT_A_NOTE,
      );
      expect(fake.calls.some((c) => c.url.searchParams.get('alt') === 'media')).toBe(false);
      expect(writes(fake)).toHaveLength(0);
    }
  });
});

describe('card and tile tools', () => {
  it('moves a card in one save, keeping the file id and updating the preview', async () => {
    const fake = drive();
    const r = await moveCardTool(fake.drive, {
      id: 'b1',
      card: 'write intro',
      to_column: 'Done',
      position: 'top',
    });
    expect(r).toEqual({
      id: 'b1',
      title: 'Plan',
      kind: 'board',
      modified: fake.files.get('b1')!.modifiedTime,
      change: 'Moved: Write intro → Done, at the top',
    });
    expect(writes(fake)).toHaveLength(1);
    expect(fake.files.get('b1')!.content).toContain('# Done\n\n## Write intro\n');
    expect(fake.files.get('b1')!.appProperties?.['preview']).toBe('To do 0 · Done 2');
  });

  it('starts over on the new text when the board changes before saving', async () => {
    const fake = drive();
    let left = 1;
    const fetchFn: typeof fetch = async (input, init) => {
      const url = new URL(String(input));
      if (left > 0 && url.searchParams.get('fields') === 'version,modifiedTime') {
        left--;
        const f = fake.files.get('b1')!;
        f.content = f.content.replace('## Ship it\n', '## Ship it\nfrom the phone\n');
        f.version++;
      }
      return fake.fetch(input, init);
    };
    const d = createDriveClient({ getToken: async () => 'token', invalidate: () => {} }, fetchFn);
    await addCardTool(d, { id: 'b1', column: 'Done', title: 'Party', due: '2027-01-02' });
    expect(fake.files.get('b1')!.content).toMatch(
      /## Ship it\nfrom the phone\n\n## Party\n📅 2027-01-02\n$/,
    );
    expect(writes(fake)).toHaveLength(1);
  });

  it('edits cards and tiles, and refuses the wrong kind with nothing saved', async () => {
    const fake = drive();
    await updateCardTool(fake.drive, { id: 'b1', card: 'Ship it', tag: 'release' });
    expect(fake.files.get('b1')!.content).toContain('## Ship it #release\n');
    await addTileTool(fake.drive, { id: 's1', chapter: 'chapter one', title: 'The road' });
    await moveTileTool(fake.drive, { id: 's1', tile: 'The road', to_chapter: '', position: 'top' });
    await updateTileTool(fake.drive, { id: 's1', tile: 'the road', tag: 'travel' });
    await addChapterTool(fake.drive, { id: 's1', title: 'Chapter two' });
    expect(fake.files.get('s1')!.content).toBe(`${STORY_MARKER}
A short logline.

## The road #travel

## Opening #mood

# Chapter one

## The call #plot

# Chapter two
`);
    const saved = writes(fake).length;
    await expect(addCardTool(fake.drive, { id: 's1', column: 'x', title: 'x' })).rejects.toThrow(
      'use the tile tools',
    );
    await expect(addTileTool(fake.drive, { id: 'n1', title: 'x' })).rejects.toThrow('not a story');
    expect(writes(fake)).toHaveLength(saved);
  });
});

describe('create_note', () => {
  it('creates a note in General, with " (2)" on a clash', async () => {
    const fake = drive();
    const a = await createNoteTool(fake.drive, { title: 'groceries', text: 'Tea and cake' });
    expect(a).toMatchObject({
      title: 'groceries (2)',
      category: 'General',
      kind: 'note',
      preview: 'Tea and cake',
    });
    expect(fake.files.get(a.id)!.parents).toEqual(['general']);
    expect(fake.files.get(a.id)!.content).toBe('Tea and cake');
  });

  it('creates boards and stories with their marker', async () => {
    const fake = drive();
    const b = await createNoteTool(fake.drive, {
      title: 'Sprint',
      category: 'work',
      kind: 'board',
    });
    expect(b).toMatchObject({
      category: 'Work',
      kind: 'board',
      preview: 'Todo 0 · Ongoing 0 · Done 0',
    });
    expect(fake.files.get(b.id)!.content).toBe(NEW_BOARD_TEXT);
    const s = await createNoteTool(fake.drive, { title: 'Tale', kind: 'story' });
    expect(fake.files.get(s.id)!.content).toBe(NEW_STORY_TEXT);
    expect(s.kind).toBe('story');
    const c = await createNoteTool(fake.drive, {
      title: 'B',
      kind: 'board',
      text: '# A\n\n## x\n',
    });
    expect(fake.files.get(c.id)!.content).toBe(`${BOARD_MARKER}\n\n# A\n\n## x\n`);
    const d = await createNoteTool(fake.drive, { title: 'C', text: `${STORY_MARKER}\n` });
    expect(d.kind).toBe('story');
    await expect(
      createNoteTool(fake.drive, { title: 'D', kind: 'note', text: `${BOARD_MARKER}\n` }),
    ).rejects.toThrow('board marker');
  });

  it('refuses an unknown category and makes no folder', async () => {
    const fake = drive();
    await expect(createNoteTool(fake.drive, { title: 'x', category: 'Nope' })).rejects.toThrow(
      'Categories: General, Work.',
    );
    expect(writes(fake)).toHaveLength(0);
    await createNoteTool(fake.drive, { title: 'x' });
    expect(
      fake.calls.some((c) => c.method === 'POST' && c.url.pathname === '/drive/v3/files'),
    ).toBe(false);
  });
});

describe('search_notes', () => {
  it('finds by text, newest first, and filters by category', async () => {
    const fake = drive();
    fake.files.get('b1')!.content += 'milk run\n';
    const all = await searchNotesTool(fake.drive, { query: 'milk' });
    expect(all.notes.map((n) => n.id)).toEqual(['b1', 'n1']);
    expect(all.notes[1]).toMatchObject({ title: 'Groceries', category: 'General' });
    const work = await searchNotesTool(fake.drive, { query: 'MILK', category: 'work' });
    expect(work.notes.map((n) => n.id)).toEqual(['b1']);
    expect((await searchNotesTool(fake.drive, { query: 'zebra' })).notes).toEqual([]);
    await expect(searchNotesTool(fake.drive, { query: ' ' })).rejects.toThrow('empty');
  });
});
