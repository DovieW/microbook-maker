import { NumberInput } from './NumberInput';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  repeatedImageGroups,
  imageOutputQuery,
  settingsSchema,
  defaultImageLayout,
  imageLayoutOptionsFor,
  imageLayoutValue,
  defaultImageRotation,
  imageRotationForBlock,
  imageRotationOptions,
  type ImageRotation,
  type ImageLayout,
} from '@microbook/core';
import { imageRotationChanges } from './imageLayoutSettings';
import { RepeatedImageControls } from './RepeatedImageControls';
import { StudioControls } from './StudioControls';
import { ImageOutputControls } from './ImageOutputControls';
import { ImageRotationControls } from './ImageRotationControls';
import { ImagePreview, type PreviewImage } from './ImagePreview';
import { RichFeatures } from './RichFeatures';
import { ImageTreatmentControls } from './ImageTreatmentControls';
import { Dropdown } from './ui';
import { printedLocation } from './imageLocations';
import { ImageHeadingControls } from './ImageHeadingControls';
import { ContentRowHeader } from './ContentRow';
import { ImageContentDialog } from './CustomContentDialogs';
import { AnimatedDisclosure } from './motion';
import type { Workspace } from './LayoutControls';
export function ImagesPane({
  w,
  query: suppliedQuery,
  imageIds,
  embedded = false,
  controlsOnly = false,
  rowPosition,
  sectionId,
}: {
  w: Workspace;
  query?: string;
  imageIds?: string[];
  embedded?: boolean;
  controlsOnly?: boolean;
  rowPosition?: ReactNode;
  sectionId?: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [previewImage, setPreviewImage] = useState<PreviewImage>();
  const previewTrigger = useRef<HTMLElement | null>(null);
  const showPreview = (trigger: HTMLElement, blockId: string, src: string, alt: string, title: string) => {
    previewTrigger.current = trigger;
    w.selectImage(blockId);
    setPreviewImage({
      src,
      alt,
      title,
      blockId,
      output: draft.imageOutputOverrides[blockId] ?? draft.imageOutput,
    });
  };
  const doc = w.doc!;
  const draft = w.kept ? settingsSchema.parse(w.kept.settings) : w.draft;
  const images = w.imageEntries;
  const activeQuery = (suppliedQuery ?? query).toLowerCase();
  const entries = controlsOnly
    ? []
    : imageIds
      ? imageIds.flatMap((id) => w.imageLookup.entries.get(id) ?? [])
      : w.allImageEntries;
  const matches = activeQuery
    ? entries.filter(({ section, asset }) =>
        (section + ' ' + (asset?.alt || '')).toLowerCase().includes(activeQuery),
      )
    : entries;
  const filteredImages = matches.filter(({ block }) => w.imageLookup.positions.has(block.id));
  const headings = matches.filter(({ block }) => !w.imageLookup.positions.has(block.id));
  useEffect(() => {
    const node = root.current?.querySelector(
      `[data-image-id="${CSS.escape(w.docPrefs?.selectedImageId || '')}"]`,
    );
    if (node?.closest('details')) node.closest('details')!.open = true;
    const header = node?.querySelector('.content-row-header') || node;
    header?.scrollIntoView({ block: 'nearest' });
    const body = node?.closest('.sidebar-body');
    const toolbar = body?.querySelector('.contents-toolbar');
    if (header && body && toolbar) {
      const overlap = toolbar.getBoundingClientRect().bottom + 8 - header.getBoundingClientRect().top;
      if (overlap > 0) body.scrollTop -= overlap;
    }
  }, [w.docPrefs?.selectedImageId]);
  return (
    <div className={`images-pane${embedded ? ' embedded-images' : ''}`} ref={root}>
      <ImagePreview
        image={
          previewImage && {
            ...previewImage,
            rotation: imageRotationForBlock(w.arranged, previewImage.blockId),
            rotationOverride: draft.imageRotations[previewImage.blockId],
            output: draft.imageOutputOverrides[previewImage.blockId] ?? draft.imageOutput,
          }
        }
        onChoose={
          w.kept
            ? undefined
            : (output) => {
                if (previewImage)
                  w.edit({
                    imageOutputOverrides: { ...draft.imageOutputOverrides, [previewImage.blockId]: output },
                  });
              }
        }
        onRotate={
          w.kept
            ? undefined
            : (rotation) => {
                if (previewImage)
                  w.edit({ imageRotations: { ...draft.imageRotations, [previewImage.blockId]: rotation } });
              }
        }
        onInheritRotation={
          w.kept
            ? undefined
            : () => {
                if (previewImage) w.edit(imageRotationChanges(draft, [previewImage.blockId], 'inherit'));
              }
        }
        onClose={() => setPreviewImage(undefined)}
        returnFocus={() => previewTrigger.current?.focus()}
      />
      {!embedded && !controlsOnly && (
        <div className="images-toolbar content-filter-row">
          <input
            aria-label="Find image"
            type="search"
            placeholder="Find image…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      )}
      {!embedded && !controlsOnly && (
        <a className="image-test-print" href="/api/image-test-print" target="_blank" rel="noopener">
          Test print · Compare image output
        </a>
      )}
      {(!embedded || controlsOnly) && (
        <details className="image-defaults">
          <summary>Defaults</summary>
          <fieldset disabled={!!w.kept}>
            <StudioControls w={w} s={draft} group="images" />
            <ImageOutputControls w={w} />
            <RichFeatures w={w} group="images" />
            <label className="check-field">
              <span>Include images</span>
              <input
                type="checkbox"
                checked={draft.includeImages}
                onChange={(e) => w.edit({ includeImages: e.target.checked })}
              />
            </label>
            <label className="field">
              <span>{draft.studio.artwork === 'manual' ? 'Image layout' : 'Fallback layout'}</span>
              <Dropdown
                label="Default image layout"
                value={imageLayoutValue(draft, defaultImageLayout(draft))}
                options={imageLayoutOptionsFor(draft)}
                onChange={(value) =>
                  w.edit({
                    imageLayout: value as ImageLayout,
                    studio: { ...draft.studio, artwork: 'manual' },
                  })
                }
              />
            </label>
            <label className="field">
              <span>{draft.studio.autoRotate ? 'Base orientation' : 'Orientation'}</span>
              <Dropdown
                label="Default image orientation"
                value={String(defaultImageRotation(draft))}
                options={imageRotationOptions}
                onChange={(value) =>
                  w.edit({
                    imageRotation: Number(value) as ImageRotation,
                    studio: { ...draft.studio, autoRotate: false },
                  })
                }
              />
            </label>
            <label className="check-field">
              <span>Fill unused image space with text</span>
              <input
                type="checkbox"
                checked={draft.fillImageSpace ?? true}
                onChange={(e) => w.edit({ fillImageSpace: e.target.checked })}
              />
            </label>
            <p className="image-output-help">
              Following text can fill the space below{' '}
              {draft.printFormat === 'booklet' ? 'full-page' : 'full-cell'} images.
            </p>
            <label className="field">
              <span>Image scale</span>
              <NumberInput
                aria-label="Image scale"
                min=".2"
                max="1"
                step=".1"
                value={draft.imageScale}
                onValueChange={(value) => w.edit({ imageScale: value })}
              />
            </label>
          </fieldset>
        </details>
      )}
      {(!embedded || controlsOnly) && repeatedImageGroups(doc).length > 0 && (
        <details className="repeated-images">
          <summary>Repeated images</summary>
          {repeatedImageGroups(doc).map((group) => {
            const asset = doc.assets.find((a) => a.id === group[0].assetId);
            const includedCount = group.filter((b) => !draft.excludedImageIds.includes(b.id)).length;
            return (
              <details className="repeated-image" key={group[0].assetId}>
                <summary>
                  {asset && (
                    <img
                      src={`/api/documents/${doc.id}/assets/${asset.id}${imageOutputQuery({ mode: 'original', strength: 'gentle' }, imageRotationForBlock(w.arranged, group[0].id))}`}
                      alt=""
                      loading="lazy"
                    />
                  )}
                  <span>
                    <strong>{group.length} matching images</strong>
                    <small>Shared artwork and settings</small>
                  </span>
                  <input
                    type="checkbox"
                    aria-label={`Include all ${group.length} occurrences of repeated image ${group[0].assetId}`}
                    title={
                      includedCount === group.length ? 'Uncheck all occurrences' : 'Check all occurrences'
                    }
                    disabled={!!w.kept || !draft.includeImages}
                    checked={includedCount === group.length}
                    ref={(node) => {
                      if (node) node.indeterminate = includedCount > 0 && includedCount < group.length;
                    }}
                    onClick={(event) => event.stopPropagation()}
                    onChange={(event) => {
                      const ids = new Set(group.map((b) => b.id));
                      w.edit({
                        excludedImageIds: event.target.checked
                          ? draft.excludedImageIds.filter((id) => !ids.has(id))
                          : [...new Set([...draft.excludedImageIds, ...ids])].sort(),
                      });
                    }}
                  />
                </summary>
                <div className="repeated-image-expanded">
                  {asset && (
                    <img
                      className="repeated-image-preview"
                      src={`/api/documents/${doc.id}/assets/${asset.id}${imageOutputQuery(
                        draft.imageOutputOverrides[group[0].id] ?? draft.imageOutput,
                        imageRotationForBlock(w.arranged, group[0].id),
                      )}`}
                      alt={asset.alt || 'Repeated image'}
                    />
                  )}
                  <RepeatedImageControls w={w} group={group} />
                </div>
              </details>
            );
          })}
        </details>
      )}
      {!controlsOnly && (
        <div className="image-list">
          {filteredImages.map(({ block, asset, section, cell, context, heading }) => {
            const i = w.imageLookup.positions.get(block.id)!;
            const rotation = imageRotationForBlock(w.arranged, block.id);
            const sideways = rotation === 90 || rotation === 270;
            const included =
              (!!heading || !draft.excludedImageIds.includes(block.id)) &&
              (!sectionId || !draft.selectedSections || draft.selectedSections.includes(sectionId));
            const active = block.id === w.docPrefs?.selectedImageId;
            const sectionIncluded =
              !draft.selectedSections || draft.selectedSections.includes(block.sectionId);
            const locationLabel = !sectionIncluded
              ? 'Excluded with section'
              : !included
                ? 'Excluded'
                : !draft.includeImages && !heading
                  ? 'Hidden by image settings'
                  : !w.preview?.result
                    ? 'Preview not generated'
                    : cell
                      ? printedLocation(cell.page, w.preview?.result, cell.index)
                      : w.dirty
                        ? 'No location in applied preview'
                        : 'No visible content with current settings';
            const thumbnail = (
              <button
                className="image-thumbnail"
                aria-label={`Preview image ${i + 1}`}
                onClick={(event) =>
                  asset &&
                  showPreview(
                    event.currentTarget,
                    block.id,
                    `/api/documents/${doc.id}/assets/${asset.id}`,
                    asset.alt,
                    section,
                  )
                }
              >
                {asset && (
                  <img
                    src={`/api/documents/${doc.id}/assets/${asset.id}${imageOutputQuery({ mode: 'original', strength: 'gentle' }, imageRotationForBlock(w.arranged, block.id))}`}
                    alt=""
                    loading="lazy"
                  />
                )}
              </button>
            );
            const include = (
              <input
                type="checkbox"
                aria-label={`Include image ${i + 1}`}
                disabled={!!w.kept || !!heading || !draft.includeImages}
                checked={included}
                onChange={(e) =>
                  w.edit({
                    ...(sectionId
                      ? {
                          selectedSections: e.target.checked
                            ? [
                                ...new Set([
                                  ...(draft.selectedSections || doc.sections.map((s) => s.id)),
                                  sectionId,
                                ]),
                              ]
                            : (draft.selectedSections || doc.sections.map((s) => s.id)).filter(
                                (id) => id !== sectionId,
                              ),
                        }
                      : {}),
                    excludedImageIds: e.target.checked
                      ? draft.excludedImageIds.filter((id) => id !== block.id)
                      : sectionId
                        ? draft.excludedImageIds
                        : [...new Set([...draft.excludedImageIds, block.id])].sort(),
                  })
                }
              />
            );
            return (
              <div
                className={`image-choice${active ? ' selected' : ''}${included ? '' : ' excluded'}`}
                data-image-id={block.id}
                aria-current={active ? true : undefined}
                key={block.id}
                onClick={(event) => {
                  if (
                    !(event.target as HTMLElement).closest(
                      'button, input, select, label, fieldset, summary, a',
                    )
                  )
                    w.selectImage(block.id);
                }}
              >
                {embedded ? (
                  <ContentRowHeader
                    position={rowPosition}
                    title={section || `Image ${i + 1}`}
                    location={locationLabel}
                    label={`Image ${i + 1} details`}
                    expanded={active}
                    onOpen={() => w.jumpImage(block.id)}
                    thumbnail={thumbnail}
                  >
                    {include}
                  </ContentRowHeader>
                ) : (
                  <div className="image-choice-main">
                    {thumbnail}
                    <div className="image-description">
                      <button
                        className="image-title"
                        aria-label={`Image ${i + 1} details`}
                        aria-expanded={active}
                        onClick={() => w.selectImage(block.id)}
                        title={w.prefs.spoilerFree ? undefined : section}
                      >
                        {section || `Image ${i + 1}`}
                      </button>
                      {!embedded && (
                        <small>
                          Image {i + 1}
                          {heading ? ' · Heading' : ''}
                        </small>
                      )}
                      {!cell && !embedded && <small>{locationLabel}</small>}
                      <button
                        className="image-location"
                        aria-label={
                          cell
                            ? `Show image ${i + 1}: ${printedLocation(cell.page, w.preview?.result, cell.index)}`
                            : `Go to context for image ${i + 1}`
                        }
                        disabled={!cell && !context}
                        onClick={() => w.jumpImage(block.id)}
                      >
                        {cell ? locationLabel : 'Go to context'}
                      </button>
                    </div>
                    {include}
                  </div>
                )}
                <AnimatedDisclosure open={active} className="image-expanded-motion">
                  <div className="image-expanded">
                    {asset && (
                      <button
                        className="image-preview-button"
                        aria-label={`Enlarge image ${i + 1}`}
                        onClick={(event) =>
                          showPreview(
                            event.currentTarget,
                            block.id,
                            `/api/documents/${doc.id}/assets/${asset.id}`,
                            asset.alt,
                            section,
                          )
                        }
                      >
                        <img
                          className="image-large-preview"
                          width={sideways ? asset.height : asset.width}
                          height={sideways ? asset.width : asset.height}
                          src={`/api/documents/${doc.id}/assets/${asset.id}${imageOutputQuery(draft.imageOutputOverrides[block.id] ?? draft.imageOutput, rotation)}`}
                          alt={asset.alt || `Image ${i + 1}`}
                        />
                      </button>
                    )}
                    <fieldset className="image-detail" disabled={!!w.kept}>
                      <ImageTreatmentControls w={w} block={block} heading={heading} />
                      {!heading && (
                        <ImageRotationControls
                          rotation={rotation}
                          override={draft.imageRotations[block.id]}
                          onInherit={() => w.edit(imageRotationChanges(draft, [block.id], 'inherit'))}
                          onChange={(rotation) =>
                            w.edit({ imageRotations: { ...draft.imageRotations, [block.id]: rotation } })
                          }
                          count={
                            doc.blocks.filter((b) => b.kind === 'image' && b.assetId === block.assetId).length
                          }
                          onMatch={() =>
                            w.edit(
                              imageRotationChanges(
                                draft,
                                doc.blocks
                                  .filter((b) => b.kind === 'image' && b.assetId === block.assetId)
                                  .map((b) => b.id),
                                draft.imageRotations[block.id] ?? 'inherit',
                              ),
                            )
                          }
                        />
                      )}
                      {!heading && <ImageOutputControls w={w} blockId={block.id} />}
                      {!heading && asset && (
                        <div className="image-source-actions">
                          <ImageContentDialog w={w} blockId={block.id} defaultAlt={asset.alt} />
                          {block.originalAssetId && (
                            <button onClick={() => void w.restoreDocumentImage(block.id)}>
                              Restore original
                            </button>
                          )}
                        </div>
                      )}
                      {heading && (
                        <ImageHeadingControls doc={doc} block={block} draft={draft} onEdit={w.edit} />
                      )}
                    </fieldset>
                  </div>
                </AnimatedDisclosure>
              </div>
            );
          })}
        </div>
      )}
      {!controlsOnly && headings.length > 0 && (
        <details className="heading-artwork">
          <summary>Heading artwork · {headings.length}</summary>
          {headings.map(({ block, heading, cell, context }) => (
            <div className="heading-artwork-row" data-image-id={block.id} key={block.id}>
              <button className="heading-artwork-select" onClick={() => w.selectImage(block.id)}>
                {heading?.text}
              </button>
              <AnimatedDisclosure open={w.docPrefs?.selectedImageId === block.id}>
                <div>
                  <button
                    className="image-location"
                    disabled={!cell && !context}
                    onClick={() => w.jumpImage(block.id)}
                  >
                    {cell ? printedLocation(cell.page, w.preview?.result, cell.index) : 'Go to context'}
                  </button>
                  <fieldset disabled={!!w.kept}>
                    <ImageTreatmentControls w={w} block={block} heading={heading} />
                    {!heading && (
                      <ImageRotationControls
                        rotation={imageRotationForBlock(w.arranged, block.id)}
                        override={draft.imageRotations[block.id]}
                        onInherit={() => w.edit(imageRotationChanges(draft, [block.id], 'inherit'))}
                        onChange={(rotation) =>
                          w.edit({ imageRotations: { ...draft.imageRotations, [block.id]: rotation } })
                        }
                        count={
                          doc.blocks.filter((b) => b.kind === 'image' && b.assetId === block.assetId).length
                        }
                        onMatch={() =>
                          w.edit(
                            imageRotationChanges(
                              draft,
                              doc.blocks
                                .filter((b) => b.kind === 'image' && b.assetId === block.assetId)
                                .map((b) => b.id),
                              draft.imageRotations[block.id] ?? 'inherit',
                            ),
                          )
                        }
                      />
                    )}
                    {!heading && <ImageOutputControls w={w} blockId={block.id} />}
                    <ImageHeadingControls doc={doc} block={block} draft={draft} onEdit={w.edit} />
                  </fieldset>
                </div>
              </AnimatedDisclosure>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
