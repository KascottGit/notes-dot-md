import { describe, expect, it } from 'vitest';
import { BOARD_MARKER, STORY_MARKER } from '../../src/editor/board';
import {
  addCard,
  addChapter,
  addTile,
  moveCardTo,
  moveTileTo,
  updateCard,
  updateTile,
} from './cards';

const crlf = (s: string) => s.replace(/\n/g, '\r\n');

const BOARD = `${BOARD_MARKER}

# To do

## Write intro
#work 📅 2026-12-31

- [ ] draft

## Plan

# Ongoing

## Plan

# Done

## Ship it

# Archive

## Old
`;

const STORY = `${STORY_MARKER}
A short logline.

## Opening #mood

##

# Chapter one

## The call #plot

## The road

# Chapter two
`;

/** Lines of `after` that are not in `before` and the other way round, as a set difference. */
function changed(before: string, after: string): { added: string[]; removed: string[] } {
  const a = before.split('\n');
  const b = after.split('\n');
  const count = (lines: string[]) => {
    const m = new Map<string, number>();
    for (const l of lines) m.set(l, (m.get(l) ?? 0) + 1);
    return m;
  };
  const diff = (x: string[], y: string[]) => {
    const left = count(y);
    return x.filter((l) => {
      const n = left.get(l) ?? 0;
      if (n > 0) {
        left.set(l, n - 1);
        return false;
      }
      return true;
    });
  };
  return { added: diff(b, a).filter((l) => l.trim()), removed: diff(a, b).filter((l) => l.trim()) };
}

describe('add_card', () => {
  it('adds at the end of the column, with body, tag and due date', () => {
    const r = addCard(BOARD, {
      column: 'done',
      title: 'Party',
      body: '# Plan\n- [ ] cake',
      tag: 'fun',
      due: '2027-01-02',
    });
    expect(r.change).toBe('Added: Party → Done, at the end');
    expect(r.text).toContain(
      '## Ship it\n\n## Party #fun\n📅 2027-01-02\n\n### Plan\n- [ ] cake\n\n# Archive',
    );
    expect(changed(BOARD, r.text)).toEqual({
      added: ['## Party #fun', '📅 2027-01-02', '### Plan', '- [ ] cake'],
      removed: [],
    });
  });

  it('adds at the top and after a card', () => {
    const top = addCard(BOARD, { column: 'To do', title: 'First', position: 'top' });
    expect(top.text).toContain('# To do\n\n## First\n\n## Write intro');
    expect(top.change).toBe('Added: First → To do, at the top');
    const after = addCard(BOARD, { column: 'To do', title: 'Middle', after: 'write INTRO' });
    expect(after.text).toContain('- [ ] draft\n\n## Middle\n\n## Plan\n\n# Ongoing');
    expect(after.change).toBe('Added: Middle → To do, after "Write intro"');
  });

  it('works on \\r\\n notes and gives \\r\\n back', () => {
    const r = addCard(crlf(BOARD), {
      column: 'Done',
      title: 'Party',
      body: 'a\r\nb',
      due: '2027-01-02',
    });
    expect(r.text).toBe(
      crlf(
        addCard(BOARD, { column: 'Done', title: 'Party', body: 'a\nb', due: '2027-01-02' }).text,
      ),
    );
    expect(/(?<!\r)\n/.test(r.text)).toBe(false);
  });

  it('refuses Archive, a missing column, an empty title and a bad date', () => {
    expect(() => addCard(BOARD, { column: 'archive', title: 'x' })).toThrow('Archive');
    expect(() => addCard(BOARD, { column: 'Later', title: 'x' })).toThrow(
      'There is no column "Later". Columns: "To do", "Ongoing", "Done".',
    );
    expect(() => addCard(BOARD, { column: 'Done', title: '  ' })).toThrow('title is empty');
    expect(() => addCard(BOARD, { column: 'Done', title: 'x', due: '2027-02-30' })).toThrow(
      'YYYY-MM-DD',
    );
    expect(() => addCard(BOARD, { column: 'Done', title: 'x', after: 'Nope' })).toThrow(
      'There is no card "Nope" in "Done" to go after',
    );
    expect(() => addCard(BOARD, { column: 'Done', title: 'x', tag: 'two words' })).toThrow(
      'not a tag',
    );
  });

  it('refuses a story and a plain note', () => {
    expect(() => addCard(STORY, { column: 'Chapter one', title: 'x' })).toThrow(
      'This note is a story; use the tile tools.',
    );
    expect(() => addCard('just text', { column: 'x', title: 'x' })).toThrow('not a board');
  });
});

