import {
  defaultSettings,
  settingsSchema,
  newRichFeatures,
  imageLayoutOverride,
  imageLayoutForBlock,
  imageHeadingTreatment,
  type RenderSettings,
  type BookDocument,
  type ImageLayout,
} from './index.ts';

/** Portable choices only. Source IDs, headings written by the user, selections,
 * rotations and per-image overrides must never leak into a different book. */
export function portableLayout(settings: RenderSettings) {
  const {
    selectedSections,
    sectionOrder,
    excludedImageIds,
    imageCellSpans,
    imageTreatments,
    imageRotations,
    imageOutputOverrides,
    customHeadingRules,
    pdf,
    ...rest
  } = settings;
  return { ...rest, pdf: { ...pdf, pageRotations: {} } };
}

export const presets = [
  { id: 'pocket', name: 'Pocket novel', description: '4 × 4 · Close-set prose, folded in eighths' },
  {
    id: 'essays',
    name: 'Essay collection',
    description: '4 × 4 · Separate paragraphs and adaptive illustrations',
  },
  { id: 'notes', name: 'Talk notes', description: '3 × 3 · Fit one duplex sheet with bold headings' },
  { id: 'reading', name: 'Easy reading', description: '2 × 3 · Larger serif text with open spacing' },
  { id: 'signature', name: 'Sewn booklet', description: 'One-cell pages · 16 pages per signature' },
] as const;

/** Exclude only identifiable, standalone reference sections on first import.
 * A bibliography-only document must remain readable. The synthetic notes row
 * is controlled by rich.notes, including notes linked across section edges. */
export function initialSections(doc: BookDocument) {
  if (doc.format !== 'epub') return null;
  const excluded = new Set(
    doc.sections
      .filter(
        (section) =>
          section.id !== 'notes' &&
          !section.custom &&
          /^(?:references|bibliography|works cited|literature cited|endnotes|footnotes|notes and references)\s*[:.]?$/iu.test(
            section.title.trim(),
          ),
      )
      .map((section) => section.id),
  );
  if (
    !excluded.size ||
    !doc.blocks.some(
      (b) =>
        !excluded.has(b.sectionId) &&
        !b.note &&
        b.sectionId !== 'notes' &&
        !b.tocContent &&
        ['paragraph', 'list-item', 'quote', 'pre', 'table'].includes(b.kind),
    )
  )
    return null;
  return doc.sections.filter((section) => !excluded.has(section.id)).map((section) => section.id);
}

export function newBookSettings(doc?: BookDocument) {
  const fixed = doc?.format === 'pdf';
  return settingsSchema.parse({
    rich: newRichFeatures(),
    imageOutput: { mode: 'laser', strength: 'gentle' },
    marginMm: fixed ? 0 : 3,
    selectedSections: doc ? initialSections(doc) : null,
    studio: fixed ? {} : { artwork: 'balanced' },
  });
}

/** Applying a preset is a draft edit. Preserve the user's chosen content, image
 * exceptions and reference policy even when switching the physical format. */
export function withPreset(base: RenderSettings, id: string): RenderSettings {
  const root = defaultSettings();
  const rich = { ...base.rich, sheetHeaders: 'every' as const, openingImageOrder: 'text-first' as const };
  const common = {
    ...base,
    mode: 'book',
    printFormat: 'folded-sheet',
    readingOrder: 'rows',
    foldGapEveryRow: true,
    positionHeaders: true,
    borderStyle: 'solid',
    foldGaps: true,
    foldGapMm: 2.5,
    fontFamily: 'arial',
    fontSizePx: 6,
    lineHeight: 1,
    marginMm: 3,
    paragraphStyle: 'continuous',
    paragraphIndentEm: 0,
    paragraphGapEm: 0,
    headingRules: true,
    chapterHeadingStyle: 'italic',
    headingScale: 1.15,
    chapterHeadingScale: 1.35,
    partHeadingScale: 1.65,
    studio: { ...root.studio, artwork: 'balanced', autoRotate: true },
    rich,
  };
  switch (id) {
    case 'pocket':
      return settingsSchema.parse(common);
    case 'essays':
      return settingsSchema.parse({
        ...common,
        paragraphStyle: 'lines',
        paragraphGapEm: 0.18,
        lineHeight: 1.06,
        studio: { ...common.studio, headingFace: 'body', headingLines: 3 },
        chapterHeadingStyle: 'upright',
        rich: { ...rich, contents: 'compact', contentsDepth: 'all', bookmarkDepth: 'all' },
      });
    case 'notes':
      return settingsSchema.parse({
        ...common,
        positionHeaders: false,
        borderStyle: 'none',
        fontFamily: 'plex-condensed',
        fontSizePx: 10,
        lineHeight: 1.1,
        marginMm: 5,
        paragraphStyle: 'lines',
        paragraphGapEm: 0.18,
        headingScale: 1.25,
        headingRules: false,
        chapterHeadingStyle: 'upright',
        studio: {
          ...common.studio,
          rows: 3,
          columns: 3,
          columnGapMm: 3.5,
          foldPattern: 'horizontal',
          weight: 'medium',
          headingFace: 'body',
          headingLines: 3,
          header: 'title',
          alignment: 'left',
          artwork: 'compact',
          targetSheets: 1,
          minFontSizePx: 5.5,
        },
        rich: { ...rich, sheetHeaders: 'first', contents: 'none' },
      });
    case 'reading':
      return settingsSchema.parse({
        ...common,
        fontFamily: 'literata',
        fontSizePx: 9,
        lineHeight: 1.25,
        marginMm: 5,
        paragraphStyle: 'lines',
        paragraphIndentEm: 1,
        foldGapMm: 4,
        borderStyle: 'dotted',
        studio: {
          ...common.studio,
          columns: 2,
          rows: 3,
          headingLines: 2,
          headingFace: 'body',
          alignment: 'left',
        },
      });
    case 'signature':
      return settingsSchema.parse({
        ...common,
        printFormat: 'booklet',
        booklet: root.booklet,
        fontFamily: 'literata',
        fontSizePx: 7.5,
        lineHeight: 1.2,
        paragraphStyle: 'lines',
        paragraphIndentEm: 0.8,
        studio: { ...common.studio, headingFace: 'body', headingLines: 2, header: 'compact' },
      });
    default:
      throw new Error('Unknown layout preset');
  }
}

