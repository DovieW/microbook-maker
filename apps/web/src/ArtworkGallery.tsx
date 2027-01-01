import * as Dialog from '@radix-ui/react-dialog';
import { Check, Images, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  imageLayoutForBlock,
  imageLayoutOptionsFor,
  imageLayoutOverride,
  imageRotationForBlock,
  imageRotationOptions,
  lowResolution,
  type ImageLayout,
  type ImageRotation,
  type RenderSettings,
} from '@microbook/core';
import { imageLayoutChanges, imageRotationChanges } from './imageLayoutSettings';
import { Dropdown, IconButton } from './ui';
import type { Workspace } from './LayoutControls';

const filters = [
  ['all', 'All images'],
  ['wide', 'Landscape'],
  ['tall', 'Portrait'],
  ['repeated', 'Repeated'],
  ['soft', 'Low resolution'],
  ['edited', 'Individual edits'],
  ['hidden', 'Excluded images'],
] as const;
const keep = ['keep', 'No change'] as const;
const inherit = ['inherit', 'Use book default'] as const;

function ContactSheet({ w, close, softOnly }: { w: Workspace; close: () => void; softOnly: boolean }) {
  const s = w.draft;
  const [filter, setFilter] = useState(softOnly ? 'soft' : 'all');
  const [selected, setSelected] = useState(new Set<string>());
  const [layout, setLayout] = useState('keep');
  const [rotation, setRotation] = useState('keep');
  const [visibility, setVisibility] = useState('keep');
  const items = useMemo(() => {
    const densities = new Map(w.preview?.result?.imageRegions?.map((region) => [region.blockId, region.ppi]));
    const counts = new Map<string, number>();
    for (const { block } of w.imageEntries)
      if (block.assetId) counts.set(block.assetId, (counts.get(block.assetId) || 0) + 1);
    const excluded = new Set(s.excludedImageIds);
    const sections = s.selectedSections && new Set(s.selectedSections);
    const labels = new Map(imageLayoutOptionsFor(s));
    return w.imageEntries.flatMap(({ asset, block, heading }, idx) => {
      if (!asset || heading) return [];
      const id = block.id;
      const angle = imageRotationForBlock(w.arranged, id);
      const ppi = densities.get(id);
      const soft = lowResolution(ppi);
      const wide = (asset.width || 0) > (asset.height || 0);
      const tall = (asset.width || 0) < (asset.height || 0);
      const edited =
        !!imageLayoutOverride(s, id) || s.imageRotations[id] !== undefined || !!s.imageOutputOverrides[id];
      const repeated = (counts.get(asset.id) || 0) > 1;
      const sectionOff = !!sections && !sections.has(block.sectionId),
        hidden = excluded.has(id) || sectionOff;
      const label = sectionOff
        ? 'Section off'
        : hidden
          ? 'Excluded'
          : !s.includeImages
            ? 'Images off'
            : labels.get(imageLayoutForBlock(w.arranged, id));
      return [
        {
          id,
          index: idx + 1,
          asset,
          angle,
          label,
          wide,
          tall,
          repeated,
          edited,
          hidden,
          sectionOff,
          soft,
          ppi,
        },
      ];
    });
  }, [w.imageEntries, w.arranged, s, w.preview]);
  const visible = items.filter(
    (item) => filter === 'all' || item[filter as Exclude<(typeof filters)[number][0], 'all'>],
  );
  const all = !!visible.length && visible.every((i) => selected.has(i.id));
  const toggle = (ids: string[], remove: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      for (const id of ids)
        if (remove) next.delete(id);
        else next.add(id);
      return next;
    });
  };
  function change() {
    const ids = Array.from(selected);
    if (!ids.length) return;
    const edit: Partial<RenderSettings> = {};
    if (layout !== 'keep') Object.assign(edit, imageLayoutChanges(s, ids, layout as ImageLayout | 'inherit'));
    if (rotation !== 'keep')
      Object.assign(
        edit,
        imageRotationChanges(
          s,
          ids,
          rotation === 'inherit' ? 'inherit' : (Number(rotation) as ImageRotation),
        ),
      );
    if (visibility !== 'keep') {
      const excluded = new Set(s.excludedImageIds);
      for (const id of ids)
        if (visibility === 'off') excluded.add(id);
        else excluded.delete(id);
      edit.excludedImageIds = Array.from(excluded).sort();
    }
    w.edit(edit);
    close();
  }
  const changed = [layout, rotation, visibility].some((v) => v !== 'keep');
  return (
    <>
      <div className="gallery-tools">
        <Dropdown label="Filter images" value={filter} options={filters} onChange={setFilter} />
        <button
          disabled={!visible.length}
          onClick={() =>
            toggle(
              visible.map((i) => i.id),
              all,
            )
          }
        >
          {all ? 'Deselect shown' : 'Select shown'} ({visible.length})
        </button>
        <button disabled={!selected.size} onClick={() => setSelected(new Set())}>
          Clear
        </button>
      </div>
      <div className="contact-sheet">
        {!visible.length && <p>No images match this filter.</p>}
        {visible.map(({ id, index, asset, angle, label, hidden, sectionOff, soft, ppi }) => (
          <button
            key={id}
            type="button"
            aria-label={'Image ' + index + ' · ' + label + (soft ? ' · ' + ppi + ' ppi' : '')}
            aria-pressed={selected.has(id)}
            className={hidden || sectionOff ? 'omitted' : ''}
            onClick={() => toggle([id], selected.has(id))}
          >
            <span className="gallery-image">
              <img
                alt=""
                decoding="async"
                loading="lazy"
                style={{ transform: 'rotate(' + angle + 'deg)' }}
                src={'/api/documents/' + w.doc!.id + '/assets/' + encodeURIComponent(asset.id)}
              />
            </span>
            <span className="gallery-label">
              <b>{index}</b>
              <span>{label}</span>
            </span>
            {soft && <span className="gallery-ppi">{ppi} ppi</span>}
            {selected.has(id) && <Check className="gallery-check" size={18} aria-hidden />}
          </button>
        ))}
      </div>
      <div className="gallery-changes">
        <div>
          <label>
            Layout
            <Dropdown
              label="Group layout"
              value={layout}
              onChange={setLayout}
              options={[keep, inherit, ...imageLayoutOptionsFor(s)]}
            />
          </label>
          <label>
            Orientation
            <Dropdown
              label="Group orientation"
              value={rotation}
              onChange={setRotation}
              options={[keep, inherit, ...imageRotationOptions]}
            />
          </label>
          <label>
            Visibility
            <Dropdown
              label="Group visibility"
              value={visibility}
              onChange={setVisibility}
              options={[keep, ['on', 'Include'], ['off', 'Exclude']]}
            />
          </label>
        </div>
        {(!s.includeImages || items.some((i) => i.sectionOff && selected.has(i.id))) && (
          <p>Hidden sections and the book’s Include images setting still apply.</p>
        )}
        <footer>
          <span role="status">
            {selected.size} selected
            {selected.size > 0 && selected.size !== visible.filter((i) => selected.has(i.id)).length
              ? ' across filters'
              : ''}
          </span>
          <button className="primary" onClick={change} disabled={!selected.size || !changed}>
            Update draft
          </button>
        </footer>
      </div>
    </>
  );
}

export function ArtworkGallery({
  w,
  softOnly = false,
  onEdit,
}: {
  w: Workspace;
  softOnly?: boolean;
  onEdit?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const count = w.imageEntries.filter((i) => i.asset && !i.heading).length;
  if (!count || w.kept) return null;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={softOnly ? 'check-adjust' : 'gallery-trigger'}>
        <Images size={16} />
        {softOnly ? (
          'Review low-resolution images'
        ) : (
          <>
            Review images <span>{count}</span>
          </>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="tips-overlay" />
        <Dialog.Content className="tips-dialog studio-dialog artwork-gallery">
          <header>
            <div>
              <Dialog.Title>Review images</Dialog.Title>
              <Dialog.Description>
                {softOnly
                  ? 'Below 120 ppi in the last preview. A smaller print size can improve detail.'
                  : 'Choose images to edit together. Apply your draft to update the book.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close images">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>
          <ContactSheet
            w={w}
            softOnly={softOnly}
            close={() => {
              setOpen(false);
              onEdit?.();
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
