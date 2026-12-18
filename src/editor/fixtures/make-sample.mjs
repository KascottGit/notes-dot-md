// Makes sample.docx, the Word import test's fixture (SPEC "Word import and
// export"), with the `docx` package. Run once: node src/editor/fixtures/make-sample.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import {
  CheckBox,
  DeletedTextRun,
  Document,
  ExternalHyperlink,
  FootnoteReferenceRun,
  HeadingLevel,
  ImageRun,
  InsertedTextRun,
  LevelFormat,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
} from 'docx';

/** A 2×2 red PNG. */
function png() {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'ascii');
    data.copy(out, 8);
    out.writeUInt32BE(crc(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.from([0, 255, 0, 0, 255, 0, 0, 0, 255, 0, 0, 255, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const change = { id: 1, author: 'Sample', date: '2026-12-18T00:00:00Z' };
const levels = (format, text) =>
  [0, 1].map((level) => ({
    level,
    format,
    text: text(level),
    style: { paragraph: { indent: { left: 720 * (level + 1), hanging: 360 } } },
  }));

const doc = new Document({
  numbering: {
    config: [
      { reference: 'bullets', levels: levels(LevelFormat.BULLET, () => '•') },
      { reference: 'numbers', levels: levels(LevelFormat.DECIMAL, (l) => `%${l + 1}.`) },
    ],
  },
  footnotes: { 1: { children: [new Paragraph('A footnote.')] } },
  sections: [
    {
      children: [
        new Paragraph({ text: 'Trip plan', heading: HeadingLevel.TITLE }),
        new Paragraph({
          children: [
            new TextRun('Some '),
            new TextRun({ text: 'bold', bold: true }),
            new TextRun(', '),
            new TextRun({ text: 'italic', italics: true }),
            new TextRun(', '),
            new TextRun({ text: 'gone', strike: true }),
            new TextRun(' and '),
            new TextRun({ text: 'code', font: 'Consolas' }),
            new TextRun(' with a '),
            new ExternalHyperlink({
              link: 'https://example.com',
              children: [new TextRun({ text: 'link', style: 'Hyperlink' })],
            }),
            new TextRun('.'),
            new FootnoteReferenceRun(1),
          ],
        }),
        new Paragraph({
          children: [
            new TextRun('Changes '),
            new InsertedTextRun({ ...change, text: 'kept' }),
            new DeletedTextRun({ ...change, id: 2, text: 'dropped' }),
            new TextRun('.'),
          ],
        }),
        new Paragraph({ text: 'Packing', heading: HeadingLevel.HEADING_2 }),
        new Paragraph({ text: 'Clothes', numbering: { reference: 'bullets', level: 0 } }),
        new Paragraph({ text: 'Socks', numbering: { reference: 'bullets', level: 1 } }),
        new Paragraph({ text: 'Tickets', numbering: { reference: 'bullets', level: 0 } }),
        new Paragraph({ text: 'First', numbering: { reference: 'numbers', level: 0 } }),
        new Paragraph({ text: 'Second', numbering: { reference: 'numbers', level: 0 } }),
        new Paragraph({ children: [new CheckBox({ checked: true }), new TextRun(' Passport')] }),
        new Paragraph({ children: [new CheckBox({ checked: false }), new TextRun(' Charger')] }),
        new Paragraph({ text: 'Costs', heading: HeadingLevel.HEADING_3 }),
        new Table({
          rows: [
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph('Item')] }),
                new TableCell({ children: [new Paragraph('Price')] }),
              ],
            }),
            new TableRow({
              children: [
                new TableCell({ children: [new Paragraph('Train'), new Paragraph('return')] }),
                new TableCell({ children: [new Paragraph('40')] }),
              ],
            }),
            new TableRow({
              children: [new TableCell({ columnSpan: 2, children: [new Paragraph('Total')] })],
            }),
          ],
        }),
        new Paragraph({
          children: [
            new ImageRun({
              type: 'png',
              data: png(),
              transformation: { width: 20, height: 20 },
              altText: { name: 'Map', description: 'Map', title: 'Map' },
            }),
          ],
        }),
      ],
    },
  ],
});

writeFileSync(new URL('./sample.docx', import.meta.url), await Packer.toBuffer(doc));
