import { describe, it, expect } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  blockText,
  cellFrame,
  defaultSettings,
  effectiveSettings,
  fitType,
  gridSlots,
  initialSections,
  layoutRecord,
  newBookSettings,
  presets,
  resolveArtwork,
  settingsSchema,
  sheetCapacity,
  useLayout,
  withPreset,
  type BookDocument,
  type RenderSettings,
} from '@microbook/core';
import { importDocument } from '@microbook/core/import';
import { prepareRichContent } from '../packages/core/src/rich-content';
// @ts-expect-error generated in memory, outside the source tree
import { zip, xhtml, syntheticEntries } from '../tools/fixtures.mjs';

async function read(input: Buffer, name = 'example.epub') {
  const dir = await mkdtemp(path.join(tmpdir(), 'studio-'));
  try {
    return await importDocument(input, name, 'test', dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('physical fold geometry', () => {
  for (const columns of [2, 3, 4])
    for (const rows of [2, 3, 4])
      it(columns + ' × ' + rows + ' is centered with symmetric clearances', () => {
        const s = effectiveSettings({
          studio: { columns, rows, foldPattern: 'all' },
          marginMm: 7,
          foldGapMm: 4,
          readingOrder: 'quadrants',
        });
        expect(s.readingOrder).toBe(columns * rows === 16 ? 'quadrants' : 'rows');
        const slots = gridSlots(s.studio, s.readingOrder);
        expect(new Set(slots).size).toBe(columns * rows);
        expect(sheetCapacity(s)).toBe(columns * rows * 2);
        const mm = 96 / 25.4;
        for (const slot of slots) {
          const c = cellFrame(s, slot);
          expect(cellFrame({ ...s, borderStyle: 'none' }, slot)).toEqual(c);
          expect(c.x).toBeCloseTo(((slot % columns) * 816) / columns, 7);
          expect(c.y).toBeCloseTo((Math.floor(slot / columns) * 1056) / rows, 7);
          expect(c.left / mm).toBeCloseTo(slot % columns === 0 ? 7 : 2, 6);
          expect(c.top / mm).toBeCloseTo(slot < columns ? 7 : 2, 6);
          expect(c.right / mm).toBeCloseTo(slot % columns === columns - 1 ? 7 : 2, 6);
          expect(c.bottom / mm).toBeCloseTo(slot >= columns * (rows - 1) ? 7 : 2, 6);
        }
      });
  it('keeps ink in the cell even with gaps off and tight leading', () => {
    const s = effectiveSettings({
      fontSizePx: 12,
      lineHeight: 0.5,
      marginMm: 0,
      foldGaps: false,
      borderStyle: 'none',
    });
    const c = cellFrame(s, 5);
    expect(c.top).toBeGreaterThanOrEqual(4.5);
    expect(c.bottom).toEqual(c.top);
    expect(c.left).toEqual(c.right);
    expect(c.left).toBeGreaterThan(0);
  });
  it('separates column spacing and fold clearance', () => {
    const s = effectiveSettings({ studio: { columnGapMm: 4, foldPattern: 'horizontal' }, foldGapMm: 6 });
    const c = cellFrame(s, 5);
    expect((c.left * 25.4) / 96).toBeCloseTo(2);
    expect((c.bottom * 25.4) / 96).toBeCloseTo(3);
  });
});

describe('bounded sheet fitting', () => {
  const notes = withPreset(newBookSettings(), 'notes');
  it('finds the largest fitting quarter-pixel size and keeps the winning pass', async () => {
    const measured = new Map<number, object>();
    const result = await fitType(notes, async (size, limit) => {
      const value = {};
      measured.set(size, value);
      const cells = size > 8.5 ? 19 : 18;
      return limit && limit < cells ? undefined : { value, cells };
    });
    expect(result.sizePx).toBe(8.5);
    expect(result.value).toBe(measured.get(8.5));
    expect(result.trials[0].stoppedEarly).toBe(true);
    expect(result.trials.length).toBeLessThanOrEqual(6);
    expect(result.trials.length).toBe(measured.size);
  });
  it('completes the whole book at the minimum when a target is impossible', async () => {
    const result = await fitType(notes, async (size, limit) =>
      limit ? undefined : { value: size, cells: 91 },
    );
    expect(result.sizePx).toBe(notes.studio.minFontSizePx);
    expect(result.trials.at(-1)).toEqual({ sizePx: notes.studio.minFontSizePx, sheets: 6 });
  });
  it('does a single unrestricted measurement at fixed size and at an exact ceiling', async () => {
    for (const s of [newBookSettings(), notes]) {
      let n = 0;
      const result = await fitType(s, async (size, cap) => {
        expect(cap).toBe(s.studio.targetSheets ? 18 : undefined);
        return { value: ++n, cells: 18 };
      });
      expect(result.sizePx).toBe(s.fontSizePx);
      expect(n).toBe(1);
    }
    expect(
      sheetCapacity(effectiveSettings({ printFormat: 'booklet', booklet: { pageHeight: 3, pageWidth: 2 } })),
    ).toBe(4);
  });
  it('rejects an impossible range and leaves Basic unchanged', () => {
    expect(() =>
      effectiveSettings({ fontSizePx: 6, studio: { targetSheets: 1, minFontSizePx: 7 } }),
    ).toThrow();
    expect(effectiveSettings({ ...defaultSettings('classic'), studio: notes.studio })).toEqual(
      defaultSettings('classic'),
    );
  });
});

describe('reusable settings and artwork', () => {
  it('keeps per-book instructions and overrides out of every portable profile', () => {
    const a = settingsSchema.parse({
      ...newBookSettings(),
      selectedSections: ['s1'],
      sectionOrder: ['s1'],
      excludedImageIds: ['i1'],
      imageRotations: { i1: 90 },
      customHeadingRules: [{ pattern: 'private', headingKind: 'chapter' }],
      imageTreatments: { i2: { kind: 'heading', text: 'private', headingKind: 'part' } },
    });
    for (const p of presets) {
      const s = withPreset(a, p.id);
      expect(s.selectedSections).toEqual(['s1']);
      expect(s.rich.notes).toBe('off');
      const rec = layoutRecord({ name: 'Personal', settings: s }, 'first');
      expect(JSON.stringify(rec.settings)).not.toContain('private');
      expect(rec.settings).not.toHaveProperty('selectedSections');
      const other = useLayout({ ...a, selectedSections: ['s2'], imageRotations: { i3: 270 } }, rec);
      expect(other.studio).toEqual(s.studio);
      expect(other.selectedSections).toEqual(['s2']);
      expect(other.imageRotations).toEqual({ i3: 270 });
      expect(() => layoutRecord({ name: 'stale', settings: s }, 'first', rec)).toThrow('changed');
    }
  });
  it('honors explicit layout and orientation, including zero rotation', async () => {
    const doc = await read(
      zip({
        ...syntheticEntries,
        'OEBPS/text/one.xhtml': xhtml(
          '<p>Start</p><img src="../images/landscape.svg"/><img src="../images/landscape.svg"/>',
        ),
      }),
    );
    const [a, b] = doc.blocks.filter((b) => b.kind === 'image');
    expect(doc.assets.find((x) => x.id === a.assetId)?.width).toBeGreaterThan(0);
    const s = withPreset(newBookSettings(doc), 'essays');
    s.imageTreatments[a.id] = { kind: 'image', layout: 'cell' };
    s.imageRotations[a.id] = 0;
    const choices = resolveArtwork(doc, s);
    expect(choices.imageRotations[a.id]).toBe(0);
    expect(choices.imageTreatments[a.id]).toEqual({ kind: 'image', layout: 'cell' });
    expect(choices.imageTreatments[b.id]).toEqual({ kind: 'image', layout: 'two-cells' });
    expect(s.imageTreatments[b.id]).toBeUndefined();
  });
});

it('does not enlarge a repeated small publisher stamp into a spread', async () => {
  const doc = await read(
    zip({
      ...syntheticEntries,
      'OEBPS/text/one.xhtml': xhtml(
        '<p>First</p><img src="../images/landscape.svg"/><p>Last</p><img src="../images/landscape.svg"/>',
      ),
    }),
  );
  const [a, b] = doc.blocks.filter((x) => x.kind === 'image');
  const logo = doc.assets.find((x) => x.id === a.assetId)!;
  Object.assign(logo, { width: 220, height: 140, mediaType: 'image/png' });
  const initial = newBookSettings(doc);
  initial.imageTreatments[b.id] = { kind: 'image', layout: 'two-cells' };
  const arranged = resolveArtwork(doc, initial);
  expect(arranged.imageTreatments[a.id]).toMatchObject({ kind: 'flourish', widthEm: 8 });
  expect(arranged.imageTreatments[b.id]).toEqual(initial.imageTreatments[b.id]);
  Object.assign(logo, { width: 350, height: 161 });
  expect(resolveArtwork(doc, initial).imageTreatments[a.id]).toMatchObject({ layout: 'cell' });
});

describe('print references', () => {
  const print = (
    doc: BookDocument,
    notes: RenderSettings['rich']['notes'],
    changes: Partial<RenderSettings> = {},
  ) => {
    const s = newBookSettings(doc);
    return prepareRichContent(doc, { ...s, rich: { ...s.rich, notes }, ...changes });
  };
  it('retains linked text and groups Markdown footnotes by essay, preserving tight nested lists', async () => {
    const doc = await read(
      Buffer.from(
        '# Collection\n\n## First\n\nBody[^one] and [words](https://example.org).\n\n- **Label** and value\n  - Second level\n\n## Second\n\nText[^two] here.\n\n[^one]: BLUE NOTE\n[^two]: GREEN NOTE\n',
      ),
      'notes.md',
    );
    const off = print(doc, 'off').blocks.map(blockText).join(' ');
    expect(off).toContain('Body and words.');
    expect(off).not.toMatch(/NOTE|\[1\]|https:|return/iu);
    const lists = doc.blocks.filter((b) => b.kind === 'list-item' && !b.note);
    expect(lists.map(blockText)).toEqual(['Label and value', 'Second level']);
    expect(lists[0].inlines[0].marks).toContain('strong');
    expect(lists[1].listDepth).toBe(1);
    const on = print(doc, 'section').blocks.map(blockText).join(' ');
    expect(on).toMatch(/Body\[1\].*Second level BLUE NOTE Second Text\[2\] here. GREEN NOTE/);
    expect(on).not.toMatch(/return|↩/iu);
  });
  it('removes unneeded note bodies, callouts, navigation and standalone reference lists', async () => {
    const doc = await read(
      zip({
        ...syntheticEntries,
        'OEBPS/text/one.xhtml': xhtml(
          '<h1>Chapter 1</h1><p>Words<a role="doc-noteref" href="#n">[2]</a>.</p><aside id="n" role="doc-endnote"><p>SUBSTANTIVE <a href="#a">Back to note reference 2</a></p></aside>',
        ),
        'OEBPS/text/two.xhtml': xhtml('<p>Next</p>'),
      }),
    );
    const sections = doc.sections.filter((s) => s.id !== 'notes');
    const off = print(doc, 'off');
    expect(off.blocks.map(blockText).join(' ')).toContain('Words.');
    expect(off.blocks.map(blockText).join(' ')).not.toMatch(/SUBSTANTIVE|note reference/);
    expect(print(doc, 'section').blocks.map(blockText).join(' ')).toMatch(/Words\[2\]. SUBSTANTIVE\s+Next/);
    const excluded = print(doc, 'section', { selectedSections: [sections[1].id, 'notes'] });
    expect(excluded.blocks.map(blockText).join(' ')).not.toMatch(/SUBSTANTIVE/);
    sections[1].title = 'Works Cited';
    expect(initialSections(doc)).not.toContain(sections[1].id);
    sections[0].title = 'References';
    expect(initialSections(doc)).toBeNull();
  });
});
