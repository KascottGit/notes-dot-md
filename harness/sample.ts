/** Sample notes and boards. Ids are fixed, so a scene can open one by its address (`#/n/<id>`). */
import type { FakeFile } from '../src/drive/fakeDrive';

const FOLDER = 'application/vnd.google-apps.folder';

const folder = (id: string, name: string, parent = 'notes'): Partial<FakeFile> => ({
  id,
  name,
  mimeType: FOLDER,
  parents: [parent],
});

const note = (
  id: string,
  title: string,
  parent: string,
  content: string,
  appProperties: Record<string, string> = {},
): Partial<FakeFile> => ({ id, name: `${title}.md`, parents: [parent], content, appProperties });

const KITCHEN_SINK = `# Weekend plan

Some **bold**, *italic*, ~~struck~~ and \`code\`, a [link](https://example.com) and a #home tag.

## Checklist

- [x] Buy paint
- [ ] Sand the shelf
  - [ ] Both sides
- A bullet
1. First
2. Second

> A quote that says something.

| Item | Price |
| --- | ---: |
| Paint | 120 |
| Brush | 45 |

\`\`\`ts
const total = 120 + 45;
\`\`\`

---

${'A longer paragraph that wraps over several lines in the note column. '.repeat(6)}
`;

const BOARD = `<!-- notes.md:board -->

# Todo

## Write the internship report with a long title that has to wrap
#school 📅 2020-01-01

- [x] Outline
- [ ] First draft

## Email supervisor
#school

# Ongoing

## Fix the shelf
#home

A body with **bold** text.

# Done

## Book tickets

# Archive

## An archived card
`;

export const sampleFiles: Partial<FakeFile>[] = [
  folder('notes', 'Notes', 'root'),
  folder('general', 'General'),
  folder('school', 'School'),
  folder('long', 'A category with a really long name that must be cut off'),
  ...['Home', 'Ideas', 'Recipes', 'Travel', 'Work'].map((name) => folder(name.toLowerCase(), name)),
  ...Array.from({ length: 8 }, (_, i) =>
    note(`filler${i}`, `Recipe ${i + 1}`, 'recipes', `Mix ${i + 1} things.`, {
      preview: `Mix ${i + 1} things.`,
    }),
  ),
  note('note', 'Weekend plan', 'general', KITCHEN_SINK, { 'tag.home': 'green' }),
  note('board', 'Project board', 'school', BOARD, { type: 'board' }),
  note(
    'long-title',
    'A note with a title that is much longer than the forty characters a card has room for',
    'general',
    'Short text.',
    { preview: 'Short text.' },
  ),
  note('pinned', 'Pinned note', 'home', 'Always on top.', {
    pinned: 'true',
    preview: 'Always on top.',
  }),
  note('blank', 'Untitled', 'ideas', ''),
  { ...note('trashed', 'A deleted note', 'general', 'Gone.'), trashed: true },
];
