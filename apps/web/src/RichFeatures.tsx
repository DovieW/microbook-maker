import { NumberInput } from './NumberInput';
import { StudioControls } from './StudioControls';
import { settingsSchema, richFeaturesSchema, type RichFeatures as Features } from '@microbook/core';
import { Dropdown } from './ui';
import type { Workspace } from './LayoutControls';
export function RichFeatures({
  w,
  group,
}: {
  w: Workspace;
  group: 'navigation' | 'references' | 'passages' | 'headings' | 'images';
}) {
  const s = richFeaturesSchema.parse((w.kept?.settings || w.draft).rich || {});
  const edit = (change: Partial<Features>) => {
    const selected = w.draft.selectedSections;
    const noteSelection =
      change.notes && selected && w.doc?.sections.some((section) => section.id === 'notes')
        ? {
            selectedSections:
              change.notes === 'off'
                ? selected.filter((id) => id !== 'notes')
                : [...new Set([...selected, 'notes'])],
          }
        : {};
    w.edit({ rich: { ...s, ...change }, ...noteSelection });
  };
  const select = (key: keyof Features, label: string, options: [string, string][]) => (
    <label className="field feature-field">
      <span>{label}</span>
      <Dropdown
        label={label}
        value={s[key] as string}
        options={options}
        onChange={(value) => edit({ [key]: value })}
      />
    </label>
  );
  const check = (key: keyof Features, label: string) => (
    <label className="check-field">
      <span>{label}</span>
      <input type="checkbox" checked={!!s[key]} onChange={(e) => edit({ [key]: e.target.checked })} />
    </label>
  );
  const number = (key: 'passageGapEm' | 'passageIndentEm', label: string, max: number) => (
    <label className="field">
      <span>{label}</span>
      <span className="unit-input">
        <NumberInput
          aria-label={label}
          min={0}
          max={max}
          step={0.05}
          value={s[key]}
          onValueChange={(value) => edit({ [key]: value })}
        />
        <span>em</span>
      </span>
    </label>
  );
  if (group === 'navigation')
    return (
      <details className="layout-accordion-start">
        <summary>Navigation &amp; references</summary>
        {select('contents', 'Printed contents', [
          ['compact', 'Compact generated'],
          ['publisher', 'Publisher’s original'],
          ['none', 'None'],
        ])}
        {select('contentsDepth', 'Contents depth', [
          ['chapters', 'Parts and chapters'],
          ['all', 'All sections'],
        ])}
        {check('bookmarks', 'PDF bookmarks')}
        {select('bookmarkDepth', 'Bookmark depth', [
          ['chapters', 'Parts and chapters'],
          ['all', 'All sections'],
        ])}
        {(w.kept?.settings || w.draft).printFormat !== 'booklet' &&
          select('sheetHeaders', 'Sheet headers', [
            ['every', 'Every sheet'],
            ['first', 'First sheet only'],
            ['off', 'Off'],
          ])}
        {s.sheetHeaders !== 'off' && (
          <StudioControls w={w} s={settingsSchema.parse(w.kept?.settings || w.draft)} group="header" />
        )}
        {check('printDate', 'Print date')}
        {(w.kept?.settings || w.draft).printFormat !== 'booklet' &&
          check('chapterHeaders', 'Chapter names in mini headers')}
        {select('pageReferences', 'Original page references', [
          ['off', 'Off'],
          ['headers', 'Mini headers'],
          ['boundaries', 'Source boundaries'],
        ])}
        {!w.doc?.pageList?.length && !w.doc?.blocks.some((b) => b.pageLabel) && (
          <small>No original page markers supplied by this book.</small>
        )}
      </details>
    );
  if (group === 'references')
    return (
      <details>
        <summary>Links &amp; notes</summary>
        {select('urls', 'Printed URLs', [
          ['inline', 'After link text'],
          ['chapter', 'After chapter'],
          ['book', 'End of book'],
          ['hidden', 'Hidden'],
        ])}
        {check('internalReferences', 'Print internal link locations')}
        {check('clickableLinks', 'Clickable PDF links')}
        {select('notes', 'Note placement', [
          ['off', 'Omit notes'],
          ['section', 'After section'],
          ['chapter', 'After chapter'],
          ['paragraph', 'After referring paragraph'],
          ['book', 'End of book'],
          ['source', 'Source placement'],
          ['legacy', 'Existing layout'],
        ])}
        {s.notes === 'off' ? (
          <small>
            Hides linked footnotes, endnotes and their numbers. Choose After section for essay collections.
          </small>
        ) : (
          <label className="field">
            <span>Note size</span>
            <span className="unit-input">
              <NumberInput
                aria-label="Note size"
                min={70}
                max={120}
                step={5}
                value={Math.round(s.noteScale * 100)}
                onValueChange={(value) => edit({ noteScale: value / 100 })}
              />
              <span>%</span>
            </span>
          </label>
        )}
      </details>
    );
  if (group === 'passages')
    return (
      <details>
        <summary>Special passages</summary>
        {check('passages', 'Preserve passage formatting')}
        {(['quote', 'epigraph', 'letter', 'poetry', 'aside'] as const).map((type) => (
          <label className="check-field" key={type}>
            <span>
              {
                {
                  quote: 'Quotations',
                  epigraph: 'Epigraphs',
                  letter: 'Letters',
                  poetry: 'Poetry',
                  aside: 'Asides',
                }[type]
              }
            </span>
            <input
              type="checkbox"
              checked={s.passageTypes.includes(type)}
              onChange={(e) =>
                edit({
                  passageTypes: e.target.checked
                    ? [...s.passageTypes, type]
                    : s.passageTypes.filter((t) => t !== type),
                })
              }
            />
          </label>
        ))}
        {number('passageGapEm', 'Passage spacing', 2)}
        {number('passageIndentEm', 'Passage indentation', 3)}
      </details>
    );
  if (group === 'headings')
    return (
      <>
        {select('headingFonts', 'Heading source', [
          ['microbook', 'MicroBook'],
          ['publisher', 'Publisher when available'],
        ])}
        {!w.doc?.publisherFonts?.length && (
          <small>No usable publisher fonts found; MicroBook’s heading font will be used.</small>
        )}
        {check('dropCaps', 'Chapter drop caps')}
        <label className="field">
          <span>Drop cap height</span>
          <Dropdown
            label="Drop cap height"
            value={String(s.dropCapLines)}
            options={[
              ['2', 'Two lines'],
              ['3', 'Three lines'],
            ]}
            onChange={(v) => edit({ dropCapLines: Number(v) as 2 | 3 })}
          />
        </label>
      </>
    );
  const draft = w.kept?.settings || w.draft;
  const originalSvg = w.doc?.blocks.some(
    (block) =>
      block.kind === 'image' &&
      w.doc?.assets.some((asset) => asset.id === block.assetId && asset.mediaType === 'image/svg+xml') &&
      (draft.imageOutputOverrides?.[block.id]?.mode ?? draft.imageOutput?.mode ?? 'original') === 'original',
  );
  if (!originalSvg) return null;
  return (
    <details>
      <summary>SVG rendering</summary>
      {select('vectors', 'SVG rendering', [
        ['preserve', 'Keep vector detail'],
        ['raster', 'Rasterize for compatibility'],
      ])}
      <p className="image-output-help">
        Only affects SVG images using Original color. Grayscale and Laser optimized convert SVG artwork to
        pixels.
      </p>
    </details>
  );
}
