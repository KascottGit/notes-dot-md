/**
 * Word files (SPEC "Export as Word", "Word import and export"). The only
 * module that uses the `docx` and `mammoth` libraries, and it loads them
 * (and the conversions) only when asked, so they stay out of the app's
 * first download.
 */
import type * as Docx from 'docx';
import type { Block, Run } from '../editor/wordExport';
import { drive } from '../drive/appDrive';
import { createNoteWithImages, type Note, type NoteKind } from '../drive/notes';
import type { WordMarkdown } from '../editor/wordImport';
import { downloadFile } from './download';
import { driveImageLine, imageUrl, isImageFile, uploadImageFile } from './images';

const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
/** The text width of the default page (A4, 1 inch margins), in pixels at 96 to the inch. */
const TEXT_WIDTH = 600;
const MAX_IMAGE_HEIGHT = 800;
const MONO = 'Consolas';
/** A font with ☐ and ☑ as text (not emoji) in Word. */
const SYMBOLS = 'Segoe UI Symbol';
/** Indentation per list level, in twentieths of a point. */
const STEP = 360;

interface LoadedImage {
  type: 'png' | 'jpg' | 'gif';
  data: ArrayBuffer;
  width: number;
  height: number;
}

/** A Drive image as Word can hold it (PNG, JPEG or GIF), with its size; null if it fails. */
async function loadImage(id: string): Promise<LoadedImage | null> {
  try {
    const blob = await (await fetch(await imageUrl(id))).blob();
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    let type: LoadedImage['type'] | null =
      blob.type === 'image/png'
        ? 'png'
        : blob.type === 'image/jpeg'
          ? 'jpg'
          : blob.type === 'image/gif'
            ? 'gif'
            : null;
    let data: Blob = blob;
    if (!type) {
      // WebP and others: Word can't show them, so they go in as PNG.
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
      const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (!png) return null;
      data = png;
      type = 'png';
    }
    bitmap.close();
    return { type, data: await data.arrayBuffer(), width, height };
  } catch {
    return null;
  }
}

