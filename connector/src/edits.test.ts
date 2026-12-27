import { describe, expect, it } from 'vitest';
import { BOARD_MARKER, STORY_MARKER } from '../../src/editor/board';
import { appendToNote, checkTask, replaceInNote } from './edits';

const crlf = (s: string) => s.replace(/\n/g, '\r\n');

const BOARD = `${BOARD_MARKER}

# To do

## Write intro
#work

- [ ] draft
- [ ] send

# Done

## Ship it
`;

describe('replace_in_note', () => {
  it('replaces the one occurrence, exactly', () => {
    const r = replaceInNote('a cat\nthe dog\n', 'the dog', 'a bird');
    expect(r.text).toBe('a cat\na bird\n');
    expect(r.change).toBe('Replaced: the dog');
  });

  it('refuses missing, repeated and empty text', () => {
    expect(() => replaceInNote('a b a', 'c', 'x')).toThrow('not in the note');
    expect(() => replaceInNote('a b a', 'a', 'x')).toThrow('occurs 2 times');
    expect(() => replaceInNote('a', '', 'x')).toThrow('empty');
    expect(() => replaceInNote('the dog', 'the dog ', 'x')).toThrow('not in the note');
  });

  it("uses the note's line endings", () => {
    const note = crlf('one\ntwo\nthree\n');
    expect(replaceInNote(note, 'one\ntwo', 'uno\ndos').text).toBe(crlf('uno\ndos\nthree\n'));
    expect(replaceInNote(note, 'one\r\ntwo', 'x').text).toBe('x\r\nthree\r\n');
    expect(replaceInNote('a\nb\n', 'a', 'x\r\ny').text).toBe('x\ny\nb\n');
  });

  it('edits inside code blocks too', () => {
    expect(replaceInNote('```\nfoo()\n```\n', 'foo()', 'bar()').text).toBe('```\nbar()\n```\n');
  });

  it("edits a card's body and turns its # lines into ### and ####", () => {
    const r = replaceInNote(BOARD, '- [ ] send', '# Notes\n## More\n- [ ] send');
    expect(r.text).toContain('\n### Notes\n#### More\n- [ ] send\n');
    expect(r.text.replace('### Notes\n#### More\n', '')).toBe(BOARD);
  });

  it("leaves # lines in a card's code alone", () => {
    const r = replaceInNote(BOARD, '- [ ] send', '```sh\n# a comment\n```');
    expect(r.text).toContain('```sh\n# a comment\n```');
  });

  it("leaves # lines alone in the card's existing code and mid-line", () => {
    const note = BOARD.replace('- [ ] send', '```sh\necho hi\n```\nsee foo');
    expect(replaceInNote(note, 'echo hi', '# install\necho hi').text).toContain(
      '```sh\n# install\necho hi\n```',
    );
    expect(replaceInNote(note, 'foo', '# bar').text).toContain('\nsee # bar\n');
  });

  it("refuses a board's heading lines and marker", () => {
    expect(() => replaceInNote(BOARD, '## Write intro', '## Other')).toThrow('card heading');
    expect(() => replaceInNote(BOARD, 'intro\n#work', 'x\n#work')).toThrow('card heading');
    expect(() => replaceInNote(BOARD, '# Done', '# Finished')).toThrow('card heading');
    expect(() => replaceInNote(BOARD, 'notes.md:board', 'x')).toThrow('marker');
  });

  it("refuses a change that would alter the board's cards", () => {
    expect(() => replaceInNote(BOARD, '- [ ] send', '```\nopen')).toThrow('headings');
  });

  it("refuses a story's chapters and tiles", () => {
    const story = `${STORY_MARKER}\nLogline.\n\n## Opening\nText.\n\n# One\n\n##\n`;
    expect(() => replaceInNote(story, '## Opening', 'x')).toThrow('tile heading');
    expect(replaceInNote(story, 'Text.', '## Sub').text).toContain('\n#### Sub\n');
    expect(replaceInNote(story, 'Logline.', 'New.').text).toContain('\nNew.\n');
  });
});