export const imagePolicies = [
  ['manual', 'Fixed layout'],
  ['balanced', 'Fit by shape'],
  ['compact', 'Save space'],
  ['large', 'Large illustrations'],
] as const;

/** Expand recommendations in memory. User overrides remain distinguishable
 * from suggestions when the grid or the image itself changes. */
export function resolveArtwork(doc: BookDocument, s: RenderSettings): RenderSettings {
  const { artwork, autoRotate, rows, columns } = s.studio;
  if (artwork === 'manual' && !autoRotate) return s;
  const booklet = s.printFormat === 'booklet';
  const { pageWidth, pageHeight } = s.booklet;
  const cellAspect = booklet ? (153 * pageWidth) / (198 * pageHeight) : (612 * rows) / (792 * columns);
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const count = new Map<string, number>();
  for (const b of doc.blocks) if (b.assetId) count.set(b.assetId, (count.get(b.assetId) || 0) + 1);
  const result = { ...s, imageTreatments: { ...s.imageTreatments }, imageRotations: { ...s.imageRotations } };
  for (const b of doc.blocks) {
    if (b.kind !== 'image' || !b.assetId || imageHeadingTreatment(doc, b, s)) continue;
    const a = assets.get(b.assetId);
    if (!a?.width || !a.height) continue;
    const fixedRotation = s.imageRotations[b.id] ?? s.imageRotation ?? 0;
    const aspect = fixedRotation % 180 ? a.height / a.width : a.width / a.height;
    if (artwork !== 'manual' && !imageLayoutOverride(s, b.id) && !s.imageTreatments[b.id]) {
      const decorative = (count.get(a.id) || 0) > 1 && a.width <= 240 && a.height <= 160;
      const small = Math.max(a.width, a.height) <= 180 && a.mediaType !== 'image/svg+xml';
      let layout: Exclude<ImageLayout, 'flourish'> = 'cell';
      if (small || artwork === 'compact') layout = 'inline';
      else if (!booklet && (artwork === 'large' || aspect > cellAspect * 1.45 || b === doc.blocks[0]))
        layout = 'two-cells';
      // Use nominal inches here. Final PPI is measured again after captions,
      // inset, rotation and scaling are known. A small raster logo should not
      // consume a two-cell spread simply because it is wide.
      if (artwork === 'balanced' && !booklet && layout === 'two-cells' && a.mediaType !== 'image/svg+xml') {
        const w = fixedRotation % 180 ? a.height : a.width,
          h = fixedRotation % 180 ? a.width : a.height;
        const ppi = Math.max((w * columns) / 17, (h * rows) / 11) / s.imageScale;
        if (ppi < 120) layout = 'cell';
      }
      result.imageTreatments[b.id] = decorative
        ? { kind: 'flourish', widthEm: a.height > 120 ? 8 : 4, gapEm: 0.25 }
        : { kind: 'image', layout };
    }
    const layout = imageLayoutForBlock(result, b.id);
    if (!autoRotate || s.imageRotations[b.id] !== undefined || ['inline', 'flourish'].includes(layout))
      continue;
    const frameAspect = cellAspect * (layout === 'two-cells' ? 2 : 1);
    const fraction = (ratio: number) => Math.min(frameAspect / ratio, ratio / frameAspect);
    if (fraction(1 / aspect) > fraction(aspect) * 1.15)
      result.imageRotations[b.id] =
        fixedRotation === 0 ? 270 : fixedRotation === 90 ? 0 : fixedRotation === 180 ? 90 : 180;
  }
  return result;
}
