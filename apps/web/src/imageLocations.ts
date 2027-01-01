import {
  imageHeadingTreatment,
  type RenderSettings,
  type BookDocument,
  type RenderResult,
} from '@microbook/core';

export function imageLocations(
  doc: BookDocument,
  result?: RenderResult,
  settings?: RenderSettings,
  includeHeadings = false,
) {
  const cells = new Map<string, NonNullable<RenderResult['cells']>[number]>();
  for (const cell of result?.cells || []) {
    if (cell.continuationOf !== undefined) continue;
    for (const id of cell.blockIds) if (!cells.has(id)) cells.set(id, cell);
  }
  const assets = new Map(doc.assets.map((a) => [a.id, a]));
  const sections = new Map(doc.sections.map((s) => [s.id, s.title]));
  const regions = new Map(result?.imageRegions?.map((r) => [r.blockId, r]));
  // Fill missing image locations in two linear passes. A book with thousands
  // of excluded images should not walk the rest of the book for each one.
  const next = new Map<string, NonNullable<RenderResult['cells']>[number]>();
  let neighbor: NonNullable<RenderResult['cells']>[number] | undefined;
  for (let i = doc.blocks.length - 1; i >= 0; i--) {
    const b = doc.blocks[i];
    neighbor = cells.get(b.id) || neighbor;
    if (neighbor && b.kind === 'image') next.set(b.id, neighbor);
  }
  neighbor = undefined;
  return doc.blocks.flatMap((block) => {
    neighbor = cells.get(block.id) || neighbor;
    if (block.kind !== 'image') return [];
    const heading = imageHeadingTreatment(doc, block, settings);
    if (heading && !includeHeadings && !settings?.imageTreatments?.[block.id]) return [];
    const cell = cells.get(block.id);
    const context = cell || next.get(block.id) || neighbor;
    return [
      {
        block,
        heading,
        cell,
        context,
        region: regions.get(block.id),
        section: sections.get(block.sectionId) || block.source,
        asset: assets.get(block.assetId!),
      },
    ];
  });
}
export const printedLocation = (page: number, result?: RenderResult, index?: number) => {
  const placement = result?.booklet?.placements.find((p) => p.pageNumber === (index ?? 0) + 1);
  return placement
    ? `Page ${placement.pageNumber} · Signature ${placement.signature}`
    : `Sheet ${Math.floor(page / 2) + 1} · ${page % 2 ? 'Back' : 'Front'}`;
};