describe('append_to_note', () => {
  it('adds at the end after a blank line', () => {
    expect(appendToNote('one\n', 'two').text).toBe('one\n\ntwo\n');
    expect(appendToNote('one', 'two').text).toBe('one\n\ntwo');
    expect(appendToNote('one\n\n\n', '\n\ntwo\n\n').text).toBe('one\n\ntwo\n\n\n');
    expect(appendToNote('', 'two').text).toBe('two');
    expect(appendToNote('\n', 'two').text).toBe('two\n');
  });

  it("uses the note's line endings", () => {
    expect(appendToNote(crlf('one\n'), 'two\nthree').text).toBe(crlf('one\n\ntwo\nthree\n'));
  });

  it("adds at the end of a heading's section", () => {
    const note = '# Trip\n\n## Pack\n\n- socks\n\n### Small\n\nx\n\n## Book\n\nhotel\n';
    const r = appendToNote(note, '- hat', 'pack');
    expect(r.text).toBe(
      '# Trip\n\n## Pack\n\n- socks\n\n### Small\n\nx\n\n- hat\n\n## Book\n\nhotel\n',
    );
    expect(r.change).toBe('Added at the end of "Pack": - hat');
    expect(appendToNote(note, 'end', 'Trip').text).toBe(`${note.slice(0, -1)}\n\nend\n`);
    expect(appendToNote(note, 'y', '## Book').text).toContain('hotel\n\ny\n');
  });

  it('adds under an empty section and with \\r\\n', () => {
    const note = crlf('## A\n## B\nb\n');
    expect(appendToNote(note, 'a', 'A').text).toBe(crlf('## A\n\na\n## B\nb\n'));
  });

  it('ignores headings in code', () => {
    const note = '## Log\n\n```\n## Log\n# Top\n```\n\n## Next\n';
    expect(appendToNote(note, 'x', 'log').text).toBe(
      '## Log\n\n```\n## Log\n# Top\n```\n\nx\n\n## Next\n',
    );
  });

  it('refuses a missing or repeated heading, empty text, boards and stories', () => {
    expect(() => appendToNote('## A\n', 'x', 'B')).toThrow('no heading "B"');
    expect(() => appendToNote('## A\n## a\n', 'x', 'A')).toThrow('2 headings');
    expect(() => appendToNote('a\n', '\n\n')).toThrow('empty');
    expect(() => appendToNote('## A\n', 'x', '###')).toThrow('heading is empty');
    expect(() => appendToNote(BOARD, 'x')).toThrow('is a board');
    expect(() => appendToNote(`${STORY_MARKER}\n`, 'x')).toThrow('is a story');
  });
});

describe('check_task', () => {
  const note = '- [ ] Buy milk\n- [x] eggs  \n* [ ] bread\n```\n- [ ] milk\n```\n';

  it('ticks and unticks by text, any case, changing only the checkbox', () => {
    const r = checkTask(note, '  buy MILK ', true);
    expect(r.text).toBe(note.replace('- [ ] Buy', '- [x] Buy'));
    expect(r.change).toBe('Ticked: Buy milk');
    expect(checkTask(note, 'eggs', false).text).toBe(note.replace('[x] eggs', '[ ] eggs'));
    expect(checkTask(note, '- [ ] bread', true).text).toContain('* [x] bread');
  });

  it('says when nothing changes', () => {
    const r = checkTask(note, 'eggs', true);
    expect(r.text).toBe(note);
    expect(r.change).toBe('Already done: eggs');
  });

  it('works with \\r\\n and in a card', () => {
    expect(checkTask(crlf('- [ ] a\n- [ ] b\n'), 'b', true).text).toBe(crlf('- [ ] a\n- [x] b\n'));
    const r = checkTask(BOARD, 'send', true);
    expect(r.text).toBe(BOARD.replace('- [ ] send', '- [x] send'));
  });

  it('refuses missing and repeated tasks, and tasks in code', () => {
    expect(() => checkTask(note, 'butter', true)).toThrow('no task');
    expect(() => checkTask('- [ ] a\n- [x] A\n', 'a', true)).toThrow('2 tasks');
    expect(() => checkTask('```\n- [ ] a\n```\n', 'a', true)).toThrow('no task');
  });
});
