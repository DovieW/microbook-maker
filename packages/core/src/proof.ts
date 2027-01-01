import type { RenderJob, RenderResult, CellMap, RenderSettings } from './index.ts';
import { studioSchema } from './studio.ts';

export const lowResolution = (ppi?: number) => ppi !== undefined && ppi < 120;
export function proofLocation(c: CellMap, result: RenderResult) {
  const placement = result.booklet?.placements.find((p) => p.pageNumber === c.index + 1);
  return {
    index: c.index,
    sheet: Math.floor(c.page / 2) + 1,
    side: c.page % 2 ? 'back' : 'front',
    ...(placement
      ? { page: placement.pageNumber, signature: placement.signature, piece: placement.piece }
      : { cell: c.slot === undefined ? undefined : c.slot + 1 }),
  };
}

export type ProofAdjustment = Partial<
  Pick<RenderSettings, 'fontSizePx' | 'marginMm' | 'foldGaps' | 'lineHeight'>
> & {
  studio?: Pick<RenderSettings['studio'], 'minFontSizePx'>;
  rich?: Pick<RenderSettings['rich'], 'openingImageOrder'>;
};

function suggestion(
  code: string,
  s: RenderSettings,
  hasImages: boolean,
): { label: string; settings: ProofAdjustment } | undefined {
  switch (code) {
    case 'edges':
      return { label: 'Set outer margin to 3 mm', settings: { marginMm: 3 } };
    case 'folds':
      return { label: 'Add space at folds', settings: { foldGaps: true } };
    case 'leading':
      return { label: 'Use 1× line height', settings: { lineHeight: 1 } };
    case 'type':
      return {
        label: 'Use at least 5.5 px',
        settings: {
          fontSizePx: Math.max(5.5, s.fontSizePx),
          ...(s.studio.targetSheets && { studio: { minFontSizePx: Math.max(5.5, s.studio.minFontSizePx) } }),
        },
      };
    case 'empty':
    case 'sparse':
      if (hasImages && s.rich.openingImageOrder !== 'text-first')
        return { label: 'Try Text first', settings: { rich: { openingImageOrder: 'text-first' } } };
  }
}

/** A bounded report with no book, section or image text. The UI and scripts
 * use the same physical locations, thresholds and corrective suggestions. */
export function printProof(job: RenderJob) {
  const result = job.result;
  if (!result) return;
  const s = job.settings;
  const flowing = !!result.composition;
  const { cells, coverage, composition } = result;
  const size = composition?.fontSizePx;
  const target = composition?.targetSheets || 0;
  const grid = studioSchema.parse(s.studio || {});
  const findings: {
    code: string;
    level: 'check' | 'error';
    message: string;
    action: string;
    count: number;
    locations: ReturnType<typeof proofLocation>[];
  }[] = [];
  const add = (
    code: string,
    message: string,
    action: string,
    instances: CellMap[] = [],
    level: 'check' | 'error' = 'check',
  ) =>
    findings.push({
      code,
      message,
      action,
      level,
      count: instances.length || 1,
      locations: instances.slice(0, 12).map((c) => proofLocation(c, result)),
    });
  if (!coverage.complete || coverage.overflows)
    add(
      'coverage',
      'Layout checks failed',
      'Resolve the overflow or missing text before printing.',
      [],
      'error',
    );
  if (target && result.sheets > target)
    add(
      'budget',
      `Needs ${result.sheets} sheets at the minimum size`,
      'Raise the target, reduce the minimum size or use smaller illustrations.',
    );
  const readingCells = result.booklet ? cells.slice(0, result.booklet.contentPages) : cells;
  const blank = readingCells.filter((c) => c.blank);
  if (blank.length)
    add(
      'empty',
      `${blank.length} empty ${blank.length === 1 ? 'cell' : 'cells'}`,
      'Review the adjacent image. Try Text first or a smaller image layout.',
      blank,
    );
  const sparse = readingCells.filter(
    (c) =>
      c.index < readingCells.length - 1 &&
      !c.blank &&
      c.fill !== undefined &&
      c.fill < 0.2 &&
      !c.span &&
      c.continuationOf === undefined,
  );
  if (sparse.length)
    add(
      'sparse',
      `${sparse.length} ${sparse.length === 1 ? 'cell uses' : 'cells use'} under 20% of the height`,
      'Check whether the following figure or heading needs that space.',
      sparse,
    );
  if (size !== undefined && size < 5.5)
    add('type', 'Very small type', 'Print one test sheet or raise the minimum to 5.5 px.');
  if (flowing && s.lineHeight < 0.95)
    add('leading', 'Tight line spacing', 'Check accents and descenders at actual size. Try 1× line height.');
  if (flowing && !result.booklet && s.marginMm < 3)
    add(
      'edges',
      'Less than 3 mm at the sheet edge',
      'Check your printer’s printable area or increase the outside margin.',
    );
  if (flowing && !result.booklet && !s.foldGaps)
    add('folds', 'Fold spacing is off', 'Enable Space at folds for extra clearance at the creases.');
  const low = new Set(result.imageRegions?.filter((r) => lowResolution(r.ppi)).map((r) => r.blockId));
  const soft = cells.filter((c) => c.continuationOf === undefined && c.blockIds.some((id) => low.has(id)));
  if (soft.length)
    add(
      'resolution',
      'Images below 120 pixels per inch',
      'Review fine details at print size. Try a smaller layout or a higher resolution source.',
      soft,
    );
  const byCode = new Map<string, number>();
  for (const d of result.diagnostics) byCode.set(d.code, (byCode.get(d.code) || 0) + 1);
  return {
    status: findings.some((f) => f.level === 'error') ? 'error' : findings.length ? 'review' : 'clear',
    sheets: result.sheets,
    sides: result.pages,
    words: result.wordCount,
    ...(result.booklet
      ? {
          booklet: {
            pages: result.booklet.contentPages,
            paddedPages: result.booklet.pageCount,
            signatures: result.booklet.signatures,
          },
        }
      : flowing
        ? {
            grid: { columns: grid.columns, rows: grid.rows },
            foldGapMm: s.foldGaps ? s.foldGapMm : 0,
            marginMm: s.marginMm,
          }
        : {}),
    cells: cells.length,
    empty: blank.length,
    sparse: sparse.length,
    images: result.imageRegions?.length || 0,
    coverage,
    composition,
    findings: findings.map((f) => ({
      ...f,
      ...(flowing && { suggestion: suggestion(f.code, s, !!result.imageRegions?.length) }),
    })),
    diagnosticCounts: Object.fromEntries(byCode),
    timingsMs: Object.fromEntries(Object.entries(result.timings).map(([k, v]) => [k, Math.round(v)])),
    instructions:
      'Portrait Letter · actual size · duplex · flip on long edge. Check one sheet before printing the full book.',
  };
}