/** Fits an image to the page's text width (and a height that stays on one page). */
function fit(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, TEXT_WIDTH / width, MAX_IMAGE_HEIGHT / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** The `.docx` for some markdown text, as a Blob. */
export async function wordFile(text: string, title: string): Promise<Blob> {
  const [docx, { wordBlocks }] = await Promise.all([
    import('docx'),
    import('../editor/wordExport'),
  ]);
  const blocks = wordBlocks(text);
  // Every Drive image once, all at the same time.
  const ids = new Set<string>();
  const collect = (runs: Run[]) => {
    for (const r of runs) if (r.type === 'image' && r.driveId) ids.add(r.driveId);
  };
  for (const b of blocks) {
    if (b.type === 'table') [...b.head, ...b.rows.flat()].forEach(collect);
    else if ('runs' in b) collect(b.runs);
  }
  const images = new Map<string, LoadedImage | null>();
  await Promise.all([...ids].map(async (id) => images.set(id, await loadImage(id))));
  return docx.Packer.toBlob(buildDocument(docx, blocks, title, images));
}

/** Why a picked file can't be imported (too large, not a .docx), checked before it is read; null if it can. */
export async function wordFileCheck(file: Blob): Promise<string | null> {
  const { wordFileProblem } = await import('../editor/wordImport');
  return wordFileProblem(file.size, new Uint8Array(await file.slice(0, 4).arrayBuffer()));
}

/**
 * Create a converted Word file as a note, board or story in a category,
 * with its images (SPEC "Word import and export"). Images that fail to
 * upload, or that the app can't show, are left out and counted.
 */
export async function importWord(
  doc: WordMarkdown,
  title: string,
  kind: NoteKind,
  folderId: string,
  imagesFolder: () => Promise<string>,
): Promise<{ note: Note; text: string; leftOut: number }> {
  const { asBoard, asStory, fillImages } = await import('../editor/wordImport');
  const shape = kind === 'board' ? asBoard : kind === 'story' ? asStory : (t: string) => t;
  const text = (ids: (string | null)[]) =>
    shape(
      fillImages(doc.text, (i, alt) => {
        const id = ids[i];
        return id ? driveImageLine(id, alt) : null;
      }),
    );
  const uploads = doc.images.map((image) => async (owner: string) => {
    const blob = new Blob([await image.read()], { type: image.contentType });
    // EMF, WMF, TIFF and such: the app can't show them.
    if (!isImageFile(blob)) throw new Error(`Can't show ${image.contentType || 'this image'}`);
    return uploadImageFile(await imagesFolder(), blob, title, owner);
  });
  return createNoteWithImages(drive, folderId, title, text, uploads);
}

/** A `.docx` file as markdown, with its images to upload. Throws if it can't be read. */
export async function readWordFile(file: Blob): Promise<WordMarkdown> {
  const [{ default: mammoth }, { readWordDocument, wordMarkdown }] = await Promise.all([
    import('mammoth'),
    import('../editor/wordImport'),
  ]);
  const doc = await readWordDocument(mammoth, { arrayBuffer: await file.arrayBuffer() });
  return wordMarkdown(doc);
}

/** Download the note's text as `<title>.docx`. */
export async function exportWord(text: string, title: string): Promise<void> {
  downloadFile(`${title}.docx`, await wordFile(text, title), DOCX_TYPE);
}

function buildDocument(
  docx: typeof Docx,
  blocks: Block[],
  title: string,
  images: Map<string, LoadedImage | null>,
): Docx.Document {
  const {
    AlignmentType,
    BorderStyle,
    Document,
    ExternalHyperlink,
    HeadingLevel,
    ImageRun,
    LevelFormat,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    WidthType,
  } = docx;

  const HEADINGS = [
    HeadingLevel.HEADING_1,
    HeadingLevel.HEADING_2,
    HeadingLevel.HEADING_3,
    HeadingLevel.HEADING_4,
    HeadingLevel.HEADING_5,
    HeadingLevel.HEADING_6,
  ] as const;
  const ALIGN = {
    left: AlignmentType.LEFT,
    center: AlignmentType.CENTER,
    right: AlignmentType.RIGHT,
  };

  type Child = Docx.ParagraphChild;

  /** A text run's pieces: `\n` becomes a line break before the next piece. */
  function textRuns(text: string, options: Docx.IRunOptions): Docx.TextRun[] {
    return text
      .split('\n')
      .map((part, i) => new TextRun({ ...options, text: part, break: i ? 1 : 0 }));
  }

  function children(runs: Run[], extra: Docx.IRunOptions = {}): Child[] {
    const out: Child[] = [];
    for (const run of runs) {
      if (run.type === 'image') {
        const image = run.driveId ? images.get(run.driveId) : null;
        if (image) {
          out.push(
            new ImageRun({
              type: image.type,
              data: image.data,
              transformation: fit(image.width, image.height),
              altText: { name: run.alt || 'Image', description: run.alt, title: run.alt },
            }),
          );
        } else if (run.alt) {
          out.push(new TextRun({ ...extra, text: run.alt, italics: true }));
        }
        continue;
      }
      const options: Docx.IRunOptions = {
        ...extra,
        bold: run.bold || extra.bold,
        italics: run.italic || extra.italics,
        strike: run.strike,
        ...(run.code ? { font: MONO } : {}),
        ...(run.link ? { style: 'Hyperlink' } : {}),
      };
      const pieces = textRuns(run.text, options);
      if (run.link) out.push(new ExternalHyperlink({ link: run.link, children: pieces }));
      else out.push(...pieces);
    }
    return out;
  }

  const quoteBorder = {
    left: { style: BorderStyle.SINGLE, size: 12, color: 'BBBBBB', space: 12 },
  };

  const body: (Docx.Paragraph | Docx.Table)[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'heading':
        body.push(
          new Paragraph({ heading: HEADINGS[block.level - 1], children: children(block.runs) }),
        );
        break;
      case 'paragraph':
        body.push(
          new Paragraph({
            children: children(block.runs),
            indent:
              block.indent || block.quote
                ? { left: block.indent * 2 * STEP + (block.quote ? STEP : 0) }
                : undefined,
            border: block.quote ? quoteBorder : undefined,
          }),
        );
        break;
      case 'listItem': {
        const level = Math.min(block.level, 8);
        const reference = block.task !== null ? 'tasks' : block.ordered ? 'numbers' : 'bullets';
        const box =
          block.task === null
            ? []
            : [new TextRun({ text: block.task ? '☑ ' : '☐ ', font: SYMBOLS })];
        body.push(
          new Paragraph({
            numbering: { reference, level, instance: block.ordered ? block.list : 0 },
            spacing: { after: 40 },
            children: [...box, ...children(block.runs)],
            border: block.quote ? quoteBorder : undefined,
          }),
        );
        break;
      }
      case 'code':
        body.push(
          new Paragraph({
            children: textRuns(block.text, { font: MONO, size: 20 }),
            shading: { type: ShadingType.CLEAR, fill: 'F2F2F2', color: 'auto' },
          }),
        );
        break;
      case 'rule':
        body.push(
          new Paragraph({
            children: [],
            border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'BBBBBB', space: 1 } },
          }),
        );
        break;
      case 'table': {
        const row = (cells: Run[][], header: boolean) =>
          new TableRow({
            tableHeader: header,
            children: cells.map(
              (cell, i) =>
                new TableCell({
                  children: [
                    new Paragraph({
                      alignment: block.align[i] ? ALIGN[block.align[i]] : undefined,
                      spacing: { before: 40, after: 40 },
                      children: children(cell, header ? { bold: true } : {}),
                    }),
                  ],
                }),
            ),
          });
        body.push(
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [row(block.head, true), ...block.rows.map((cells) => row(cells, false))],
          }),
        );
        // Word puts two tables in a row together: keep a paragraph after each.
        body.push(new Paragraph({ children: [] }));
        break;
      }
    }
  }

  const levels = (
    text: (level: number) => string,
    format: (typeof LevelFormat)[keyof typeof LevelFormat],
  ) =>
    Array.from({ length: 9 }, (_, level) => ({
      level,
      format,
      text: text(level),
      alignment: AlignmentType.LEFT,
      style: { paragraph: { indent: { left: (level + 1) * 2 * STEP, hanging: STEP } } },
    }));
  const BULLETS = ['•', '◦', '▪'];

  return new Document({
    title,
    styles: {
      default: {
        // Space between paragraphs, and more above headings (sizes in twentieths of a point).
        document: { run: { font: 'Calibri', size: 22 }, paragraph: { spacing: { after: 120 } } },
        ...Object.fromEntries(
          [1, 2, 3, 4, 5, 6].map((n) => [
            `heading${n}`,
            { paragraph: { spacing: { before: n === 1 ? 360 : 240, after: 80 } } },
          ]),
        ),
      },
    },
    numbering: {
      config: [
        { reference: 'bullets', levels: levels((l) => BULLETS[l % 3]!, LevelFormat.BULLET) },
        { reference: 'numbers', levels: levels((l) => `%${l + 1}.`, LevelFormat.DECIMAL) },
        // Task items: a list item with no bullet; its box is in the text.
        { reference: 'tasks', levels: levels(() => '', LevelFormat.BULLET) },
      ],
    },
    sections: [{ children: body }],
  });
}
