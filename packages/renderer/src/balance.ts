import type { Block, CellMap } from '@microbook/core';

// A reserved figure sometimes leaves a hole between the last paragraph of
// an essay and the first heading of the next. Share the trailing prose
// between nearby cells before measuring destinations and reading progress.
// Never move a heading, caption, or note. Keep source order among paragraphs.
export function balanceBeforeFigures(
  cells: CellMap[],
  flows: HTMLElement[],
  blocks: Block[],
  sources: Map<string, string>,
  fragment: (el: HTMLElement, start: number, end: number) => HTMLElement,
  justify: boolean,
) {
  if (!cells.some((c) => c.span)) return;
  const byId = new Map(blocks.map((block, index) => [block.id, { block, index }]));
  function rebuild(cell: CellMap) {
    const ids = new Set<string>();
    cell.text = '';
    for (const r of cell.ranges || []) {
      if (cell.text && !ids.has(r.blockId)) cell.text += '\n';
      ids.add(r.blockId);
      cell.text += (sources.get(r.blockId) || '').slice(r.start, r.end);
    }
    cell.blockIds = [...ids];
    cell.sectionId = byId.get(cell.blockIds[0])?.block.sectionId;
    delete cell.blank;
  }

  function fits(flow: HTMLElement) {
    const bounds = flow.getBoundingClientRect();
    return Array.from(flow.children).every((child) => {
      const r = child.getBoundingClientRect();
      return (
        (!r.width && !r.height) ||
        (r.bottom <= bounds.bottom + 0.1 &&
          r.right <= bounds.right + 0.1 &&
          r.left >= bounds.left - 0.1 &&
          child.scrollWidth <= Math.ceil(r.width) + 1)
      );
    });
  }

  function share(i: number, threshold: number, borrow: boolean) {
    const right = cells[i],
      to = flows[i];
    if (
      i < 1 ||
      right.span ||
      right.continuationOf !== undefined ||
      to.querySelector('.book-header,.image-group')
    )
      return;
    const dest = to.getBoundingClientRect(),
      last = to.lastElementChild;
    const used = last ? Math.max(0, last.getBoundingClientRect().bottom - dest.top) : 0;
    if (right.blockIds.length && used >= dest.height * threshold) return;
    // Between consecutive spreads, only restore text that follows the
    // intervening illustration in the source and was pulled ahead of it.
    let k = i - 1,
      after = -1;
    while (k >= 0 && (cells[k].span || cells[k].continuationOf !== undefined)) {
      const owner = cells[cells[k].continuationOf ?? k];
      const figure = owner.blockIds.find((id) => byId.get(id)?.block.kind === 'image');
      if (!figure) return;
      after = Math.max(after, byId.get(figure)!.index);
      k--;
    }
    if (k < 0) return;
    const left = cells[k],
      from = flows[k];
    if (!left.ranges?.length) return;
    // If a paragraph just spilled onto its own, redistribute the last
    // few paragraphs across three cells, keeping the fragment contiguous.
    if (borrow && k === i - 1 && !right.blockIds.length) share(k, 0.4, false);
    const tail = from.lastElementChild as HTMLElement | null;
    if (!tail?.matches('p[data-block]')) return;
    const source = from.getBoundingClientRect(),
      end = tail.getBoundingClientRect().bottom;
    const target = (end - source.top - used) / 2;
    if (target <= 0) return;
    const anchor =
      Array.from(to.children).find((child) => !child.matches('.cell-position,.sheet-header')) || null;
    let best = Infinity,
      first: HTMLElement | undefined,
      split = -1;
    let node: HTMLElement | null = tail;
    for (let j = left.ranges.length - 1; j >= 0 && node; j--) {
      const r = left.ranges[j],
        entry = byId.get(r.blockId),
        b = entry?.block;
      if (
        node.dataset.block !== r.blockId ||
        !entry ||
        entry.index <= after ||
        !b ||
        !['paragraph', 'list-item'].includes(b.kind) ||
        b.captionFor ||
        b.note ||
        b.generated ||
        b.passage ||
        node.querySelector('.drop-cap')
      )
        break;
      const moved = end - node.getBoundingClientRect().top;
      if (moved + used > dest.height) break;
      const marker = node.previousElementSibling as HTMLElement | null;
      const start: HTMLElement = marker?.dataset.decoration ? marker : node;
      const prior = j ? byId.get(left.ranges[j - 1].blockId)?.block : undefined;
      if (
        !start.previousElementSibling?.matches('.source-page') &&
        prior &&
        prior.kind !== 'heading' &&
        Math.abs(moved - target) < best &&
        (!right.blockIds.length || moved < target * 2)
      ) {
        best = Math.abs(moved - target);
        first = start;
        split = j;
      }
      node = start.previousElementSibling as HTMLElement | null;
    }
    if (first && split >= 0) {
      const moved: Element[] = [];
      for (let n: Element | null = first; n; n = n.nextElementSibling) moved.push(n);
      const batch = document.createDocumentFragment();
      batch.append(...moved);
      to.insertBefore(batch, anchor);
      if (!fits(to)) {
        from.append(...moved);
        return;
      }
      right.ranges = [...left.ranges.splice(split), ...(right.ranges || [])];
    } else {
      // Last resort for a lone, long paragraph. Restrict offsets to
      // unadorned source text so generated print references cannot drift.
      if (right.blockIds.length) return;
      const range = left.ranges.at(-1)!,
        entry = byId.get(range.blockId),
        block = entry?.block;
      const text = tail.textContent || '';
      if (
        !entry ||
        entry.index <= after ||
        !block ||
        block.kind !== 'paragraph' ||
        block.note ||
        block.captionFor ||
        block.passage ||
        block.generated ||
        tail.dataset.block !== block.id ||
        tail.querySelector('.drop-cap') ||
        text.length < 120 ||
        text !== sources.get(block.id)?.slice(range.start, range.end)
      )
        return;
      const middle = Math.floor(text.length / 2);
      const offset = text.lastIndexOf(' ', middle) + 1;
      if (offset < 40 || text.length - offset < 40) return;
      const head = fragment(tail, 0, offset),
        rest = fragment(tail, offset, text.length);
      if (justify) head.style.textAlignLast = 'justify';
      tail.replaceWith(head);
      to.insertBefore(rest, anchor);
      if (!fits(to) || !fits(from)) {
        rest.remove();
        head.replaceWith(tail);
        return;
      }
      right.ranges = [{ ...range, start: range.start + offset }];
      range.end = range.start + offset;
    }
    rebuild(left);
    rebuild(right);
  }
  for (let i = 1; i + 1 < cells.length; i++) if (cells[i + 1].span) share(i, 0.2, true);
}
