/**
 * Screenshots of the harness, put together in one sheet: `npm run shots`.
 *
 *   npm run shots -- --scene note,board --view phone --theme dark
 *   npm run shots -- --scene note --click "More" --click "Tags"
 *
 * --scene  list, note, board, story, story-bare, long, readonly, loading, loading-board, empty, typing,
 *          typing-board, edited, edited-board (default: all); these type a word in the note or a
 *          card body first; the typing scenes keep the cursor there (on phones: the format bar
 *          at the bottom, Undo and Redo above it), the edited ones leave the text
 * --view   desktop (1280), narrow (1000), phone (390) (default: all)
 * --theme  light, dark (default: both)
 * --click  a button's or menu item's name, pressed before the screenshot; repeat for more
 * --scroll scroll the open note, board or story down this many pixels first (e.g. the long scene on phones)
 * --drag   drag this file over the middle of the page (shows the Word drop outline), e.g.
 *          --drag src/editor/fixtures/sample.docx
 * --drop   drop this file in the middle of the page (on the open note, in a note scene)
 * --word   pick this .docx with "From files…" first, which opens the import dialog (the
 *          clicks then go to it), e.g. --word src/editor/fixtures/sample.docx --click Board --click Import
 *
 * Writes harness/shots/<scene>-<view>-<theme>.png and sheet.png (all of them,
 * smaller). Exits with an error if the page logged one. Uses the installed
 * Chromium or Chrome; set CHROMIUM_PATH if it isn't found.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const SCENES = {
  list: '',
  note: '#/n/note',
  board: '#/n/board',
  story: '#/n/story',
  'story-bare': '#/n/story-bare',
  long: '#/n/long',
  readonly: '#/n/readonly',
  loading: '?loading#/n/note',
  'loading-board': '?loading#/n/board',
  empty: '?empty',
  typing: '#/n/note',
  'typing-board': '#/n/board',
  edited: '#/n/note',
  'edited-board': '#/n/board',
};
/** Where the typing scenes put the cursor. */
const FOCUS = {
  typing: '.editor .cm-content',
  'typing-board': '.card .cm-content',
  edited: '.editor .cm-content',
  'edited-board': '.card .cm-content',
};
const VIEWS = {
  desktop: { viewport: { width: 1280, height: 800 } },
  narrow: { viewport: { width: 1000, height: 800 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
const THEMES = { light: {}, dark: {} };

const { values } = parseArgs({
  options: {
    scene: { type: 'string' },
    view: { type: 'string' },
    theme: { type: 'string' },
    click: { type: 'string', multiple: true, default: [] },
    scroll: { type: 'string' },
    word: { type: 'string' },
    drag: { type: 'string' },
    drop: { type: 'string' },
  },
});

function pick(option, all) {
  const names = values[option]?.split(',') ?? Object.keys(all);
  const unknown = names.filter((name) => !(name in all));
  if (unknown.length) {
    console.error(`Unknown --${option}: ${unknown}. Choose from ${Object.keys(all).join(', ')}.`);
    process.exit(1);
  }
  return names;
}
const scenes = pick('scene', SCENES);
const views = pick('view', VIEWS);
const themes = pick('theme', THEMES);

const executablePath = [
  process.env.CHROMIUM_PATH,
  '/usr/bin/chromium',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/brave',
  process.env.PLAYWRIGHT_BROWSERS_PATH && `${process.env.PLAYWRIGHT_BROWSERS_PATH}/chromium`,
].find((path) => path && existsSync(path));
if (!executablePath) {
  console.error('No Chromium or Chrome found. Install one, or set CHROMIUM_PATH.');
  process.exit(1);
}

const here = fileURLToPath(new URL('.', import.meta.url));
const out = `${here}shots/`;
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const server = await createServer({ configFile: `${here}vite.config.ts`, logLevel: 'error' });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({ executablePath });
const errors = [];
const shots = [];
try {
  for (const view of views) {
    for (const theme of themes) {
      for (const scene of scenes) {
        const name = `${scene}-${view}-${theme}`;
        const context = await browser.newContext({
          ...VIEWS[view],
          colorScheme: theme,
          reducedMotion: 'reduce',
          locale: 'en-GB',
        });
        const page = await context.newPage();
        page.on('pageerror', (error) => errors.push(`${name}: ${error.message}`));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(`${name}: ${message.text()}`);
        });
        await page.goto(base + SCENES[scene], { waitUntil: 'networkidle' });
        if (FOCUS[scene]) await page.locator(FOCUS[scene]).first().click({ timeout: 5000 });
        if (FOCUS[scene]) await page.keyboard.type(' edited');
        if (scene.startsWith('edited')) await page.evaluate(() => document.activeElement?.blur());
        for (const type of ['drag', 'drop']) {
          if (!values[type]) continue;
          const name = values[type].split('/').pop();
          const bytes = [...(await readFile(values[type]))];
          await page.evaluate(
            ({ type, name, bytes }) => {
              const docx =
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
              const file = new File([new Uint8Array(bytes)], name, {
                type: name.endsWith('.docx') ? docx : name.endsWith('.md') ? 'text/markdown' : '',
              });
              const data = new DataTransfer();
              data.items.add(file);
              const x = innerWidth * 0.7;
              const y = innerHeight / 2;
              const target = document.elementFromPoint(x, y) ?? document.body;
              const send = (event) =>
                target.dispatchEvent(
                  new DragEvent(event, {
                    dataTransfer: data,
                    clientX: x,
                    clientY: y,
                    bubbles: true,
                    cancelable: true,
                  }),
                );
              send('dragover');
              // A real drag repeats dragover while the file is held over the page.
              if (type === 'drag') setInterval(() => send('dragover'), 50);
              else send('drop');
            },
            { type, name, bytes },
          );
        }
        if (values.word) {
          await page.locator('input[type=file][accept^=".md"]').setInputFiles(values.word);
          await page.getByRole('dialog').waitFor({ timeout: 5000 });
        }
        for (const label of values.click) {
          const named = { name: label };
          // An open dialog takes the clicks (the page behind it can't be clicked).
          const dialog = page.getByRole('dialog');
          const scope = (await dialog.isVisible()) ? dialog : page;
          await scope
            .getByRole('button', named)
            .or(scope.getByRole('menuitem', named))
            .or(scope.getByRole('menuitemradio', named))
            .first()
            .click({ timeout: 5000 });
        }
        if (values.scroll) {
          await page
            .locator('.story, .board, .cm-scroller')
            .first()
            .evaluate((el, px) => {
              el.scrollTop += px;
            }, Number(values.scroll));
        }
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}${name}.png` });
        shots.push(name);
        await context.close();
      }
    }
  }
  const tiles = await Promise.all(
    shots.map(async (name) => {
      const png = (await readFile(`${out}${name}.png`)).toString('base64');
      return `<figure><figcaption>${name}</figcaption><img src="data:image/png;base64,${png}"></figure>`;
    }),
  );
  const sheet = await browser.newPage({ viewport: { width: 1600, height: 400 } });
  await sheet.setContent(
    `<style>body{display:flex;flex-wrap:wrap;gap:12px;margin:12px;background:#888;font:14px sans-serif}
     figure{margin:0}img{display:block;height:380px}</style>${tiles.join('')}`,
  );
  await sheet.screenshot({ path: `${out}sheet.png`, fullPage: true });
} finally {
  await browser.close();
  await server.close();
}
console.log(`${shots.length} screenshots in harness/shots/, all together in sheet.png`);
if (errors.length) {
  console.error([...new Set(errors)].join('\n'));
  process.exit(1);
}
