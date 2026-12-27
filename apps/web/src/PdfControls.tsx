import { NumberInput } from './NumberInput';
import { Dropdown } from './ui';
import { bookletGeometry, pdfSheetLayout } from '@microbook/core';
import { ChevronDown } from 'lucide-react';
import type { Workspace } from './LayoutControls';
const mm = (points: number) => (Math.round((points * 254) / 72) / 10).toFixed(1);
export function PdfControls({ w }: { w: Workspace }) {
  const s = w.kept?.settings || w.draft;
  const pdf = s.pdf;
  const booklet = s.printFormat === 'booklet';
  const foldedLayout = pdfSheetLayout(s);
  const layout = booklet ? bookletGeometry(s) : foldedLayout;
  const pagesPerSide = booklet ? layout.columns * layout.rows * 2 : layout.columns * layout.rows;
  const sizeValue = pdf.cellsPerPage === 2 ? `2-${pdf.twoCellShape || 'wide'}` : String(pdf.cellsPerPage);
  return (
    <div className="pdf-controls">
      <p className="image-output-help">PDF pages keep their original text, fonts, and layout.</p>
      {!booklet && (
        <label className="field">
          <span>Size per PDF page</span>
          <Dropdown
            label="Size per PDF page"
            value={sizeValue}
            trigger={
              <>
                <span>
                  {foldedLayout.widthCells} × {foldedLayout.heightCells} cells
                </span>
                <ChevronDown size={14} />
              </>
            }
            options={[
              ['1', '1 cell (1 × 1)'],
              ['2-wide', '2 cells (2 × 1, wide)'],
              ['2-tall', '2 cells (1 × 2, tall)'],
              ['4', '4 cells (2 × 2)'],
            ]}
            onChange={(value) =>
              w.edit({
                pdf: {
                  ...pdf,
                  cellsPerPage: Number(value.split('-')[0]) as 1 | 2 | 4,
                  twoCellShape:
                    value === '2-tall' ? 'tall' : value === '2-wide' ? 'wide' : pdf.twoCellShape || 'wide',
                },
              })
            }
          />
        </label>
      )}
      <p className="image-output-help" aria-label="PDF page size summary">
        Up to {pagesPerSide} PDF pages per printed side.
        {!booklet && (
          <>
            {' '}
            Each page: {mm(layout.width)} × {mm(layout.height)} mm.
          </>
        )}
        {!booklet && pdf.cellsPerPage === 2 && <> Use 4 cells to increase both width and height.</>}
      </p>
      <label className="field">
        <span>Page rotation</span>
        <Dropdown
          label="PDF page rotation"
          value={pdf.rotation}
          options={[
            ['original', 'As in PDF'],
            ['auto', 'Best fit'],
            ['90', '90° clockwise'],
            ['180', '180°'],
            ['270', '90° counterclockwise'],
          ]}
          onChange={(value) => w.edit({ pdf: { ...pdf, rotation: value as typeof pdf.rotation } })}
        />
      </label>
      <label className="field">
        <span>Page padding</span>
        <span className="unit-input">
          <NumberInput
            aria-label="PDF page padding"
            min="0"
            max="12"
            step="0.5"
            value={pdf.paddingMm}
            onValueChange={(value) => w.edit({ pdf: { ...pdf, paddingMm: value } })}
          />
          <span>mm</span>
        </span>
      </label>
      {s.printFormat !== 'booklet' && (
        <label className="check-field">
          <span>Source page numbers</span>
          <input
            type="checkbox"
            checked={pdf.pageNumbers}
            onChange={(e) => w.edit({ pdf: { ...pdf, pageNumbers: e.target.checked } })}
          />
        </label>
      )}
      {booklet && (
        <small>
          One PDF page per booklet page. Increase both width and height to enlarge portrait pages.
        </small>
      )}
    </div>
  );
}
