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

/** A small picture (a blue gradient), as an image in Drive. */
const PHOTO = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAADAAAAAgCAIAAADbtmxLAAAAOElEQVR42u3OCQ0AIBAEseVRiSaEnSxsXEgnI6Dj3FpJn3dmWgUEBAQEBAQEBAQEBAQEBAT0N+gB/XcC91W5qCgAAAAASUVORK5CYII=',
  ),
  (c) => c.charCodeAt(0),
);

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

/** A long note with many headings, a table and code, for the overview strip. */
const LONG = [
  '# Field guide to the valley',
  'Notes from three summers of walking the valley, kept in one place.',
  ...['Spring', 'Summer', 'Autumn'].flatMap((season, s) => [
    `## ${season}${s === 1 ? ' #trip' : ''}`,
    'The paths change with the weather. '.repeat(12),
    ...[1, 2, 3].flatMap((n) => [
      `### Walk ${n}${n === 2 ? ' #birds' : ''}`,
      'Start at the old bridge and follow the stream up to the ridge. '.repeat(6),
      n === 2 ? '| Bird | Seen |\n| --- | --- |\n| Heron | 3 |\n| Kite | 1 |\n| Wren | 7 |' : '',
      n === 3 ? '```\nroute: bridge -> ridge -> lake\n```' : '',
    ]),
  ]),
  '# Gear',
  '- [ ] Boots\n- [ ] Map\n- [x] Water',
  '## Repairs',
  'Patch kit, spare laces. '.repeat(10),
]
  .filter(Boolean)
  .join('\n\n');

const STORY = `<!-- notes.md:story -->
A town slides an inch downhill every night, and only the baker notices.

## Opening image
#setup The empty town at dawn, every door a little lower than yesterday.

##
A tile with no title: just a beat.

# Act two

## The tower leans
#conflict The church tower creaks. The mayor calls it settling.

## Night
#night Rain. The baker measures the gap under her door again.

## The mayor's dinner
#conflict Nobody mentions the soup sliding to one side of every bowl.

## Counting steps
#night The baker counts the steps to the square: one fewer than last week.

# Act three

## The flood #climax
#conflict The river meets the town halfway, a night early.

## The baker's map
#setup She pins every measurement to the wall. The lines all point the same way.

## Morning
#night The town wakes up at the bottom of the hill, and the bread is still warm.

## Ending
The last door opens onto the lake.
`;

const BOARD = `<!-- notes.md:board -->

# Todo

## Write the internship report with a long title that has to wrap
#school 📅 2020-01-01

- [x] Outline
- [ ] First draft

## Email supervisor
#school #urgent

# Ongoing

## Fix the shelf #diy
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
  note('board', 'Project board', 'school', BOARD, {
    type: 'board',
    preview: 'Todo 2 · Ongoing 1 · Done 1',
    'tag.school': 'purple',
    'tag.home': 'green',
  }),
  note('story', 'The sliding town', 'ideas', STORY, {
    type: 'story',
    preview: 'A town slides an inch downhill every night, and only the baker notices.',
    'tag.setup': 'teal',
    'tag.conflict': 'red',
    'tag.night': 'blue',
  }),
  // A story without a logline.
  note(
    'story-bare',
    'Draft story',
    'ideas',
    '<!-- notes.md:story -->\n\n## First beat\nThe opening.\n',
    {
      type: 'story',
      preview: '',
    },
  ),
  note('long', 'Field guide', 'travel', LONG, {
    preview: 'Notes from three summers of walking the valley.',
    'tag.trip': 'green',
    'tag.birds': 'orange',
  }),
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
  // Shared with the user to read only; with an image in Drive.
  {
    ...note(
      'readonly',
      'Shared packing list',
      'travel',
      `${KITCHEN_SINK}\n![A photo](https://drive.google.com/file/d/photo/view)\n`,
    ),
    readOnly: true,
  },
  folder('attachments', '.attachments'),
  {
    id: 'photo',
    name: 'Photo.png',
    mimeType: 'image/png',
    parents: ['attachments'],
    data: new Blob([PHOTO], { type: 'image/png' }),
  },
  { ...note('trashed', 'A deleted note', 'general', 'Gone.'), trashed: true },
];
