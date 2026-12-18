import { describe, expect, it } from 'vitest';
import type { Note } from '../drive/notes';
import {
  countByCategory,
  filterNotes,
  loadSort,
  loadTypeFilter,
  matchesText,
  saveSort,
  saveTypeFilter,
  searchResults,
  sortCategories,
  sortNotes,
  splitPinned,
} from './noteList';

function note(title: string, folderId: string, created: string, modified: string): Note {
  return {
    id: title,
    name: `${title}.md`,
    title,
    folderId,
    createdTime: created,
    modifiedTime: modified,
    version: '1',
    canEdit: true,
    appProperties: {},
  };
}

const notes = [
  note('Week 10 plan', 'school', '2026-01-03', '2026-01-04'),
  note('Café list', 'inbox', '2026-01-01', '2026-01-09'),
  note('Week 9 plan', 'school', '2026-01-02', '2026-01-02'),
];
const titles = (list: Note[]) => list.map((n) => n.title);

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
}

describe('filterNotes', () => {
  it('shows everything under All notes', () => {
    expect(filterNotes(notes, null, '')).toHaveLength(3);
  });

  it('filters by category', () => {
    expect(titles(filterNotes(notes, 'school', ''))).toEqual(['Week 10 plan', 'Week 9 plan']);
  });

  it('searches titles, ignoring case and accents, all words in any order', () => {
    expect(titles(filterNotes(notes, null, 'cafe'))).toEqual(['Café list']);
    expect(titles(filterNotes(notes, null, 'PLAN week'))).toEqual(['Week 10 plan', 'Week 9 plan']);
    expect(filterNotes(notes, 'inbox', 'plan')).toEqual([]);
  });
});

describe('filterNotes by type', () => {
  const typed = (n: Note, type: string): Note => ({ ...n, appProperties: { type } });
  const mixed = [typed(notes[0]!, 'board'), notes[1]!, typed(notes[2]!, 'story')];

  it('shows only the chosen kind, or all', () => {
    expect(titles(filterNotes(mixed, null, '', 'board'))).toEqual(['Week 10 plan']);
    expect(titles(filterNotes(mixed, null, '', 'story'))).toEqual(['Week 9 plan']);
    expect(titles(filterNotes(mixed, null, '', 'note'))).toEqual(['Café list']);
    expect(filterNotes(mixed, null, '', 'all')).toHaveLength(3);
  });

  it('combines with the category and the search', () => {
    expect(titles(filterNotes(mixed, 'school', 'plan', 'story'))).toEqual(['Week 9 plan']);
    expect(filterNotes(mixed, 'inbox', '', 'board')).toEqual([]);
    expect(filterNotes(mixed, null, 'cafe', 'board')).toEqual([]);
  });

  it('also narrows search results found in the text', () => {
    const found = searchResults(mixed, null, 'plan', ['Café list'], 'title', 'note');
    expect(titles(found.titles)).toEqual([]);
    expect(titles(found.text)).toEqual(['Café list']);
    const boards = searchResults(
      mixed,
      null,
      'zzz',
      ['Café list', 'Week 10 plan'],
      'title',
      'board',
    );
    expect(titles(boards.text)).toEqual(['Week 10 plan']);
  });
});

describe('searchResults', () => {
  it('lists title matches first, then notes found only in their text', () => {
    // 'Week 9 plan' matches by title and text: listed once, with the titles.
    const found = searchResults(notes, null, 'plan', ['Café list', 'Week 9 plan'], 'title');
    expect(titles(found.titles)).toEqual(['Week 9 plan', 'Week 10 plan']);
    expect(titles(found.text)).toEqual(['Café list']);
  });

  it('keeps to the category', () => {
    const found = searchResults(notes, 'school', 'milk', ['Café list', 'Week 9 plan'], 'title');
    expect(titles(found.titles)).toEqual([]);
    expect(titles(found.text)).toEqual(['Week 9 plan']);
  });
});

describe('matchesText', () => {
  it('needs every word, in any case, with or without accents', () => {
    expect(matchesText('Buy milk at the Café', 'cafe MILK')).toBe(true);
    expect(matchesText('Buy milk', 'milk bread')).toBe(false);
  });
});

describe('sortNotes', () => {
  it('last modified, newest first (default)', () => {
    expect(titles(sortNotes(notes, 'modified'))).toEqual([
      'Café list',
      'Week 10 plan',
      'Week 9 plan',
    ]);
  });

  it('created, newest first', () => {
    expect(titles(sortNotes(notes, 'created'))).toEqual([
      'Week 10 plan',
      'Week 9 plan',
      'Café list',
    ]);
  });

  it('title A–Z, with numbers in numeric order', () => {
    expect(titles(sortNotes(notes, 'title'))).toEqual(['Café list', 'Week 9 plan', 'Week 10 plan']);
  });

  it('does not change the input', () => {
    const copy = [...notes];
    sortNotes(notes, 'title');
    expect(notes).toEqual(copy);
  });
});

describe('categories', () => {
  it('counts notes per category', () => {
    const counts = countByCategory(notes);
    expect(counts.get('school')).toBe(2);
    expect(counts.get('inbox')).toBe(1);
  });

  it('puts the default category first, then sorts by name', () => {
    const sorted = sortCategories(
      [
        { id: 's', name: 'School' },
        { id: 'g', name: 'General' },
        { id: 'a', name: 'Archive' },
      ],
      'g',
    );
    expect(sorted.map((c) => c.name)).toEqual(['General', 'Archive', 'School']);
  });
});

describe('sort preference', () => {
  it('survives a reload', () => {
    const storage = memoryStorage();
    expect(loadSort(storage)).toBe('modified');
    saveSort('title', storage);
    expect(loadSort(storage)).toBe('title');
  });

  it('ignores unknown stored values', () => {
    const storage = memoryStorage();
    storage.setItem('mdnotes.sort', 'bogus');
    expect(loadSort(storage)).toBe('modified');
  });
});

describe('loadTypeFilter / saveTypeFilter', () => {
  it('defaults to all and remembers the choice', () => {
    const storage = memoryStorage();
    expect(loadTypeFilter(storage)).toBe('all');
    saveTypeFilter('board', storage);
    expect(loadTypeFilter(storage)).toBe('board');
  });

  it('ignores unknown stored values', () => {
    const storage = memoryStorage();
    storage.setItem('mdnotes.type', 'bogus');
    expect(loadTypeFilter(storage)).toBe('all');
  });
});

describe('splitPinned', () => {
  it('puts pinned notes in their own group, keeping the sort order', () => {
    const pinned = (n: Note): Note => ({ ...n, appProperties: { pinned: 'true' } });
    const list = sortNotes([notes[0]!, pinned(notes[1]!), pinned(notes[2]!)], 'title');
    const { pinned: top, others } = splitPinned(list);
    expect(titles(top)).toEqual(['Café list', 'Week 9 plan']);
    expect(titles(others)).toEqual(['Week 10 plan']);
  });
});