describe('move_card', () => {
  it('moves a card found with or without its column, changing only its lines', () => {
    const r = moveCardTo(BOARD, { card: 'write intro', to_column: 'Done', position: 'top' });
    expect(r.change).toBe('Moved: Write intro → Done, at the top');
    expect(r.text).toContain(
      '# Done\n\n## Write intro\n#work 📅 2026-12-31\n\n- [ ] draft\n\n## Ship it',
    );
    expect(changed(BOARD, r.text)).toEqual({ added: [], removed: [] });
    const scoped = moveCardTo(BOARD, {
      card: 'Write intro',
      column: 'To do',
      to_column: 'Done',
      position: 'top',
    });
    expect(scoped.text).toBe(r.text);
  });

  it('places at the end and after a card; reorders in a column', () => {
    const end = moveCardTo(BOARD, { card: 'Ship it', to_column: 'to do' });
    expect(end.text).toContain('## Plan\n\n## Ship it\n\n# Ongoing');
    const after = moveCardTo(BOARD, {
      card: 'Plan',
      column: 'To do',
      to_column: 'To do',
      position: 'top',
    });
    expect(after.text).toContain('# To do\n\n## Plan\n\n## Write intro');
    const same = moveCardTo(BOARD, {
      card: 'Plan',
      column: 'To do',
      to_column: 'To do',
      after: 'Write intro',
    });
    expect(same.text).toBe(BOARD);
    expect(same.change).toBe('Already there: Plan');
  });

  it('says where a repeated title is, and refuses a missing one', () => {
    expect(() => moveCardTo(BOARD, { card: 'plan', to_column: 'Done' })).toThrow(
      'There are 2 cards "plan", in "To do", "Ongoing". Give the column to say which.',
    );
    expect(() => moveCardTo(BOARD, { card: 'Nope', to_column: 'Done' })).toThrow(
      'There is no card "Nope". Nothing was saved. Read the note again',
    );
    expect(() => moveCardTo(BOARD, { card: 'Nope', column: 'Done', to_column: 'Done' })).toThrow(
      'There is no card "Nope" in "Done"',
    );
  });

  it('archives by moving to Archive, and leaves archived cards alone', () => {
    const r = moveCardTo(BOARD, { card: 'Ship it', to_column: 'archive' });
    expect(r.change).toBe('Archived: Ship it');
    expect(r.text).toContain('# Archive\n\n## Old\n\n## Ship it\n');
    expect(changed(BOARD, r.text)).toEqual({ added: [], removed: [] });
    const noArchive = BOARD.slice(0, BOARD.indexOf('# Archive'));
    expect(moveCardTo(noArchive, { card: 'Ship it', to_column: 'Archive' }).text).toMatch(
      /# Archive\n\n## Ship it\n$/,
    );
    expect(() => moveCardTo(BOARD, { card: 'Old', to_column: 'Done' })).toThrow('archived');
    expect(() => moveCardTo(BOARD, { card: 'Old', column: 'Archive', to_column: 'Done' })).toThrow(
      /archived/i,
    );
  });

  it('works on \\r\\n notes', () => {
    const r = moveCardTo(crlf(BOARD), { card: 'Ship it', to_column: 'To do', position: 'top' });
    expect(r.text).toBe(
      crlf(moveCardTo(BOARD, { card: 'Ship it', to_column: 'To do', position: 'top' }).text),
    );
  });
});

