import { imagePolicies, type RenderSettings, type Studio } from '@microbook/core';
import type { Workspace } from './LayoutControls';
import { NumberInput } from './NumberInput';
import { Dropdown } from './ui';

const grids = [4, 3, 2].flatMap((columns) =>
  [4, 3, 2].map(
    (rows) => [columns + 'x' + rows, columns + ' × ' + rows + ' · ' + columns * rows + ' cells'] as const,
  ),
);

export function StudioControls({
  w,
  s,
  group,
}: {
  w: Workspace;
  s: RenderSettings;
  group: 'grid' | 'fit' | 'spacing' | 'type' | 'headings' | 'images' | 'header';
}) {
  const t = s.studio;
  const edit = (change: Partial<Studio>) => w.edit({ studio: { ...t, ...change } });
  const select = (key: keyof Studio, label: string, options: ReadonlyArray<readonly [string, string]>) => (
    <label className="field">
      <span>{label}</span>
      <Dropdown
        label={label}
        value={String(t[key])}
        options={options}
        onChange={(value) => edit({ [key]: value })}
      />
    </label>
  );
  const number = (key: keyof Studio, label: string, unit: string, min: number, max: number, step: number) => (
    <label className="field">
      <span>{label}</span>
      <span className="unit-input">
        <NumberInput
          aria-label={label}
          value={Number(t[key])}
          min={min}
          max={max}
          step={step}
          onValueChange={(value) => {
            if (step !== 1 || Number.isInteger(value)) edit({ [key]: value });
          }}
        />
        <span>{unit}</span>
      </span>
    </label>
  );
  switch (group) {
    case 'grid':
      return (
        <label className="field">
          <span>Page grid</span>
          <Dropdown
            label="Page grid"
            options={grids}
            value={t.columns + 'x' + t.rows}
            onChange={(value) => {
              const [columns, rows] = value.split('x').map(Number);
              w.edit({
                studio: { ...t, columns, rows },
                ...(columns * rows !== 16 && { readingOrder: 'rows', foldGapEveryRow: true }),
              });
            }}
          />
        </label>
      );
    case 'fit':
      return (
        <>
          <label className="check-field">
            <span>Fit to a sheet limit</span>
            <input
              type="checkbox"
              checked={!!t.targetSheets}
              onChange={(e) =>
                edit({
                  targetSheets: e.target.checked ? 1 : 0,
                  minFontSizePx: Math.min(t.minFontSizePx, s.fontSizePx),
                })
              }
            />
          </label>
          {!!t.targetSheets && (
            <div className="studio-subgroup">
              {number('targetSheets', 'Sheet limit', '', 1, 500, 1)}
              {number('minFontSizePx', 'Minimum size', 'px', 4, s.fontSizePx, 0.25)}
              <small>
                Apply tries the largest text that fits. Extra sheets are kept if the minimum is too large.
              </small>
            </div>
          )}
        </>
      );
    case 'spacing':
      return (
        <>
          {s.foldGaps &&
            select('foldPattern', 'Fold spacing', [
              ['reading', 'Reading folds'],
              ['all', 'Every crease'],
              ['horizontal', 'Between rows'],
              ['vertical', 'Between columns'],
            ])}
          {number('columnGapMm', 'Column gap', 'mm', 0, 10, 0.25)}
          <small>Gaps are shared equally on both sides. Where gaps overlap, the larger one wins.</small>
        </>
      );
    case 'type':
      return (
        <>
          {select('alignment', 'Alignment', [
            ['justify', 'Justified'],
            ['left', 'Left'],
          ])}
          {['literata', 'plex-condensed'].includes(s.fontFamily) &&
            select('weight', 'Text weight', [
              ['regular', 'Regular'],
              ['medium', 'Medium'],
            ])}
          {number('trackingEm', 'Letter spacing', 'em', -0.03, 0.1, 0.005)}
        </>
      );
    case 'headings':
      return (
        <>
          {select('headingFace', 'Default headings', [
            ['serif', 'Serif'],
            ['body', 'Match body'],
          ])}
          {number('headingLines', 'Keep with lines', '', 1, 5, 1)}
        </>
      );
    case 'header':
      return select('header', 'Header style', [
        ['full', 'Full details'],
        ['compact', 'Compact'],
        ['title', 'Title only'],
      ]);
    case 'images':
      return (
        <>
          {select('artwork', 'Image sizing', imagePolicies)}
          <label className="check-field">
            <span>Rotate images to fit</span>
            <input
              type="checkbox"
              checked={t.autoRotate}
              onChange={(e) => edit({ autoRotate: e.target.checked })}
            />
          </label>
          {(t.artwork !== 'manual' || t.autoRotate) && (
            <small>
              Individual image choices take priority.{' '}
              {t.artwork === 'compact'
                ? 'Uses inline images to leave room for text.'
                : t.artwork === 'balanced'
                  ? 'Chooses sizes from shape, resolution and the page grid.'
                  : ''}
            </small>
          )}
        </>
      );
  }
}
