import { describe, expect, it } from 'vitest';
import { isBoard, moveCard, parseBoard, replaceBody } from './board';
import {
  deleteChapter,
  deleteTile,
  renameChapter,
  renameTile,
  insertChapter,
  insertTile,
  isStory,
  moveChapter,
  NEW_STORY_TEXT,
  parseStory,
  setTileTag,
} from './story';

const STORY = `<!-- notes.md:story -->
A logline: the town that slid.

## Opening image
#setup The empty town at dawn.

##
A tile with no title.

# Act two

## The tower leans
#conflict It creaks.

### A smaller heading
Still the same tile.

## Night
Rain.

# Act three

## Ending
`;

/** The story's text rebuilt from its parts: intro, then every chapter's block. */
function rebuild(text: string): string {
  const story = parseStory(text);
  const first = story.columns[0]!.block.from;
  return (
    text.slice(0, first) + story.columns.map((c) => text.slice(c.block.from, c.block.to)).join('')
  );
}

const titles = (text: string) =>
  parseStory(text).columns.map((c) => [c.title, c.cards.map((t) => t.title)]);

describe('story format', () => {
  it('is recognized by its marker, and is not a board', () => {
    expect(isStory(STORY)).toBe(true);
    expect(isBoard(STORY)).toBe(false);
    expect(isStory('\uFEFF<!-- notes.md:story -->\n')).toBe(true);
    expect(isStory('# Note\n<!-- notes.md:story -->')).toBe(false);
    expect(isStory(NEW_STORY_TEXT)).toBe(true);
  });

  it('parses the intro, the leading group, chapters and untitled tiles', () => {
    const story = parseStory(STORY);
    expect(STORY.slice(story.intro.from, story.intro.to)).toBe('A logline: the town that slid.');
    expect(titles(STORY)).toEqual([
      ['', ['Opening image', '']],
      ['Act two', ['The tower leans', 'Night']],
      ['Act three', ['Ending']],
    ]);
    const untitled = story.columns[0]!.cards[1]!;
    expect(STORY.slice(untitled.heading.from, untitled.heading.to)).toBe('##');
    expect(STORY.slice(untitled.body.from, untitled.body.to)).toBe('A tile with no title.');
    expect(story.columns[0]!.cards[0]!.tags).toEqual(['setup']);
    // ### and deeper stay inside the tile.
    const leans = story.columns[1]!.cards[0]!;
    expect(STORY.slice(leans.body.from, leans.body.to)).toContain('Still the same tile.');
  });

  it('round-trips byte for byte', () => {
    expect(rebuild(STORY)).toBe(STORY);
    expect(rebuild(NEW_STORY_TEXT)).toBe(NEW_STORY_TEXT);
    const noEnd = STORY.trimEnd();
    expect(rebuild(noEnd)).toBe(noEnd);
  });

  it('has an empty leading group when it starts with a chapter', () => {
    const text = '<!-- notes.md:story -->\nIntro.\n\n# One\n\n## A\n';
    const story = parseStory(text);
    expect(titles(text)).toEqual([
      ['', []],
      ['One', ['A']],
    ]);
    const lead = story.columns[0]!;
    expect(lead.block).toEqual({ from: text.indexOf('# One'), to: text.indexOf('# One') });
    expect(text.slice(story.intro.from, story.intro.to)).toBe('Intro.');
    expect(rebuild(text)).toBe(text);
  });

  it('writes a logline into a story that has none, and takes it out again', () => {
    for (const [text, withLogline] of [
      [NEW_STORY_TEXT, '<!-- notes.md:story -->\nThe town that slid.\n\n##\n'],
      [
        '<!-- notes.md:story -->\n# One\n',
        '<!-- notes.md:story -->\nThe town that slid.\n\n# One\n',
      ],
      ['<!-- notes.md:story -->', '<!-- notes.md:story -->\nThe town that slid.'],
    ] as const) {
      const next = replaceBody(text, parseStory(text).intro, 'The town that slid.');
      expect(next).toBe(withLogline);
      const { intro } = parseStory(replaceBody(next, parseStory(next).intro, ''));
      expect(intro.to).toBe(intro.from);
    }
  });

  it('has only the leading group with no headings', () => {
    const text = '<!-- notes.md:story -->\nJust a logline.\n';
    expect(titles(text)).toEqual([['', []]]);
    expect(parseStory(text).columns[0]!.block).toEqual({ from: text.length, to: text.length });
  });

  it('never has an Archive chapter, and ignores headings in code', () => {
    const text = '<!-- notes.md:story -->\n\n# Archive\n\n## A\n```\n## not a tile\n```\n';
    const story = parseStory(text);
    expect(story.columns[1]!.archive).toBe(false);
    expect(titles(text)).toEqual([
      ['', []],
      ['Archive', ['A']],
    ]);
  });

  it('leaves boards as they were: no leading group, a bare ## is text', () => {
    const board = '<!-- notes.md:board -->\n\n## Loose\n\n# Todo\n\n## A\n##\n';
    const parsed = parseBoard(board);
    expect(parsed.columns.map((c) => c.title)).toEqual(['Todo']);
    expect(parsed.columns[0]!.cards.map((c) => c.title)).toEqual(['A']);
    expect(board.slice(parsed.intro.from, parsed.intro.to).trim()).toBe('## Loose');
  });
});