describe('update_card', () => {
  it('renames, tags and changes the due date, only on its lines', () => {
    const r = updateCard(BOARD, {
      card: 'Write intro',
      new_title: 'Write the intro',
      tag: 'home',
      due: '2027-03-01',
    });
    expect(r.change).toBe(
      'Updated: Write intro, renamed to "Write the intro", tag #home, due 2027-03-01',
    );
    expect(r.text).toContain('## Write the intro #home\n#work 📅 2027-03-01\n\n- [ ] draft');
    expect(changed(BOARD, r.text)).toEqual({
      added: ['## Write the intro #home', '#work 📅 2027-03-01'],
      removed: ['## Write intro', '#work 📅 2026-12-31'],
    });
  });

  it('sets a due date on a card with no body, and removes one', () => {
    const set = updateCard(BOARD, { card: 'Ship it', due: '2027-01-05' });
    expect(set.text).toContain('## Ship it\n📅 2027-01-05\n\n# Archive');
    const noArchive = BOARD.slice(0, BOARD.indexOf('# Archive')).replace(/\n+$/, '\n');
    expect(updateCard(noArchive, { card: 'Ship it', due: '2027-01-05' }).text).toMatch(
      /## Ship it\n📅 2027-01-05\n$/,
    );
    expect(addTile(STORY, { chapter: 'Chapter two', title: 'End', body: 'x' }).text).toMatch(
      /# Chapter two\n\n## End\nx\n$/,
    );
    const gone = updateCard(BOARD, { card: 'Write intro', due: '' });
    expect(gone.text).toContain('## Write intro\n#work\n\n- [ ] draft');
    expect(gone.change).toBe('Updated: Write intro, no due date');
    expect(() => updateCard(BOARD, { card: 'Ship it', due: '5 Jan' })).toThrow('YYYY-MM-DD');
  });

  it('replaces the first tag in the title', () => {
    const tagged = updateCard(BOARD, { card: 'Ship it', tag: '#a' });
    const again = updateCard(tagged.text, { card: 'Ship it #a', tag: 'b' });
    expect(again.text).toContain('## Ship it #b\n');
  });

  it('refuses nothing to change, an empty title and a story', () => {
    expect(() => updateCard(BOARD, { card: 'Ship it' })).toThrow('Nothing to change');
    expect(() => updateCard(BOARD, { card: 'Ship it', new_title: ' ' })).toThrow(
      'new_title is empty',
    );
    expect(() => updateCard(STORY, { card: 'The road', tag: 'x' })).toThrow('use the tile tools');
  });
});

