import { describe, expect, it } from 'vitest';
import { fakeDrive } from '../../src/drive/fakeDrive';
import { FOLDER_MIME } from '../../src/drive/notes';
import { BOARD_MARKER, STORY_MARKER } from '../../src/editor/board';
import { listNotesTool, NO_NOTES_FOLDER, NOT_A_NOTE, readNoteTool } from './tools';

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
