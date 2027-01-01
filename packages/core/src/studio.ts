import { z } from 'zod';
import type { RenderSettings } from './index.ts';
import { bookletGeometry } from './booklet.ts';

/** Physical grid for flowing text only. Fixed PDFs and signatures have their own geometry. */
export const studioSchema = z.object({
  columns: z.number().int().min(2).max(4).default(4),
  rows: z.number().int().min(2).max(4).default(4),
  columnGapMm: z.number().min(0).max(10).default(0),
  foldPattern: z.enum(['reading', 'all', 'horizontal', 'vertical']).default('reading'),
  alignment: z.enum(['justify', 'left']).default('justify'),
  headingFace: z.enum(['serif', 'body']).default('serif'),
  weight: z.enum(['regular', 'medium']).default('regular'),
  trackingEm: z.number().min(-0.03).max(0.1).default(0),
  headingLines: z.number().int().min(1).max(5).default(1),
  header: z.enum(['full', 'compact', 'title']).default('full'),
  artwork: z.enum(['manual', 'balanced', 'compact', 'large']).default('manual'),
  autoRotate: z.boolean().default(false),
  targetSheets: z.number().int().min(0).max(500).default(0),
  minFontSizePx: z.number().min(4).max(12).default(5),
});
export type Studio = z.infer<typeof studioSchema>;

export function gridSlots({ rows, columns }: Studio, order: RenderSettings['readingOrder']) {
  if (rows === 4 && columns === 4 && order === 'quadrants')
    return [0, 1, 4, 5, 2, 3, 6, 7, 8, 9, 12, 13, 10, 11, 14, 15];
  return Array.from({ length: rows * columns }, (_, i) => i);
}

export function sheetCapacity(settings: RenderSettings) {
  if (settings.printFormat === 'booklet') {
    const { rows, columns } = bookletGeometry(settings);
    return rows * columns * 4;
  }
  return settings.studio.columns * settings.studio.rows * 2;
}

/** Coordinates in CSS px. Creases stay at physical fractions of Letter even
 * with a printer margin. Padding consumes space inside the affected edges. */
export function cellFrame(s: RenderSettings, slot: number) {
  const { columns, rows, columnGapMm, foldPattern } = s.studio;
  const column = slot % columns,
    row = Math.floor(slot / columns);
  const width = 816 / columns,
    height = 1056 / rows;
  const mm = 96 / 25.4;
  const halfGap = s.foldGaps ? (s.foldGapMm * mm) / 2 : 0;
  const outer = s.marginMm * mm;
  const xInset = Math.max(3, (columnGapMm * mm) / 2);
  const yInset = Math.max(2, Math.ceil((s.fontSizePx * (1.25 - s.lineHeight)) / 2));
  const horizontal = (boundary: number) => {
    if (!boundary || boundary === rows) return Math.max(yInset, outer);
    const fold =
      foldPattern === 'reading' ? s.foldGapEveryRow || boundary * 2 === rows : foldPattern !== 'vertical';
    return Math.max(yInset, fold ? halfGap : 0);
  };
  const vertical = (boundary: number) => {
    if (!boundary || boundary === columns) return Math.max(xInset, outer);
    const fold =
      foldPattern === 'reading'
        ? columns % 2 !== 0 || boundary * 2 === columns
        : foldPattern !== 'horizontal';
    return Math.max(xInset, fold ? halfGap : 0);
  };
  return {
    x: column * width,
    y: row * height,
    width,
    height,
    top: horizontal(row),
    bottom: horizontal(row + 1),
    left: vertical(column),
    right: vertical(column + 1),
  };
}

export interface FitTrial {
  sizePx: number;
  /** An interrupted trial records only the known lower bound. */
  sheets: number;
  stoppedEarly?: boolean;
}
export interface Composition {
  fontSizePx: number;
  targetSheets: number;
  trials: FitTrial[];
  passes: number;
  reused: boolean;
}

/** Probe the ceiling first, then bisect quarter-pixel sizes. Always keep a
 * complete minimum-size layout when a sheet budget is impossible. */
export async function fitType<T>(
  settings: RenderSettings,
  measure: (sizePx: number, cap?: number) => Promise<{ value: T; cells: number } | undefined>,
) {
  const { targetSheets, minFontSizePx } = settings.studio;
  const max = settings.fontSizePx;
  const min = targetSheets ? Math.min(max, minFontSizePx) : max;
  const sizes = [min];
  for (let i = Math.floor(min * 4) + 1; i / 4 < max; i++) sizes.push(i / 4);
  if (min !== max) sizes.push(max);
  const capacity = sheetCapacity(settings);
  const trials: FitTrial[] = [];
  let best: { value: T; sizePx: number } | undefined;
  let low = 0,
    high = sizes.length - 1;
  while (low <= high) {
    const i = !trials.length ? high : Math.floor((low + high) / 2);
    const sizePx = sizes[i];
    const attempt = await measure(sizePx, i === 0 ? undefined : capacity * targetSheets);
    const sheets = attempt ? Math.ceil(attempt.cells / capacity) : targetSheets + 1;
    if (targetSheets) trials.push({ sizePx, sheets, ...(!attempt && { stoppedEarly: true }) });
    if (attempt && (!targetSheets || sheets <= targetSheets || i === 0)) {
      best = { value: attempt.value, sizePx };
      low = i + 1;
    } else high = i - 1;
  }
  if (!best) throw new Error('Unable to measure the smallest text size.');
  return { ...best, trials };
}