describe('add_tile', () => {
  it('adds to the leading group by default, at the end', () => {
    const r = addTile(STORY, { title: 'Prologue' });
    expect(r.change).toBe('Added: Prologue → the leading group, at the end');
    expect(r.text).toContain('## Opening #mood\n\n##\n\n## Prologue\n\n# Chapter one');
  });

  it('adds after a tile, with tag and body; a tile with no title', () => {
    const r = addTile(STORY, {
      chapter: 'chapter one',
      title: 'Meeting',
      after: 'The call #plot',
      tag: 'plot',
      body: '## Notes\nhi',
    });
    expect(r.text).toContain(
      '## The call #plot\n\n## Meeting #plot\n#### Notes\nhi\n\n## The road',
    );
    expect(changed(STORY, r.text)).toEqual({
      added: ['## Meeting #plot', '#### Notes', 'hi'],
      removed: [],
    });
    const blank = addTile(STORY, { chapter: 'Chapter two' });
    expect(blank.text).toMatch(/# Chapter two\n\n##\n$/);
    expect(blank.change).toBe('Added: (no title) → "Chapter two", at the end');
    const top = addTile(STORY, { chapter: 'Chapter one', title: 'Start', position: 'top' });
    expect(top.text).toContain('# Chapter one\n\n## Start\n\n## The call');
  });

  it('works on \\r\\n notes; refuses a board', () => {
    const r = addTile(crlf(STORY), { chapter: 'Chapter two', title: 'End', body: 'x' });
    expect(r.text).toBe(
      crlf(addTile(STORY, { chapter: 'Chapter two', title: 'End', body: 'x' }).text),
    );
    expect(() => addTile(BOARD, { title: 'x' })).toThrow(
      'This note is a board; use the card tools.',
    );
  });
});

describe('move_tile', () => {
  it('moves a tile to another chapter, only its lines', () => {
    const r = moveTileTo(STORY, { tile: 'the road', to_chapter: 'Chapter two' });
    expect(r.change).toBe('Moved: The road → "Chapter two", at the end');
    expect(r.text).toMatch(/# Chapter two\n\n## The road\n$/);
    expect(changed(STORY, r.text)).toEqual({ added: [], removed: [] });
    const lead = moveTileTo(STORY, {
      tile: 'The call #plot',
      to_chapter: '',
      after: 'Opening #mood',
    });
    expect(lead.text).toContain('## Opening #mood\n\n## The call #plot\n\n##\n\n# Chapter one');
  });

  it('finds a tile with no title by position, only while it has none', () => {
    const r = moveTileTo(STORY, { chapter: '', tile_position: 2, to_chapter: 'Chapter two' });
    expect(r.text).toMatch(/# Chapter two\n\n##\n$/);
    expect(() =>
      moveTileTo(STORY, { chapter: '', tile_position: 1, to_chapter: 'Chapter two' }),
    ).toThrow('has a title now, "Opening #mood"');
    expect(() => moveTileTo(STORY, { tile_position: 2, to_chapter: 'Chapter two' })).toThrow(
      'Give the chapter',
    );
    expect(() =>
      moveTileTo(STORY, { chapter: '', tile_position: 5, to_chapter: 'Chapter two' }),
    ).toThrow('no tile at position 5');
  });

  it('works on \\r\\n notes', () => {
    const r = moveTileTo(crlf(STORY), {
      tile: 'Opening #mood',
      to_chapter: 'Chapter one',
      position: 'top',
    });
    expect(r.text).toBe(
      crlf(
        moveTileTo(STORY, { tile: 'Opening #mood', to_chapter: 'Chapter one', position: 'top' })
          .text,
      ),
    );
  });
});

describe('update_tile', () => {
  it('renames and tags', () => {
    const r = updateTile(STORY, { tile: 'The road', new_title: 'The long road', tag: 'travel' });
    expect(r.text).toContain('## The long road #travel\n');
    expect(changed(STORY, r.text)).toEqual({
      added: ['## The long road #travel'],
      removed: ['## The road'],
    });
    const named = updateTile(STORY, { chapter: '', position: 2, new_title: 'Second' });
    expect(named.text).toContain('## Opening #mood\n\n## Second\n\n# Chapter one');
    expect(named.change).toBe('Updated: (no title), renamed to "Second"');
  });
});

describe('add_chapter', () => {
  it('adds at the end, or after a tile taking the tiles after it', () => {
    const end = addChapter(STORY, { title: 'Chapter three' });
    expect(end.text).toMatch(/# Chapter two\n\n# Chapter three\n$/);
    const split = addChapter(STORY, { title: 'Interlude', after: 'the call #plot' });
    expect(split.text).toContain(
      '## The call #plot\n\n# Interlude\n\n## The road\n\n# Chapter two',
    );
    expect(split.change).toBe('Added chapter: Interlude, after "The call #plot"');
    expect(changed(STORY, split.text)).toEqual({ added: ['# Interlude'], removed: [] });
    expect(() => addChapter(STORY, { title: '' })).toThrow('title is empty');
    expect(addChapter(crlf(STORY), { title: 'X' }).text).toBe(
      crlf(addChapter(STORY, { title: 'X' }).text),
    );
  });
});
