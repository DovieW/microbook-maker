import { describe, it, expect } from 'vitest';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { importDocument } from '../packages/core/src/import';
import { renderPdfPages } from '../packages/core/src/pdf';
import {
  defaultSettings,
  settingsSchema,
  previewRegion,
  sourceLocation,
  cellAtLocation,
} from '../packages/core/src/index';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

async function fixture(count = 19) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('PDF calibration');
  pdf.setAuthor('MicroBook test');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < count; i++) {
    const page = pdf.addPage(i % 2 ? [360, 240] : [240, 360]);
    page.drawText(`Source page ${i + 1}`, { x: 20, y: 100, font, size: 24 });
    if (i === 2) page.setRotation(degrees(90));
    if (i === 3) page.setCropBox(10, 20, 320, 200);
  }
  return Buffer.from(await pdf.save());
}
async function imported(input: Buffer) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'microbook-pdf-'));
  try {
    return await importDocument(input, 'pages.pdf', 'pdf-test', directory);
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}
describe('PDF import and imposition', () => {
  it('keeps saved two-cell PDFs wide when the shape setting is absent', () => {
    const settings = settingsSchema.parse({ pdf: { cellsPerPage: 2, rotation: '180' } });
    expect(settings.pdf.twoCellShape).toBe('wide');
    expect(settings.pdf.rotation).toBe('180');
  });
  it('uses PDF metadata, page sizes, crop boxes, and rotations', async () => {
    const doc = await imported(await fixture());
    expect(doc.format).toBe('pdf');
    expect(doc.metadata).toMatchObject({ title: 'PDF calibration', author: 'MicroBook test' });
    expect(doc.sections).toHaveLength(19);
    expect(doc.pdfPages?.[2].rotation).toBe(90);
    expect(doc.pdfPages?.[3]).toMatchObject({ width: 320, height: 200 });
  });
  for (const span of [1, 2, 4] as const)
    it(`fits ${span}-cell pages exactly once, respecting selection and order`, async () => {
      const input = await fixture(),
        doc = await imported(input);
      const settings = defaultSettings('book');
      settings.pdf.cellsPerPage = span;
      settings.sectionOrder = ['p19', 'p3'];
      settings.selectedSections = ['p1', 'p3', 'p19'];
      const output = await renderPdfPages(input, doc, settings);
      expect(output.result.cells.map((cell) => cell.sectionId)).toEqual(['p19', 'p3', 'p1']);
      expect(output.result.coverage.complete).toBe(true);
      expect(previewRegion(output.result.cells, 0)?.width).toBe(output.result.cells[0].width);
      const location = sourceLocation(output.result.cells[0]);
      const reordered = await renderPdfPages(input, doc, { ...settings, sectionOrder: ['p1', 'p3', 'p19'] });
      expect(cellAtLocation(reordered.result.cells, location)).toBe(2);
      const pdf = await PDFDocument.load(output.pdf);
      expect(pdf.getPageCount()).toBe(1);
      expect(pdf.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
      expect(output.readingPdf).toBeUndefined();
    });
  for (const size of [
    {
      span: 1,
      shape: 'wide',
      width: 153,
      height: 198,
      columns: 4,
      slots: [0, 1, 4, 5, 2, 3, 6, 7, 8, 9, 12, 13, 10, 11, 14, 15],
    },
    { span: 2, shape: 'wide', width: 306, height: 198, columns: 2, slots: [0, 2, 1, 3, 4, 6, 5, 7] },
    { span: 2, shape: 'tall', width: 153, height: 396, columns: 4, slots: [0, 1, 2, 3, 4, 5, 6, 7] },
    { span: 4, shape: 'wide', width: 306, height: 396, columns: 2, slots: [0, 1, 2, 3] },
  ] as const) {
    for (const order of ['rows', 'quadrants'] as const)
      it(`places ${size.span}-cell ${size.shape} PDF pages in ${order} order on full and partial sides`, async () => {
        const input = await fixture(),
          doc = await imported(input),
          settings = defaultSettings('book');
        settings.pdf.cellsPerPage = size.span;
        settings.pdf.twoCellShape = size.shape;
        settings.readingOrder = order;
        const output = await renderPdfPages(input, doc, settings);
        const slots = order === 'rows' ? Array.from({ length: size.slots.length }, (_, i) => i) : size.slots;
        expect(output.result.pages).toBe(Math.ceil(19 / slots.length));
        expect(output.result.cells).toHaveLength(19);
        for (const [index, cell] of output.result.cells.entries()) {
          const slot = slots[index % slots.length];
          expect(cell).toMatchObject({
            sectionId: `p${index + 1}`,
            page: Math.floor(index / slots.length),
            slot,
            x: (slot % size.columns) * size.width,
            y: Math.floor(slot / size.columns) * size.height,
            width: size.width,
            height: size.height,
          });
          expect(cell.x + cell.width).toBeLessThanOrEqual(612);
          expect(cell.y + cell.height).toBeLessThanOrEqual(792);
        }
        expect(new Set(output.result.cells.map((c) => `${c.page}:${c.x}:${c.y}`)).size).toBe(19);
        // Check the PDF itself, so sidebar coordinates cannot mask misplaced printed pages.
        const loading = getDocument({
          data: output.pdf,
          standardFontDataUrl: path.resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
        });
        const seen: number[] = [];
        try {
          const pdf = await loading.promise;
          for (let side = 0; side < pdf.numPages; side++) {
            const content = await (await pdf.getPage(side + 1)).getTextContent();
            for (const item of content.items) {
              if (!('str' in item)) continue;
              const match = item.str.match(/^Source page (\d+)$/);
              if (!match) continue;
              const number = Number(match[1]);
              const cell = output.result.cells[number - 1];
              expect(side).toBe(cell.page);
              expect(item.transform[4]).toBeGreaterThanOrEqual(cell.x);
              expect(item.transform[4]).toBeLessThanOrEqual(cell.x + cell.width);
              expect(item.transform[5]).toBeGreaterThanOrEqual(792 - cell.y - cell.height);
              expect(item.transform[5]).toBeLessThanOrEqual(792 - cell.y);
              seen.push(number);
            }
          }
          expect(seen.sort((a, b) => a - b)).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
        } finally {
          await loading.destroy();
        }
      });
  }
  it('preserves a completely blank source page', async () => {
    const source = await PDFDocument.create();
    source.addPage([240, 360]);
    const input = Buffer.from(await source.save());
    const output = await renderPdfPages(input, await imported(input), defaultSettings('book'));
    expect(output.result.cells).toHaveLength(1);
  });
  it('imposes multiple signatures without losing or duplicating a source page', async () => {
    const input = await fixture(),
      doc = await imported(input),
      settings = defaultSettings('book');
    settings.printFormat = 'booklet';
    const output = await renderPdfPages(input, doc, settings);
    expect(output.result.booklet).toMatchObject({ contentPages: 19, pageCount: 20, signatures: 2 });
    expect(
      new Set(output.result.cells.filter((cell) => !cell.blank).map((cell) => cell.sectionId)).size,
    ).toBe(19);
    expect(output.result.cells.filter((cell) => !cell.blank)).toHaveLength(19);
    for (const cell of output.result.cells) {
      const placement = output.result.booklet!.placements.find((p) => p.pageNumber === cell.index + 1)!;
      expect(cell.page).toBe(placement.printPage);
      expect(cell.x).toBe(placement.x);
    }
    expect((await PDFDocument.load(output.readingPdf!)).getPageCount()).toBe(20);
    expect((await PDFDocument.load(output.pdf)).getPageCount()).toBe(output.result.pages);
  });
  it('retains selectable source text through both levels of embedding', async () => {
    const input = await fixture(),
      doc = await imported(input);
    const settings = defaultSettings('book');
    for (const format of ['folded-sheet', 'booklet'] as const) {
      settings.printFormat = format;
      const output = await renderPdfPages(input, doc, settings);
      const loading = getDocument({
        data: output.pdf,
        standardFontDataUrl: path.resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
      });
      try {
        const pdf = await loading.promise;
        let text = '';
        for (let n = 1; n <= pdf.numPages; n++)
          text +=
            (await (await pdf.getPage(n)).getTextContent()).items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ') + ' ';
        const numbers = [...text.matchAll(/Source page (\d+)/g)]
          .map((match) => Number(match[1]))
          .sort((a, b) => a - b);
        expect(numbers).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
      } finally {
        await loading.destroy();
      }
    }
  });
  it('prints annotation appearances with state, transformed bounds and transparency in both formats', async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([240, 360]);
    page.drawText('ANNOTATED SOURCE', { x: 10, y: 240, size: 12 });
    page.setCropBox(10, 20, 220, 320);
    page.setRotation(degrees(90));
    const appearance = source.context.register(
      source.context.flateStream('/GS gs 1 0 0 rg 10 20 120 80 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [10, 20, 130, 100],
        Matrix: [0, 1, -1, 0, 0, 0],
        Resources: { ExtGState: { GS: { Type: 'ExtGState', ca: 0.5 } } },
      }),
    );
    const excluded = source.context.register(
      source.context.flateStream('0 0 1 rg 0 0 120 80 re f', {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 120, 80],
        Resources: {},
      }),
    );
    page.node.set(
      PDFName.of('Annots'),
      source.context.obj([
        {
          Type: 'Annot',
          Subtype: 'Stamp',
          Rect: [60, 80, 180, 160],
          F: 4,
          AS: 'On',
          AP: { N: { On: appearance } },
        },
        { Type: 'Annot', Subtype: 'Square', Rect: [60, 80, 180, 160], F: 0, AP: { N: excluded } },
        { Type: 'Annot', Subtype: 'Square', Rect: [60, 80, 180, 160], F: 6, AP: { N: excluded } },
      ]),
    );
    const input = Buffer.from(await source.save()),
      original = Buffer.from(input),
      doc = await imported(input);
    for (const format of ['folded-sheet', 'booklet'] as const) {
      const settings = defaultSettings('book');
      settings.printFormat = format;
      const output = await renderPdfPages(input, doc, settings);
      expect(output.result.diagnostics).toEqual([]);
      for (const bytes of [output.pdf, ...(output.readingPdf ? [output.readingPdf] : [])]) {
        const task = getDocument({
          data: Uint8Array.from(bytes),
          standardFontDataUrl: path.resolve('node_modules/pdfjs-dist/standard_fonts') + '/',
        });
        try {
          const pdf = await task.promise;
          let red = 0;
          let alpha = false,
            placement = false,
            text = '';
          for (let n = 1; n <= pdf.numPages; n++) {
            const page = await pdf.getPage(n),
              ops = await page.getOperatorList();
            text += (await page.getTextContent()).items
              .map((item) => ('str' in item ? item.str : ''))
              .join(' ');
            for (let i = 0; i < ops.fnArray.length; i++) {
              const args = ops.argsArray[i];
              if (ops.fnArray[i] === OPS.setFillRGBColor) {
                if (args[0] === '#ff0000') red++;
                expect(args[0]).not.toBe('#0000ff');
              }
              if (
                ops.fnArray[i] === OPS.setGState &&
                args[0].some(([key, value]: [string, number]) => key === 'ca' && value === 0.5)
              )
                alpha = true;
              if (ops.fnArray[i] === OPS.transform && args[0] === 1.5 && args[4] === 210) {
                expect(args[3]).toBeCloseTo(2 / 3);
                expect(args[5]).toBeCloseTo(80 - (10 * 2) / 3);
                placement = true;
              }
            }
          }
          expect(red).toBe(1);
          expect(alpha).toBe(true);
          expect(placement).toBe(true);
          expect(text).toContain('ANNOTATED SOURCE');
        } finally {
          await task.destroy();
        }
      }
    }
    expect(input.equals(original)).toBe(true);
    expect((await PDFDocument.load(input)).getPage(0).node.Annots()?.size()).toBe(3);
  });
  it('reports printable annotations without an appearance instead of silently dropping them', async () => {
    const source = await PDFDocument.create();
    source
      .addPage([240, 360])
      .node.set(
        PDFName.of('Annots'),
        source.context.obj([{ Type: 'Annot', Subtype: 'Square', Rect: [60, 80, 180, 160], F: 4 }]),
      );
    const input = Buffer.from(await source.save());
    const output = await renderPdfPages(input, await imported(input), defaultSettings('book'));
    expect(output.result.diagnostics[0]).toMatchObject({ code: 'pdf-annotation-appearance' });
  });
  it('rejects a malformed PDF', async () => {
    await expect(imported(Buffer.from('%PDF-not valid'))).rejects.toThrow('Could not read this PDF');
  });
});
