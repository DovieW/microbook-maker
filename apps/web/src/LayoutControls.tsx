import { NumberInput } from './NumberInput';
import { PdfControls } from './PdfControls';
import { version } from '../../../package.json';
import { useRef } from 'react';
import { Download, RotateCcw, Upload } from 'lucide-react';
import { LayoutLibrary, UndoControls } from './LayoutLibrary';
import { StudioControls } from './StudioControls';
import { ArtworkGallery } from './ArtworkGallery';
import {
  defaultSettings,
  newBookSettings,
  richFonts,
  fonts,
  modeLabels,
  settingsSchema,
  type RenderSettings,
} from '@microbook/core';
import { Dropdown } from './ui';
import { HeadingDetection } from './HeadingDetection';
import { RichFeatures } from './RichFeatures';
import { MetadataEditor } from './MetadataEditor';
import type { useWorkspace } from './useWorkspace';
import type { PreviewLoading } from './store';
export type Workspace = ReturnType<typeof useWorkspace>;
export function LayoutControls({ w }: { w: Workspace }) {
  const settingsInput = useRef<HTMLInputElement>(null);
  const s = settingsSchema.parse(w.kept?.settings || w.draft);
  const pdf = w.doc?.format === 'pdf';
  const rich = s.mode === 'book';
  const booklet = rich && s.printFormat === 'booklet';
  const fitting = rich && !pdf && !!s.studio.targetSheets;
  const number = (
    key: keyof RenderSettings,
    label: string,
    unit: string,
    min: number,
    max: number,
    step: number,
  ) => (
    <label className="field" key={key}>
      <span>{key === 'fontSizePx' ? (fitting ? 'Maximum size' : 'Text size') : label}</span>
      <span className="unit-input">
        <NumberInput
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={s[key] as number}
          onValueChange={(value) => w.edit({ [key]: value })}
        />
        <span>{unit}</span>
      </span>
    </label>
  );
  const check = (key: keyof RenderSettings, label: string) => (
    <label className="check-field" key={key}>
      <span>{key === 'fontSizePx' ? 'Text size' : label}</span>
      <input
        type="checkbox"
        checked={key === 'fillImageSpace' ? (s.fillImageSpace ?? true) : !!s[key]}
        onChange={(e) => w.edit({ [key]: e.target.checked })}
      />
    </label>
  );
  const notes = w.preview?.result?.diagnostics.length
    ? w.preview.result.diagnostics
    : w.doc?.diagnostics || [];
  const groups = Array.from(
    notes
      .reduce((map, n) => {
        const key = n.code + n.message;
        const old = map.get(key);
        map.set(key, { message: n.message, count: (old?.count || 0) + 1 });
        return map;
      }, new Map<string, { message: string; count: number }>())
      .values(),
  );
  return (
    <div className="layout-controls">
      <div
        className="segments mode-control"
        aria-label="Rendering mode"
        title={
          pdf
            ? 'PDF pages keep their original layout. Basic and Rich apply only to text and EPUB books.'
            : undefined
        }
      >
        {(['classic', 'book'] as const).map((m) => (
          <button
            key={m}
            aria-pressed={!pdf && w.mode === m}
            disabled={w.busy || pdf}
            onClick={() => w.switchMode(m)}
          >
            {modeLabels[m]}
          </button>
        ))}
      </div>
      {pdf && <small className="pdf-mode-label">PDF pages</small>}
      {!w.kept && ((rich && !pdf) || w.undo || w.redo) && (
        <div className="studio-toolbar">
          {rich && !pdf && <LayoutLibrary w={w} s={s} />}
          <UndoControls w={w} />
        </div>
      )}
      <fieldset disabled={!!w.kept}>
        {rich && (
          <label className="field print-format-field">
            <span>Print format</span>
            <Dropdown
              label="Print format"
              value={s.printFormat}
              options={[
                ['folded-sheet', 'Folded sheet'],
                ['booklet', 'Bound booklet'],
              ]}
              onChange={(value) => w.edit({ printFormat: value as RenderSettings['printFormat'] })}
            />
          </label>
        )}
        {rich && !pdf && !booklet && <StudioControls w={w} s={s} group="grid" />}
        {booklet && (
          <div className="booklet-settings">
            {(['pageWidth', 'pageHeight', 'piecesPerSignature'] as const).map((key) => (
              <label className="field" key={key}>
                <span>
                  {key === 'pageWidth'
                    ? 'Page width'
                    : key === 'pageHeight'
                      ? 'Page height'
                      : 'Folded pieces per signature'}
                </span>
                <Dropdown
                  label={
                    key === 'pageWidth'
                      ? 'Booklet page width'
                      : key === 'pageHeight'
                        ? 'Booklet page height'
                        : 'Folded pieces per signature'
                  }
                  value={String(s.booklet[key])}
                  options={Array.from(
                    { length: key === 'pageWidth' ? 2 : key === 'pageHeight' ? 4 : 8 },
                    (_, i) => [
                      String(i + 1),
                      `${i + 1}${key === 'piecesPerSignature' ? '' : i === 0 ? ' cell' : ' cells'}`,
                    ],
                  )}
                  onChange={(value) => w.edit({ booklet: { ...s.booklet, [key]: Number(value) } })}
                />
              </label>
            ))}
            <div className="booklet-size-diagram" aria-label="Open booklet size">
              <div style={{ aspectRatio: `${s.booklet.pageWidth * 153} / ${s.booklet.pageHeight * 198}` }}>
                Left
              </div>
              <div style={{ aspectRatio: `${s.booklet.pageWidth * 153} / ${s.booklet.pageHeight * 198}` }}>
                Right
              </div>
            </div>
            <small>
              Each page: {(Math.round(539.75 * s.booklet.pageWidth) / 10).toFixed(1)} ×{' '}
              {(Math.round(698.5 * s.booklet.pageHeight) / 10).toFixed(1)} mm ·{' '}
              {s.booklet.piecesPerSignature * 4} pages per signature
            </small>
            <label className="field">
              <span>Binding margin</span>
              <span className="unit-input">
                <NumberInput
                  aria-label="Binding margin"
                  min="0"
                  max="6"
                  step="0.5"
                  value={s.booklet.bindingMarginMm}
                  onValueChange={(value) => w.edit({ booklet: { ...s.booklet, bindingMarginMm: value } })}
                />
                <span>mm</span>
              </span>
            </label>
            {(['cutGuides', 'foldGuides', 'assemblyLabels'] as const).map((key) => (
              <label className="check-field" key={key}>
                <span>
                  {key === 'cutGuides'
                    ? 'Cut guides'
                    : key === 'foldGuides'
                      ? 'Fold guides'
                      : 'Assembly labels'}
                </span>
                <input
                  type="checkbox"
                  checked={s.booklet[key]}
                  onChange={(e) => w.edit({ booklet: { ...s.booklet, [key]: e.target.checked } })}
                />
              </label>
            ))}
            <small>
              Print at actual size, double-sided, flip on long edge. Cut the solid guides, fold the dashed
              guides, and nest pieces in numbered order.
            </small>
          </div>
        )}
        {pdf && <PdfControls w={w} />}
        {!pdf && (
          <>
            <label className="field font-field">
              <span>Font</span>
              <Dropdown
                label="Print font"
                value={s.fontFamily}
                options={rich ? richFonts : fonts}
                onChange={(fontFamily) => w.edit({ fontFamily })}
              />
            </label>
            {number(
              'fontSizePx',
              'Text size in CSS pixels',
              'px',
              fitting ? s.studio.minFontSizePx : 4,
              rich ? 12 : 10,
              rich ? 0.25 : 1,
            )}
            {rich && <StudioControls w={w} s={s} group="fit" />}
          </>
        )}
        {!booklet && (
          <>
            <label className="field">
              <span>Fold lines</span>
              <Dropdown
                label="Fold lines"
                value={s.borderStyle}
                options={['solid', 'dashed', 'dotted', ...(rich ? ['none'] : [])].map((v) => [
                  v,
                  v[0].toUpperCase() + v.slice(1),
                ])}
                onChange={(borderStyle) =>
                  w.edit({ borderStyle: borderStyle as RenderSettings['borderStyle'] })
                }
              />
            </label>
            {(!rich || pdf || s.studio.columns * s.studio.rows === 16) && (
              <label className="field">
                <span>Reading order</span>
                <Dropdown
                  label="Reading order"
                  value={s.readingOrder}
                  options={[
                    ['rows', 'Across rows'],
                    ['quadrants', 'By quadrant'],
                  ]}
                  onChange={(readingOrder) =>
                    w.edit({
                      readingOrder: readingOrder as RenderSettings['readingOrder'],
                      foldGapEveryRow: readingOrder === 'rows',
                    })
                  }
                />
              </label>
            )}
            {check('foldGaps', 'Space at folds')}
            {s.foldGaps && <>{number('foldGapMm', 'Fold gap size', 'mm', 0.5, 6, 0.25)}</>}
          </>
        )}
        {rich && !pdf && (
          <>
            {!booklet && check('positionHeaders', 'Position headers')}
            {number('lineHeight', 'Line height', '×', 0.5, 1.6, 0.05)}
            {!booklet && (
              <details>
                <summary>Margins &amp; folds</summary>
                {number('marginMm', 'Page margins', 'mm', 0, 12, 0.5)}
                <StudioControls w={w} s={s} group="spacing" />
              </details>
            )}
            {!!w.allImageEntries.length && (
              <details>
                <summary>Images</summary>
                <ArtworkGallery w={w} />
                <StudioControls w={w} s={s} group="images" />
                {check('fillImageSpace', 'Fill unused image space with text')}
                {check('includeImages', 'Include images')}
              </details>
            )}
            <RichFeatures w={w} group="navigation" />
            <RichFeatures w={w} group="references" />
            <details>
              <summary>Paragraphs</summary>
              <StudioControls w={w} s={s} group="type" />
              <label className="field">
                <span>Treatment</span>
                <Dropdown
                  label="Paragraphs"
                  value={s.paragraphStyle}
                  options={[
                    ['continuous', 'Continuous'],
                    ['lines', 'New line'],
                    ['spaced', 'Blank line'],
                    ['markers', 'Compact markers ¶'],
                  ]}
                  onChange={(paragraphStyle) =>
                    w.edit({ paragraphStyle: paragraphStyle as RenderSettings['paragraphStyle'] })
                  }
                />
              </label>
              {number('paragraphIndentEm', 'Indent', 'em', 0, 3, 0.1)}
              {number('paragraphGapEm', 'Paragraph gap', 'em', 0, 2, 0.1)}
              <RichFeatures w={w} group="passages" />
            </details>
            <details>
              <summary>Headings</summary>
              <StudioControls w={w} s={s} group="headings" />
              {(['chapter', 'part'] as const).map((kind) => (
                <div className="heading-group" key={kind}>
                  <label className="field">
                    <span>{kind === 'part' ? 'Part style' : 'Chapter style'}</span>
                    <Dropdown
                      label={kind === 'part' ? 'Part style' : 'Chapter style'}
                      value={s[`${kind}HeadingStyle`]}
                      options={[
                        ['upright', 'Upright'],
                        ['italic', 'Italic'],
                      ]}
                      onChange={(value) => w.edit({ [`${kind}HeadingStyle`]: value })}
                    />
                  </label>
                  {number(
                    `${kind}HeadingScale`,
                    kind === 'part' ? 'Part size' : 'Chapter size',
                    '×',
                    0.65,
                    kind === 'part' ? 3 : 2.5,
                    0.05,
                  )}
                  {number(
                    `${kind}HeadingGapEm`,
                    kind === 'part' ? 'Part spacing' : 'Chapter spacing',
                    'em',
                    0,
                    2,
                    0.05,
                  )}
                </div>
              ))}
              {number('headingScale', 'Other headings', '×', 0.65, 2.5, 0.05)}
              {check('headingRules', 'Divider lines')}
              <HeadingDetection w={w} settings={s} />
              <RichFeatures w={w} group="headings" />
            </details>
          </>
        )}
        {!pdf && (
          <details>
            <summary>Book details</summary>
            {w.metadata && (
              <MetadataEditor
                metadata={w.metadata}
                manualFields={w.docPrefs?.manualFields || []}
                onChange={w.editMetadata}
              />
            )}
          </details>
        )}
        <details>
          <summary>Advanced</summary>
          <p className="image-output-help">MicroBook {version}</p>
          <label className="field">
            <span>Preview loading</span>
            <Dropdown
              label="Preview loading"
              value={w.prefs.previewLoading}
              options={[
                ['standard', 'As you scroll'],
                ['smooth', 'Preload ahead'],
                ['all', 'Load everything'],
              ]}
              onChange={(previewLoading) =>
                w.prefs.patch({ previewLoading: previewLoading as PreviewLoading })
              }
            />
          </label>
          {rich && !pdf && (
            <>
              <label className="check-field">
                <span>Wrap printed contents titles</span>
                <input
                  type="checkbox"
                  checked={s.rich.contentsWrap}
                  onChange={(e) => w.edit({ rich: { ...s.rich, contentsWrap: e.target.checked } })}
                />
              </label>
              {check('sourcePageNumbers', 'Source page numbers')}
              <label className="field">
                <span>Opening image order</span>
                <Dropdown
                  label="Opening image order"
                  value={s.rich.openingImageOrder}
                  options={[
                    ['text-first', 'Text first'],
                    ['image-first', 'Image first'],
                    ['source', 'Keep source order'],
                  ]}
                  onChange={(openingImageOrder) =>
                    w.edit({
                      rich: {
                        ...s.rich,
                        openingImageOrder: openingImageOrder as typeof s.rich.openingImageOrder,
                      },
                    })
                  }
                />
              </label>
            </>
          )}
          <div className="settings-file-actions">
            <button
              className="full-button"
              onClick={() => {
                const url = URL.createObjectURL(
                  new Blob([JSON.stringify(s, null, 2)], { type: 'application/json' }),
                );
                const a = document.createElement('a');
                a.href = url;
                a.download = 'microbook-settings.json';
                a.click();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
              }}
            >
              <Download size={14} />
              Export settings
            </button>
            <button className="full-button" onClick={() => settingsInput.current?.click()}>
              <Upload size={14} />
              Import settings
            </button>
            <input
              ref={settingsInput}
              className="sr-only"
              type="file"
              accept=".json,application/json"
              aria-label="Import settings JSON"
              onChange={(event) => {
                void w.importSettings(event.target.files?.[0]);
                event.target.value = '';
              }}
            />
          </div>
          <button
            className="full-button"
            onClick={() => w.edit(rich && !pdf ? newBookSettings(w.doc) : defaultSettings(w.mode))}
          >
            <RotateCcw size={14} />
            Reset {pdf ? 'PDF' : modeLabels[w.mode]} settings
          </button>
          <small>
            {pdf
              ? 'Letter · PDF pages fit without cropping'
              : `${s.fontSizePx} px = ${s.fontSizePx * 0.75} pt · Letter · ${booklet ? 'Booklet' : rich ? s.studio.columns + ' × ' + s.studio.rows : '4 × 4'}`}
          </small>
          {groups.length > 0 && (
            <details>
              <summary>Import notes · {groups.length}</summary>
              <ul className="diagnostics">
                {groups.map((n, i) => (
                  <li key={i}>
                    {n.message}
                    {n.count > 1 ? ` ×${n.count}` : ''}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </details>
      </fieldset>
    </div>
  );
}
