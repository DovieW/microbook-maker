import type { RenderSettings } from './index';

/** PDF page rectangles on the folded sheet's nominal 4 × 4 cell grid. */
export function pdfSheetLayout(settings: RenderSettings) {
  const { cellsPerPage, twoCellShape } = settings.pdf;
  const widthCells = cellsPerPage === 1 || (cellsPerPage === 2 && twoCellShape === 'tall') ? 1 : 2;
  const heightCells = cellsPerPage === 4 || (cellsPerPage === 2 && twoCellShape === 'tall') ? 2 : 1;
  const columns = 4 / widthCells;
  const rows = 4 / heightCells;
  const capacity = columns * rows;
  const slots = Array.from({ length: capacity }, (_, i) => i);
  if (settings.readingOrder === 'quadrants') {
    // Group whole page rectangles by physical quadrant, then read within each quadrant.
    const quadrant = (slot: number) =>
      Math.floor((Math.floor(slot / columns) * heightCells) / 2) * 2 +
      Math.floor(((slot % columns) * widthCells) / 2);
    slots.sort((a, b) => quadrant(a) - quadrant(b) || a - b);
  }
  return {
    widthCells,
    heightCells,
    width: 153 * widthCells,
    height: 198 * heightCells,
    columns,
    rows,
    capacity,
    slots,
  };
}
