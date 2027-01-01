import { useMemo, useState } from 'react';
import {
  imageOrderToken,
  orderedContent,
  type BookDocument,
  type CellMap,
  type ContentOrderItem,
} from '@microbook/core';
import { ListFilter } from 'lucide-react';
import { printedLocation } from './imageLocations';
import { SectionPreview } from './SectionPreview';
import { SectionSource } from './SectionSource';
import { hasSectionContent, sectionStatus } from './sectionContent';
import { AddContentDialog } from './CustomContentDialogs';
import { ImagesPane } from './ImagesPane';
import { ArtworkGallery } from './ArtworkGallery';
import { ContentPosition, ContentRowHeader } from './ContentRow';
import { AnimatedDisclosure } from './motion';
import { useContentReorderMotion } from './useContentReorderMotion';
import type { Workspace } from './LayoutControls';

type ContentFilter = 'all' | 'sections' | 'images' | 'custom';
const filterLabels: Record<ContentFilter, string> = {
  all: 'All content',
  sections: 'Sections',
  images: 'Images',
  custom: 'Added by you',
};

function pinGeneratedContents(
  order: ContentOrderItem[],
  doc: BookDocument,
  contentsSections: Set<string>,
  generated: boolean,
) {
  if (!generated) return order;
  const contentsIndex = order.findIndex((item) => item.kind === 'section' && contentsSections.has(item.id));
  if (contentsIndex < 0) return order;
  const byAnchor = new Map<string, string>();
  for (const block of doc.blocks)
    for (const key of [block.source, ...(block.anchorKeys || [])])
      if (!byAnchor.has(key)) byAnchor.set(key, block.sectionId);
  const readingSection = doc.navigation
    ?.map((entry) => byAnchor.get(entry.targetKey))
    .find((id) => id && !contentsSections.has(id));
  if (!readingSection) return order;
  const pinned = [...order];
  const [contents] = pinned.splice(contentsIndex, 1);
  const readingIndex = pinned.findIndex((item) => item.kind === 'section' && item.id === readingSection);
  pinned.splice(readingIndex < 0 ? 0 : readingIndex, 0, contents);
  return pinned;
}