describe('moving tiles and chapters', () => {
  it('moves a tile into another chapter and back, only its lines', () => {
    const moved = moveCard(STORY, { column: 0, card: 0 }, { column: 2, card: 1 });
    expect(titles(moved)).toEqual([
      ['', ['']],
      ['Act two', ['The tower leans', 'Night']],
      ['Act three', ['Ending', 'Opening image']],
    ]);
    expect(moved.endsWith('## Ending\n\n## Opening image\n#setup The empty town at dawn.\n')).toBe(
      true,
    );
    const back = moveCard(moved, { column: 2, card: 1 }, { column: 0, card: 0 });
    expect(back).toBe(STORY);
  });

  it('moves a tile before the first chapter when the leading group is empty', () => {
    const text = '<!-- notes.md:story -->\n\n# One\n\n## A\n\n## B\n';
    const moved = moveCard(text, { column: 1, card: 1 }, { column: 0, card: 0 });
    expect(moved).toBe('<!-- notes.md:story -->\n\n## B\n\n# One\n\n## A\n');
    expect(titles(moved)).toEqual([
      ['', ['B']],
      ['One', ['A']],
    ]);
  });

  it('moves an untitled tile', () => {
    const moved = moveCard(STORY, { column: 0, card: 1 }, { column: 1, card: 0 });
    expect(titles(moved)[1]).toEqual(['Act two', ['', 'The tower leans', 'Night']]);
    expect(moved).toContain('# Act two\n\n##\nA tile with no title.\n\n## The tower leans');
  });

  it('moves a chapter with its tiles, never before the leading group', () => {
    const moved = moveChapter(STORY, 2, 1);
    expect(titles(moved)).toEqual([
      ['', ['Opening image', '']],
      ['Act three', ['Ending']],
      ['Act two', ['The tower leans', 'Night']],
    ]);
    expect(moveChapter(moved, 2, 1)).toBe(STORY);
    expect(moveChapter(STORY, 1, 0)).toBe(STORY);
    expect(moveChapter(STORY, 0, 2)).toBe(STORY);
  });
});

