import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { BOARD_MARKER } from '../editor/board';
import { wordFile } from './wordFiles';

// No browser here: images can't be fetched, so they show their alt text.
vi.mock('./images', () => ({ imageUrl: () => Promise.reject(new Error('offline')) }));

async function documentXml(text: string): Promise<string> {
  const blob = await wordFile(text, 'Test');
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return strFromU8(files['word/document.xml']!);
}

describe('wordFile', () => {
  it('builds a .docx with Word heading styles, lists, tasks, tables, code and links', async () => {
    const xml = await documentXml(
      '# Title\n\n## Part\n\n- a\n- [x] done\n\n1. one\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n`code` [link](https://x.org)\n\n![Photo](https://drive.google.com/file/d/abc/view)\n',
    );
    expect(xml).toContain('<w:pStyle w:val="Heading1"/>');
    expect(xml).toContain('<w:pStyle w:val="Heading2"/>');
    expect(xml).toContain('<w:numPr>');
    expect(xml).toContain('☑ ');
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('w:ascii="Consolas"');
    expect(xml).toContain('<w:hyperlink');
    // The image that couldn't be loaded: its alt text.
    expect(xml).toContain('>Photo<');
  });

  it('leaves out a board marker and its Archive column', async () => {
    const xml = await documentXml(`${BOARD_MARKER}\n\n# Todo\n\n## Card\n\n# Archive\n\n## Old\n`);
    expect(xml).toContain('>Card<');
    expect(xml).not.toContain('Archive');
    expect(xml).not.toContain('Old');
    expect(xml).not.toContain('notes.md');
  });
});