export function ContentsPane({ w }: { w: Workspace }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ContentFilter>('all');
  const [drag, setDrag] = useState<{ token: string; target: string } | null>(null);
  const [announcement, announce] = useState('');
  const reorderKey = JSON.stringify((w.kept?.settings || w.draft).sectionOrder || []);
  const { listRef, captureBeforeReorder } = useContentReorderMotion(reorderKey);
  const locations = useMemo(() => {
    const map = new Map<string, CellMap>();
    const sections = new Map(w.doc?.blocks.map((block) => [block.id, block.sectionId]));
    for (const cell of w.preview?.result?.cells || []) {
      if (cell.sectionId && !map.has(cell.sectionId)) map.set(cell.sectionId, cell);
      for (const id of cell.blockIds) {
        const section = sections.get(id);
        if (section && !map.has(section)) map.set(section, cell);
      }
    }
    return map;
  }, [w.doc, w.preview?.result]);
  const bySection = useMemo(() => {
    const grouped = new Map<string, BookDocument['blocks']>();
    for (const b of w.doc?.blocks || []) {
      if (!grouped.has(b.sectionId)) grouped.set(b.sectionId, []);
      grouped.get(b.sectionId)!.push(b);
    }
    return grouped;
  }, [w.doc?.blocks]);
  if (!w.doc) return null;
  const doc = w.doc;
  const settings = w.kept?.settings || w.draft;
  const sourceOrder = orderedContent(doc, settings.sectionOrder);
  const sections = new Map(doc.sections.map((section) => [section.id, section]));
  const images = doc.blocks.filter((block) => block.kind === 'image');
  const editableImageIds = new Set(w.imageEntries.map((entry) => entry.block.id));
  const contentsSections = new Set(
    doc.blocks.filter((block) => block.tocContent).map((block) => block.sectionId),
  );
  const order = pinGeneratedContents(
    sourceOrder,
    doc,
    contentsSections,
    settings.rich.contents === 'compact',
  );
  const detached = new Set(order.filter((item) => item.kind === 'image').map((item) => item.id));
  const selected = settings.selectedSections || doc.sections.map((section) => section.id);
  const selectedSet = new Set(selected);
  const isIncluded = (id: string) =>
    id === 'notes' && settings.rich.notes !== 'legacy'
      ? settings.rich.notes !== 'off'
      : contentsSections.has(id) && settings.rich.contents !== 'publisher'
        ? settings.rich.contents === 'compact'
        : selectedSet.has(id);
  const allSelected = doc.sections.every((section) => isIncluded(section.id));
  const includedCount = doc.sections.filter((section) => isIncluded(section.id)).length;
  const imageById = new Map(images.map((b) => [b.id, b]));
  const imageIndexById = new Map(images.map((b, i) => [b.id, i]));
  const assetsById = new Map(doc.assets.map((a) => [a.id, a]));
  const visibleImage = (id: string) => {
    const block = imageById.get(id);
    const asset = assetsById.get(block?.assetId || '');
    const section = sections.get(block?.sectionId || '');
    const matches = `${section?.title || ''} ${asset?.alt || ''}`.toLowerCase().includes(query.toLowerCase());
    return matches && (filter !== 'custom' || !!block?.custom || !!asset?.custom);
  };
  const topLevelTokens = order.map((item) => (item.kind === 'section' ? item.id : imageOrderToken(item.id)));
  const targetPosition = (token: string) => {
    const explicit = topLevelTokens.indexOf(token);
    if (explicit >= 0) return explicit + 1;
    const parent = images.find((image) => imageOrderToken(image.id) === token)?.sectionId;
    return Math.max(1, topLevelTokens.indexOf(parent || '') + 1);
  };
  const move = (token: string, position: number, label: string) => {
    if (
      w.kept ||
      !Number.isInteger(position) ||
      position < 1 ||
      position > topLevelTokens.length + (topLevelTokens.includes(token) ? 0 : 1)
    )
      return;
    const tokens = topLevelTokens.filter((entry) => entry !== token);
    tokens.splice(position - 1, 0, token);
    captureBeforeReorder(JSON.stringify(tokens));
    w.edit({ sectionOrder: tokens });
    announce(`Moved ${label} to position ${position}`);
  };
  const restoreImage = (id: string) => {
    const tokens = topLevelTokens.filter((token) => token !== imageOrderToken(id));
    captureBeforeReorder(JSON.stringify(tokens));
    w.edit({ sectionOrder: tokens });
    announce('Restored image to its original section');
  };
  const toggleAll = (remove: boolean) => {
    const rich =
      contentsSections.size && settings.rich.contents !== 'publisher'
        ? { ...settings.rich, contents: remove ? ('none' as const) : ('compact' as const) }
        : settings.rich;
    w.edit({
      selectedSections: remove ? [] : null,
      rich: sections.has('notes')
        ? { ...rich, notes: remove ? 'off' : rich.notes === 'off' ? 'section' : rich.notes }
        : rich,
    });
  };
  const showSections = filter !== 'images';
  const showImages = filter !== 'sections';
  return (
    <div className="contents-pane unified-content-pane">
      <div className="contents-toolbar">
        <div className="content-filter-row">
          <input
            aria-label="Find content"
            type="search"
            placeholder="Find content…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <details className="content-filter-menu">
            <summary
              role="button"
              aria-label={`Filter content: ${filterLabels[filter]}`}
              title={`Filter: ${filterLabels[filter]}`}
            >
              <ListFilter size={16} />
            </summary>
            <div role="menu">
              {(Object.keys(filterLabels) as ContentFilter[]).map((value) => (
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={filter === value}
                  key={value}
                  onClick={(event) => {
                    setFilter(value);
                    event.currentTarget.closest('details')?.removeAttribute('open');
                  }}
                >
                  {filterLabels[value]}
                </button>
              ))}
            </div>
          </details>
          <AddContentDialog w={w} />
        </div>
        <div className="list-summary">
          <span>
            {includedCount} / {doc.sections.length} sections{allSelected || !includedCount ? ' included' : ''}
          </span>
          <span>
            {!allSelected && (
              <button disabled={!!w.kept} onClick={() => toggleAll(false)}>
                Select all
              </button>
            )}
            {includedCount > 0 && (
              <button disabled={!!w.kept} onClick={() => toggleAll(true)}>
                Deselect all
              </button>
            )}
          </span>
        </div>
        <div className="contents-order-tools">
          <span>Drag content or enter a position</span>
          <button
            disabled={!!w.kept || !w.draft.sectionOrder?.length}
            onClick={() => {
              captureBeforeReorder(JSON.stringify([]));
              w.edit({ sectionOrder: [] });
            }}
          >
            Restore order
          </button>
        </div>
      </div>
      {showImages && (
        <>
          <ArtworkGallery w={w} />
          <ImagesPane w={w} embedded controlsOnly />
        </>
      )}
      <span className="sr-only" role="status">
        {announcement}
      </span>
      <div className="contents-list" ref={listRef}>
        {order.map((item) => {
          if (item.kind === 'image') {
            if (!showImages || !visibleImage(item.id)) return null;
            const imageIndex = imageIndexById.get(item.id) ?? -1;
            return (
              <ContentImage
                key={imageOrderToken(item.id)}
                w={w}
                id={item.id}
                label={`Image ${imageIndex + 1}`}
                position={topLevelTokens.indexOf(imageOrderToken(item.id)) + 1}
                max={topLevelTokens.length}
                detached
                drag={drag}
                setDrag={setDrag}
                targetPosition={(token) => {
                  const explicit = topLevelTokens.indexOf(token);
                  if (explicit >= 0) return explicit + 1;
                  const imageId = token.startsWith('image:') ? token.slice(6) : '';
                  const parent = imageById.get(imageId)?.sectionId;
                  return Math.max(1, topLevelTokens.indexOf(parent || '') + 1);
                }}
                onMove={(position) => move(imageOrderToken(item.id), position, `image ${imageIndex + 1}`)}
                onRestore={() => restoreImage(item.id)}
              />
            );
          }
          const section = sections.get(item.id);
          if (!section) return null;
          const sectionImages = (bySection.get(section.id) || []).filter(
            (image) => image.kind === 'image' && !detached.has(image.id),
          );
          const matchingImages = sectionImages.filter((image) => visibleImage(image.id));
          const sectionMatches = section.title.toLowerCase().includes(query.toLowerCase());
          const customMatches = filter !== 'custom' || !!section.custom;
          const sectionBlocks = bySection.get(section.id) || [];
          // A section containing a single image is one editable item, not two copies of its title.
          const imageOnly =
            sectionBlocks.length === 1 &&
            sectionBlocks[0].kind === 'image' &&
            sectionImages.length === 1 &&
            editableImageIds.has(sectionImages[0].id);
          const showSection = showSections && sectionMatches && customMatches && !(showImages && imageOnly);
          if (!showSection && (!showImages || matchingImages.length === 0)) return null;
          return (
            <div className="content-section-group" key={section.id}>
              {showSection && (
                <SectionRow
                  w={w}
                  blocks={sectionBlocks}
                  item={item}
                  title={section.id === 'notes' ? 'Footnotes & endnotes' : section.title}
                  location={locations.get(section.id)}
                  included={isIncluded(section.id)}
                  generatedContents={
                    contentsSections.has(section.id) && settings.rich.contents !== 'publisher'
                  }
                  selected={selected}
                  settings={settings}
                  position={topLevelTokens.indexOf(section.id) + 1}
                  max={topLevelTokens.length}
                  drag={drag}
                  setDrag={setDrag}
                  targetPosition={targetPosition}
                  move={(position) => move(section.id, position, section.title)}
                />
              )}
              {showImages &&
                matchingImages.map((image) => {
                  const imageIndex = imageIndexById.get(image.id)!;
                  const sectionPosition = topLevelTokens.indexOf(section.id) + 1;
                  return (
                    <ContentImage
                      key={image.id}
                      w={w}
                      id={image.id}
                      sectionId={imageOnly ? section.id : undefined}
                      label={`Image ${imageIndex + 1}`}
                      position={sectionPosition}
                      max={topLevelTokens.length + (section.custom || imageOnly ? 0 : 1)}
                      drag={drag}
                      setDrag={setDrag}
                      targetPosition={(token) => {
                        const explicit = topLevelTokens.indexOf(token);
                        if (explicit >= 0) return explicit + 1;
                        const imageId = token.startsWith('image:') ? token.slice(6) : '';
                        const parent = imageById.get(imageId)?.sectionId;
                        return Math.max(1, topLevelTokens.indexOf(parent || '') + 1);
                      }}
                      onMove={(position) =>
                        move(
                          section.custom || imageOnly ? section.id : imageOrderToken(image.id),
                          position,
                          `image ${imageIndex + 1}`,
                        )
                      }
                    />
                  );
                })}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ContentImage({
  w,
  id,
  label,
  position,
  max,
  detached = false,
  movable = true,
  sectionId,
  drag,
  setDrag,
  targetPosition,
  onMove,
  onRestore,
}: {
  w: Workspace;
  id: string;
  label: string;
  position: number;
  max: number;
  detached?: boolean;
  movable?: boolean;
  sectionId?: string;
  drag: { token: string; target: string } | null;
  setDrag: (drag: { token: string; target: string } | null) => void;
  targetPosition: (token: string) => number;
  onMove: (position: number) => void;
  onRestore?: () => void;
}) {
  const token = sectionId || imageOrderToken(id);
  const active = w.docPrefs?.selectedImageId === id;
  return (
    <div
      className={`content-image-row${active ? ' selected' : ''}${detached ? ' detached' : ''}${drag?.target === token ? ' reorder-target' : ''}`}
      data-section-id={sectionId}
      data-content-token={token}
      aria-current={active ? true : undefined}
    >
      <ImagesPane
        w={w}
        embedded
        imageIds={[id]}
        sectionId={sectionId}
        rowPosition={
          (movable || detached) && (
            <ContentPosition
              token={token}
              title={label}
              position={position}
              max={max}
              disabled={!!w.kept}
              setDrag={setDrag}
              targetPosition={targetPosition}
              move={onMove}
            />
          )
        }
      />
      {detached && (
        <button className="content-image-restore" type="button" disabled={!!w.kept} onClick={onRestore}>
          Restore original position
        </button>
      )}
    </div>
  );
}

function SectionRow({
  w,
  blocks,
  item,
  title,
  location,
  included,
  generatedContents,
  selected,
  settings,
  position,
  max,
  drag,
  setDrag,
  targetPosition,
  move,
}: {
  w: Workspace;
  blocks: BookDocument['blocks'];
  item: ContentOrderItem;
  title: string;
  location?: CellMap;
  included: boolean;
  generatedContents: boolean;
  selected: string[];
  settings: Workspace['draft'];
  position: number;
  max: number;
  drag: { token: string; target: string } | null;
  setDrag: (drag: { token: string; target: string } | null) => void;
  targetPosition: (token: string) => number;
  move: (position: number) => void;
}) {
  if (item.kind !== 'section') return null;
  const active = w.selectedSectionId === item.id;
  const hasContent = hasSectionContent(blocks);
  const status = sectionStatus({
    included,
    hasContent,
    generated: generatedContents && included,
    previewReady: !!w.preview?.result,
    pending: w.dirty,
    location: location ? printedLocation(location.page, w.preview?.result, location.index) : undefined,
  });
  return (
    <div
      className={`contents-row${active ? ' selected' : ''}${drag?.target === item.id ? ' reorder-target' : ''}`}
      data-section-id={item.id}
      data-content-token={item.id}
      aria-current={active ? true : undefined}
    >
      <ContentRowHeader
        position={
          <ContentPosition
            token={item.id}
            title={title}
            position={position}
            max={max}
            disabled={!!w.kept || generatedContents}
            setDrag={setDrag}
            targetPosition={targetPosition}
            move={move}
          />
        }
        title={title}
        location={status}
        expanded={active}
        onOpen={() => w.jumpSection(item.id, included ? location?.index : undefined)}
      >
        <input
          type="checkbox"
          aria-label={`Include ${title}`}
          disabled={!!w.kept}
          checked={included}
          onChange={(event) => {
            if (item.id === 'notes') {
              const include = event.target.checked;
              w.edit({
                rich: { ...settings.rich, notes: include ? 'section' : 'off' },
                selectedSections: include
                  ? [...new Set([...selected, item.id])]
                  : selected.filter((id) => id !== item.id),
              });
              return;
            }
            if (generatedContents) {
              w.edit({ rich: { ...settings.rich, contents: event.target.checked ? 'compact' : 'none' } });
              return;
            }
            w.edit({
              selectedSections: event.target.checked
                ? [...new Set([...selected, item.id])]
                : selected.filter((id) => id !== item.id),
            });
          }}
        />
      </ContentRowHeader>
      <AnimatedDisclosure open={active}>
        {item.id === 'notes' && (
          <p className="section-status-note">Choose where notes print in Layout under Links &amp; notes.</p>
        )}
        {!included && (
          <p className="section-status-note">Excluded from your selection. Include it again to restore it.</p>
        )}
        {included && !hasContent && !generatedContents && (
          <p className="section-status-note">
            This imported section contains no text, images, or section breaks.
          </p>
        )}
        {included && hasContent && !location && !w.dirty && w.preview?.result && (
          <p className="section-status-note">
            This section has imported content, but no printed location in the applied preview. Inspect its
            source content to check what it contains.
          </p>
        )}
        {w.dirty && included && hasContent && !location && (
          <p className="section-status-note">
            The preview shows the last applied version. Click Apply to update it.
          </p>
        )}
        {included && location && w.preview && (
          <SectionPreview
            renderId={w.preview.id}
            title={title}
            cell={location}
            region={w.preview.result?.sectionRegions?.find((region) => region.sectionId === item.id)}
          />
        )}
        <SectionSource key={item.id} doc={w.doc!} sectionId={item.id} title={title} blocks={blocks} />
      </AnimatedDisclosure>
    </div>
  );
}