describe('adding and deleting', () => {
  it('inserts a tile after a given tile, or first in a chapter', () => {
    const a = insertTile(STORY, 1, 0, 'Middle');
    expect(a.tile).toEqual({ column: 1, card: 1 });
    expect(titles(a.text)[1]).toEqual(['Act two', ['The tower leans', 'Middle', 'Night']]);
    expect(a.text).toContain('Still the same tile.\n\n## Middle\n\n## Night');

    const b = insertTile(STORY, 2, -1);
    expect(b.tile).toEqual({ column: 2, card: 0 });
    expect(titles(b.text)[2]).toEqual(['Act three', ['', 'Ending']]);
    expect(b.text).toContain('# Act three\n\n##\n\n## Ending\n');

    const last = insertTile(STORY, 2, 0, 'Coda');
    expect(last.text).toBe(`${STORY}\n## Coda\n`);
  });

  it('inserts a tile into an empty leading group and into a new story', () => {
    const text = '<!-- notes.md:story -->\nIntro.\n\n# One\n';
    const r = insertTile(text, 0, -1, 'First');
    expect(r.text).toBe('<!-- notes.md:story -->\nIntro.\n\n## First\n\n# One\n');
    const n = insertTile(NEW_STORY_TEXT, 0, 0);
    expect(n.text).toBe('<!-- notes.md:story -->\n\n##\n\n##\n');
    expect(titles(n.text)).toEqual([['', ['', '']]]);
    // The tile goes right before the next heading; the blank lines before it stay.
    const spaced = '<!-- notes.md:story -->\n\n## A\n\n\n## B\n';
    expect(insertTile(spaced, 0, 0, 'X').text).toBe(
      '<!-- notes.md:story -->\n\n## A\n\n\n## X\n\n## B\n',
    );
  });

  it('leaves the text alone for a place that does not exist', () => {
    expect(insertTile(STORY, 5, 0).text).toBe(STORY);
    expect(insertTile(STORY, 1, 2).text).toBe(STORY);
    expect(insertChapter(STORY, 0, -2).chapter).toBe(-1);
  });

  it('inserts a chapter that takes the tiles after it', () => {
    const r = insertChapter(STORY, 1, 0, 'Interlude');
    expect(r.chapter).toBe(2);
    expect(titles(r.text)).toEqual([
      ['', ['Opening image', '']],
      ['Act two', ['The tower leans']],
      ['Interlude', ['Night']],
      ['Act three', ['Ending']],
    ]);
    const top = insertChapter(STORY, 0, -1, 'Prologue');
    expect(top.chapter).toBe(1);
    expect(titles(top.text).slice(0, 2)).toEqual([
      ['', []],
      ['Prologue', ['Opening image', '']],
    ]);
  });

  it('deletes a chapter, keeping its tiles in the chapter before', () => {
    const text = deleteChapter(STORY, 1);
    expect(titles(text)).toEqual([
      ['', ['Opening image', '', 'The tower leans', 'Night']],
      ['Act three', ['Ending']],
    ]);
    expect(text).toBe(STORY.replace('# Act two\n\n', ''));
    // Undoing by inserting it again where it was gives the same text.
    expect(insertChapter(text, 0, 1, 'Act two').text).toBe(STORY);
    expect(deleteChapter(STORY, 0)).toBe(STORY);
    expect(deleteChapter('<!-- notes.md:story -->\n\n## A\n\n# End\n', 1)).toBe(
      '<!-- notes.md:story -->\n\n## A\n',
    );
  });

  it('renames a tile, to no title too', () => {
    const untitled = renameTile(STORY, { column: 0, card: 0 }, '  ');
    expect(untitled).toBe(STORY.replace('## Opening image\n', '##\n'));
    expect(titles(untitled)[0]).toEqual(['', ['', '']]);
    expect(renameTile(STORY, { column: 0, card: 1 }, 'Beat')).toBe(
      STORY.replace('##\nA tile', '## Beat\nA tile'),
    );
    expect(renameTile(STORY, { column: 9, card: 0 }, 'X')).toBe(STORY);
  });

  it('deletes a tile with its lines', () => {
    expect(deleteTile(STORY, { column: 1, card: 1 })).toBe(
      STORY.replace('## Night\nRain.\n\n', ''),
    );
    expect(deleteTile(STORY, { column: 2, card: 0 })).toBe(STORY.replace('\n## Ending\n', ''));
  });

  it('renames a chapter, also to Archive, never the leading group', () => {
    expect(renameChapter(STORY, 2, 'Finale')).toBe(STORY.replace('# Act three', '# Finale'));
    expect(renameChapter(STORY, 1, 'Archive')).toBe(STORY.replace('# Act two', '# Archive'));
    expect(renameChapter(STORY, 1, ' ')).toBe(STORY);
    expect(renameChapter(STORY, 0, 'X')).toBe(STORY);
  });
});

describe('tile colors', () => {
  const first = (text: string, column: number, card: number) =>
    parseStory(text).columns[column]!.cards[card]!.tags[0];

  it('adds the tag to the title, leaving tags in the body alone', () => {
    const next = setTileTag(STORY, { column: 0, card: 0 }, 'intro');
    expect(next).toBe(STORY.replace('## Opening image\n', '## Opening image #intro\n'));
    expect(first(next, 0, 0)).toBe('intro');
    expect(setTileTag(next, { column: 0, card: 0 }, '#INTRO')).toBe(next);
  });

  it('replaces a tag in the title, only that word', () => {
    const text = '<!-- notes.md:story -->\n\n## Fight #act2 now\n#rain Wet.\n';
    expect(setTileTag(text, { column: 0, card: 0 }, 'act3')).toBe(text.replace('#act2', '#act3'));
  });

  it('gives a tile with no title a title of just the tag', () => {
    const next = setTileTag(STORY, { column: 0, card: 1 }, 'beat');
    expect(next).toBe(STORY.replace('##\nA tile', '## #beat\nA tile'));
    expect(first(next, 0, 1)).toBe('beat');
    expect(rebuild(next)).toBe(next);
  });

  it('adds a tag to the last line of the file', () => {
    expect(setTileTag(NEW_STORY_TEXT.trimEnd(), { column: 0, card: 0 }, 'a')).toBe(
      NEW_STORY_TEXT.trimEnd() + ' #a',
    );
  });

  it('leaves the text alone for a bad tag or a missing tile', () => {
    expect(setTileTag(STORY, { column: 0, card: 0 }, 'two words')).toBe(STORY);
    expect(setTileTag(STORY, { column: 0, card: 0 }, '12')).toBe(STORY);
    expect(setTileTag(STORY, { column: 5, card: 0 }, 'x')).toBe(STORY);
  });
});
