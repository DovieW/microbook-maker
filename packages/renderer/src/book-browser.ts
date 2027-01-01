import { balanceBeforeFigures } from './balance';
import { installSymbols, installType } from './typefaces';
import { prepareRichContent } from '../../core/src/rich-content.ts';
import { prepareWithSegments, layoutWithLines } from '@chenglou/pretext';
import type { BookDocument, RenderSettings, RenderResult, Block, Inline, CellMap } from '@microbook/core';
import {
  imageOutputQuery,
  bookBlockText,
  wordCount,
  fontStacks,
  headingLabel,
  normalizedText,
  imageLayoutForBlock,
  imageRotationForBlock,
  bookletGeometry,
  imposeBooklet,
  gridSlots,
  cellFrame,
  fitType,
  resolveArtwork,
} from '@microbook/core';

class OverBudget extends Error {}
let activeDocument = '';
const preparations = new Map<string, ReturnType<typeof prepareWithSegments>>();
async function layoutBook(payload: {
  document: BookDocument;
  settings: RenderSettings;
  assetBase: string;
  fontStack: string;
  printedAt?: string;
  cellLimit?: number;
  resources?: Map<string, Promise<string>>;
  positionLabels?: Record<number, string>;
}) {
  const { document: book, assetBase } = payload;
  const fontStack = '"MicroBook Symbols", ' + payload.fontStack;
  const booklet = payload.settings.printFormat === 'booklet';
  const s = booklet
    ? {
        ...payload.settings,
        readingOrder: 'rows' as const,
        positionHeaders: false,
        foldGaps: false,
        borderStyle: 'none' as const,
        rich: { ...payload.settings.rich, sheetHeaders: 'first' as const },
      }
    : payload.settings;
  const geometry = bookletGeometry(s);
  const { columns, rows } = s.studio;
  const perSide = columns * rows;
  const slots = gridSlots(s.studio, s.readingOrder);
  if (activeDocument !== book.id) {
    preparations.clear();
    activeDocument = book.id;
  }
  document.body.replaceChildren();
  document.body.classList.add('measuring');
  const style = document.createElement('style');
  style.textContent = `@page{size:Letter portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}body{font-family:${fontStack};font-size:${s.fontSizePx}px;color:#000} .page{contain:layout style;width:816px;height:1056px;position:relative;break-after:page;overflow:hidden;background:white}.page:last-child{break-after:auto}.cell{contain:layout style;position:absolute;overflow:hidden;padding:0 2px}.flow{height:100%;overflow:visible;text-align:justify;text-align-last:left;line-height:${s.lineHeight}}p,blockquote,pre,li,h1,h2,h3,h4,h5,h6{margin:0;padding:0;font-size:1em;line-height:${s.lineHeight};overflow-wrap:anywhere}body.measuring p{ text-align:left!important;text-align-last:left!important }p{text-align:justify;text-align-last:left;text-indent:${s.paragraphIndentEm}em;margin-bottom:${s.paragraphStyle === 'spaced' ? s.lineHeight : s.paragraphGapEm}em}h1,h2,h3,h4,h5,h6{text-align:left;text-align-last:left;font-weight:700;font-size:${s.headingScale}em;line-height:1.05;margin:0.2em 0 0.1em}blockquote{font-style:italic}pre{white-space:pre-wrap;font-family:monospace;text-align:left;text-align-last:left}table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:1em;line-height:${s.lineHeight}}td{border:0.4px solid #000;padding:1px;overflow-wrap:anywhere}img{display:block;object-fit:contain;margin:0 auto}hr{border:0;border-top:0.5px solid #000;margin:0.4em 15%}.book-header{overflow-wrap:anywhere;text-align:left;font-size:1.4em;font-weight:700;line-height:1.05;margin-bottom:0.4em}.list-item[data-marker]:before{content:attr(data-marker);}.source-page{font-size:.8em;color:#000;text-align:right;line-height:1}.book-author{font-size:0.7em;font-weight:400;margin-top:0.15em}`;
  document.head.querySelectorAll('style').forEach((e) => e.remove());
  style.textContent += `
    .flow, p {text-align:${s.studio.alignment}}
    body {font-weight:${s.studio.weight === 'medium' ? 500 : 400};letter-spacing:${s.studio.trackingEm}em}
    .flow {overflow-wrap:anywhere}
  `;
  document.head.append(style);
  if (symbolsInMetadata(book) || book.blocks.some((block) => symbolPattern.test(bookBlockText(block))))
    await installSymbols();
  await installType(s.fontFamily, s.studio.weight === 'medium');
  await document.fonts.ready;
  const cellWidth = booklet ? geometry.width / 0.75 : 816 / columns;
  const cellHeight = booklet ? geometry.height / 0.75 : 1056 / rows;
  if (booklet)
    style.textContent += `@page{size:${cellWidth}px ${cellHeight}px;margin:0}.page{width:${cellWidth}px;height:${cellHeight}px}.booklet-footer{position:absolute;left:3mm;right:3mm;bottom:1mm;display:flex;justify-content:space-between;font-size:5px;line-height:1;white-space:nowrap}`;
  if (booklet)
    style.textContent +=
      '.reference-location{width:12ch!important}.compact-toc{grid-template-columns:minmax(0,1fr) 8ch!important}.book-title{white-space:normal!important;overflow:visible!important}';
  const maps: CellMap[] = [];
  const flows: HTMLElement[] = [];
  const positionHeaders: HTMLElement[] = [];
  const sheetHeaders = new Map<number, { element: HTMLElement; count: HTMLElement; details: HTMLElement }>();
  let spreadFull = false;
  let page: HTMLElement;
  let current = -1;
  let expectedCharacters = 0;
  let renderedCharacters = 0;
  let overflows = 0;
  const overflowDetails: string[] = [];
  let cacheHits = 0;
  let cacheMisses = 0;
  const preparedContent = prepareRichContent(book, s);
  const selected = preparedContent.blocks.filter((block) => !booklet || block.id !== 'generated-toc-help');
  const navigationById = new Map(preparedContent.navigation.map((n) => [n.blockId, n]));
  const assetsById = new Map(book.assets.map((asset) => [asset.id, asset]));
  if (s.rich.openingImageOrder === 'image-first') {
    let insertion = 0;
    while (
      insertion < selected.length &&
      (selected[insertion].kind === 'image' ||
        (insertion > 0 && selected[insertion].captionFor === selected[insertion - 1]?.id))
    )
      insertion++;
    const firstHeading = selected.findIndex((block, index) => index >= insertion && block.kind === 'heading');
    const openingEnd = firstHeading < 0 ? selected.length : firstHeading;
    const candidate = selected.findIndex(
      (block, index) =>
        index >= insertion &&
        index < openingEnd &&
        block.kind === 'image' &&
        ['two-cells', 'four-cells'].includes(imageLayoutForBlock(s, block.id)),
    );
    if (candidate > insertion) {
      let count = 1;
      while (selected[candidate + count]?.captionFor === selected[candidate].id) count++;
      selected.splice(insertion, 0, ...selected.splice(candidate, count));
    }
  }
  const featureDiagnostics = preparedContent.diagnostics;
  const featureStyle = document.createElement('style');
  featureStyle.textContent = `
    a{color:#000;text-decoration:none}
    [data-generated-inline]{text-indent:0}
    .reference-location{display:inline-block;width:34ch;max-width:100%;height:1.15em;line-height:1.15;font-size:.8em;white-space:nowrap;text-indent:0;vertical-align:middle;overflow:hidden}
    .compact-toc{display:grid;grid-template-columns:minmax(0,1fr) 17ch;gap:4px;text-align:left;line-height:1.1;margin-bottom:.15em}
    .compact-toc-title{min-width:0;${s.rich.contentsWrap ? 'overflow-wrap:anywhere;white-space:normal' : 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap'}}
    .compact-toc-location{font-size:.65em;white-space:nowrap;align-self:end}
    .special-passage{display:block!important;margin:${s.rich.passageGapEm}em 0!important;text-indent:0!important;text-align:left!important;text-align-last:left!important}
    .passage-poetry,.passage-letter{white-space:pre-line}
    .passage-quote,.passage-aside{padding-left:${s.rich.passageIndentEm}em}
    .drop-cap{float:left;font-size:${s.rich.dropCapLines}em;line-height:1;margin-right:.12em}
  `;
  document.head.append(featureStyle);
  const loadedFonts = new Map<string, string>();
  if (s.rich.headingFonts === 'publisher') {
    for (const font of book.publisherFonts || []) {
      try {
        const family = loadedFonts.get(font.family) || 'Publisher' + font.id.replace(/-/g, '');
        const face = new FontFace(family, `url("${assetBase.replace(/assets$/, 'fonts')}/${font.id}")`, {
          weight: font.weight,
          style: font.style,
        });
        await face.load();
        document.fonts.add(face);
        loadedFonts.set(font.family, family);
      } catch {
        featureDiagnostics.push({
          code: 'publisher-font',
          message: 'A publisher heading font could not load; using the print fallback.',
        });
      }
    }
    await document.fonts.ready;
  }
  if (!selected.length) throw new Error('Select at least one section containing content');
  let completedBlocks = 0;
  let lastProgress = 0;
  const reportProgress = () => {
    if (performance.now() - lastProgress < 400) return;
    lastProgress = performance.now();
    void (window as any).__microbookProgress?.('Laying out book', {
      completed: completedBlocks,
      total: selected.length,
      unit: 'blocks',
      sides: Math.ceil(maps.length / (booklet ? 1 : perSide)),
    });
  };
  const makeSheetHeader = () => {
    const element = document.createElement('div');
    element.className = 'sheet-header';
    const line = document.createElement('div');
    line.className = 'sheet-header-line';
    const title = document.createElement('strong');
    title.className = 'sheet-header-title';
    title.textContent = book.metadata.title;
    const count = document.createElement('span');
    count.className = 'sheet-header-count';
    count.textContent = '0 / 0';
    const separator = document.createElement('span');
    separator.className = 'sheet-header-separator';
    separator.textContent = '·';
    const details = document.createElement('div');
    details.className = 'sheet-header-details';
    details.textContent = book.metadata.author || 'MicroBook';
    line.append(count, separator, title);
    element.append(line, details);
    return { element, count, details };
  };
  function createCell(index: number) {
    if (payload.cellLimit !== undefined && index >= payload.cellLimit) throw new OverBudget();
    reportProgress();
    if (booklet || index % perSide === 0) {
      page = document.createElement('div');
      page.className = 'page';
      document.body.append(page);
    }
    const slot = slots[index % perSide];
    const frame = cellFrame(s, slot);
    const x = booklet ? 0 : frame.x,
      y = booklet ? 0 : frame.y;
    const cell = document.createElement('div');
    cell.className = 'cell';
    Object.assign(cell.style, {
      left: `${x}px`,
      top: `${y}px`,
      width: `${cellWidth}px`,
      height: `${cellHeight}px`,
      padding: `${frame.top}px ${frame.right}px ${frame.bottom}px ${frame.left}px`,
    });
    if (booklet) {
      const inset = (3 * 96) / 25.4;
      const binding = (s.booklet.bindingMarginMm * 96) / 25.4;
      Object.assign(cell.style, {
        paddingTop: `${inset}px`,
        paddingBottom: `${inset + 10}px`,
        paddingLeft: `${inset + (index % 2 === 0 ? binding : 0)}px`,
        paddingRight: `${inset + (index % 2 === 1 ? binding : 0)}px`,
      });
      const footer = document.createElement('div');
      footer.className = 'booklet-footer';
      footer.innerHTML = `<span>${index + 1}</span><span class="assembly-label"></span>`;
      page.append(footer);
    }
    const flow = document.createElement('div');
    flow.className = 'flow';
    // A first heading's top margin must stay inside the measured cell. Collapsing it
    // through this container moves the whole 100%-height flow below its clipping edge.
    flow.style.display = 'flow-root';
    cell.dataset.slot = String(slot);
    const needsSheetHeader = s.rich.sheetHeaders === 'every' && index > 0 && index % (perSide * 2) === 0;
    const needsPositionHeader =
      s.readingOrder === 'quadrants' ? [0, 2, 8, 10].includes(slot) : slot % columns === 0;
    if (needsSheetHeader) {
      const sheetHeader = makeSheetHeader();
      sheetHeaders.set(index, sheetHeader);
      flow.append(sheetHeader.element);
    } else if (s.positionHeaders && index > 0 && needsPositionHeader) {
      const position = document.createElement('span');
      position.className = 'cell-position';
      // A following layout pass fits the final label when its measured width changes.
      // Simple position labels have a stable footprint. They no longer require a
      // second layout of the entire book just to insert final percentages.
      if (!s.rich.chapterHeaders && s.rich.pageReferences !== 'headers') position.style.width = '13ch';
      position.textContent = payload.positionLabels?.[index] || '0a / 0 · 0%';
      positionHeaders[index] = position;
      flow.append(position);
    }
    cell.append(flow);
    page.append(cell);
    flows.push(flow);
    maps.push({
      index,
      slot: booklet ? undefined : slot,
      page: booklet ? index : Math.floor(index / perSide),
      x: x * 0.75,
      y: y * 0.75,
      width: cellWidth * 0.75,
      height: cellHeight * 0.75,
      blockIds: [],
      text: '',
    });
    return flow;
  }
  function ensureCellsThrough(index: number) {
    while (maps.length <= index) createCell(maps.length);
  }
  const fullCells = new Set<number>();
  function nextCell() {
    do {
      current++;
      ensureCellsThrough(current);
    } while (maps[current].continuationOf !== undefined || maps[current].span || fullCells.has(current));
    return flows[current];
  }
  function spreadIndices(index: number, count: 2 | 4): number[] | undefined {
    const slot = slots[index % perSide];
    const col = slot % columns,
      row = Math.floor(slot / columns);
    if (col + 1 >= columns || (s.readingOrder === 'quadrants' && col % 2 === 1)) return;
    // Anchor large illustrations to folded quadrants on even grids.
    if (count === 4 && (row + 1 >= rows || (columns % 2 === 0 && col % 2) || (rows % 2 === 0 && row % 2)))
      return;
    const physical = count === 4 ? [slot, slot + 1, slot + columns, slot + columns + 1] : [slot, slot + 1];
    const base = Math.floor(index / perSide) * perSide;
    const indices = physical.map((part) => base + slots.indexOf(part));
    if (indices.some((part) => part < index || maps[part]?.continuationOf !== undefined || maps[part]?.span))
      return;
    return indices;
  }
  let flow = nextCell();
  const header = document.createElement('div');
  header.className = 'book-header';
  const title = document.createElement('div');
  title.className = 'book-title';
  title.textContent = book.metadata.title;
  const byline = document.createElement('div');
  byline.className = 'book-byline';
  byline.textContent = authorLine(book);
  const stats = document.createElement('div');
  stats.className = 'book-stats';
  const words = wordCount(preparedContent.source.map(bookBlockText).join('\n\n'));
  const minutes = Math.ceil(words / 215);
  const formatMinutes = (value: number) => {
    const hours = Math.floor(value / 60);
    const remainder = value % 60;
    return hours ? `${hours}h${remainder ? ` ${remainder}m` : ''}` : `${remainder}m`;
  };
  const sheetsValue = document.createElement('span');
  sheetsValue.textContent = '0';
  stats.append(
    sheetsValue,
    booklet ? ' pages · ' : ' sheets · ',
    words.toLocaleString('en-US'),
    ' words · about ',
    formatMinutes(minutes),
  );
  if (s.rich.printDate) {
    const stamp = document.createElement('span');
    stamp.className = 'print-date';
    stamp.textContent = printDate(payload.printedAt);
    stats.append(stamp);
  }
  header.append(title);
  if (byline.textContent && s.studio.header !== 'title') header.append(byline);
  if (s.studio.header === 'full') header.append(stats);
  const headerStyle = document.createElement('style');
  headerStyle.textContent = `.book-header{font-size:1em;font-weight:400;line-height:1.15;border:0;border-bottom:.8px solid #000;padding:1px 1px 4px;margin:0 0 3px;display:flow-root;text-align:left;text-align-last:left}.book-title{font-size:2.21em;line-height:1.05;font-weight:700;letter-spacing:-.02em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.book-byline{font-size:.9em;margin-top:.2em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.book-stats{font-size:.72em;line-height:1.25;margin-top:.45em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}.sheet-header{border-bottom:.7px solid #000;padding:1px 1px 3px;margin:0 0 3px;text-align:left;text-align-last:left;line-height:1.15}.sheet-header-line{display:flex;gap:.35em;align-items:baseline}.sheet-header-title,.sheet-header-count,.sheet-header-separator{font-size:1.495em}.sheet-header-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.sheet-header-count,.sheet-header-separator{flex:none}.sheet-header-count{font-variant-numeric:tabular-nums}.sheet-header-details{margin-top:.2em;font-size:.72em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums}.source-page{text-align:left}.image-group{display:flow-root}`;
  if (s.studio.header !== 'full')
    headerStyle.textContent +=
      '.book-title{font-size:1.5em}.book-header{padding-bottom:2px;margin-bottom:2px}';
  document.head.append(headerStyle);
  const headingStyle = document.createElement('style');
  headingStyle.textContent = `
    .literary-heading {
      font-family:${s.studio.headingFace === 'body' ? fontStack : '"MicroBook Symbols", ' + fontStacks['times-new-roman']};
      font-size:${s.headingScale}em;
      font-style:italic;
      font-weight:700;
      line-height:1.05;
      margin:.15em 0;
      padding-bottom:${s.headingRules ? '.12em' : '0'};
      border-bottom:${s.headingRules ? '.5px solid #000' : '0'};
    }
    .heading-chapter {font-size:${s.chapterHeadingScale}em;margin:${s.chapterHeadingGapEm}em 0;font-style:${s.chapterHeadingStyle === 'upright' ? 'normal' : 'italic'}}
    .heading-part {font-size:${s.partHeadingScale}em;margin:${s.partHeadingGapEm}em 0;font-style:${s.partHeadingStyle === 'upright' ? 'normal' : 'italic'}}
    .literary-heading .heading-label {
      display:block;
      font-family:${fontStack};
      font-size:.6em;
      font-style:normal;
      font-weight:400;
      font-variant-caps:small-caps;
      letter-spacing:.12em;
      line-height:1.25;
      margin-bottom:.1em;
    }
    .literary-heading .heading-title {display:block}
    /* Hanging markers normally sit in the list's left padding. A floated
       progress label consumes that padding on the first line of a cell. */
    .cell-position + .list-item[data-marker] {text-indent:0!important}
    .cell-position {float:left;width:auto;max-width:45%;overflow:hidden;text-overflow:ellipsis;height:${s.fontSizePx * s.lineHeight}px;margin-right:.4em;font-size:1em;font-style:italic;line-height:${s.lineHeight};text-align:left;text-align-last:left;white-space:nowrap;color:#000;font-variant-numeric:tabular-nums}
  `;
  document.head.append(headingStyle);
  function clearGeneratedHeader(target: HTMLElement) {
    const position = target.querySelector<HTMLElement>(':scope > .cell-position');
    if (position) {
      position.remove();
      delete positionHeaders[current];
    }
    const sheetHeader = target.querySelector<HTMLElement>(':scope > .sheet-header');
    if (sheetHeader) {
      sheetHeader.remove();
      sheetHeaders.delete(current);
    }
  }
  function ensureHeader() {
    if (s.rich.sheetHeaders === 'off' || header.isConnected) return;
    if (spreadFull) {
      flow = nextCell();
      spreadFull = false;
    }
    clearGeneratedHeader(flow);
    flow.append(header);
    if (
      header.getBoundingClientRect().bottom + s.fontSizePx * s.lineHeight >
      flow.getBoundingClientRect().bottom
    ) {
      header.remove();
      flow = nextCell();
      clearGeneratedHeader(flow);
      flow.append(header);
    }
  }
  function imagePosition(flow: HTMLElement) {
    const position = flow.querySelector<HTMLElement>(':scope > .cell-position');
    if (!position) return;
    const other = Array.from(flow.children).filter(
      (child) => child !== position && !child.classList.contains('image-group'),
    );
    if (other.length) return;
    position.style.cssFloat = 'none';
    position.style.display = 'block';
    flow.parentElement!.insertBefore(position, flow);
    flow.style.height = `calc(100% - ${s.fontSizePx * s.lineHeight}px)`;
  }
  function fit(node: HTMLElement) {
    const bounds = node.getBoundingClientRect();
    const target = flow.getBoundingClientRect();
    return (
      bounds.bottom <= target.bottom + 0.1 &&
      bounds.right <= target.right + 0.1 &&
      node.scrollWidth <= Math.ceil(bounds.width) + 1
    );
  }
  function appendInlines(parent: HTMLElement, inlines: Inline[]) {
    for (const inline of inlines) {
      const external = inline.href && /^(https?:|mailto:|tel:|\/\/)/i.test(inline.href);
      const href = inline.targetKey?.startsWith('@')
        ? '#destination-' + inline.targetKey.slice(1)
        : external
          ? inline.href
          : undefined;
      const span = document.createElement(s.rich.clickableLinks && href ? 'a' : 'span');
      if (span instanceof HTMLAnchorElement && href) span.href = href;
      if (inline.generated) span.dataset.generatedInline = 'true';
      if (inline.locationTarget) {
        span.className = 'reference-location';
        span.dataset.location = inline.locationTarget;
      }
      span.textContent = inline.text;
      for (const mark of inline.marks || []) {
        if (mark === 'strong') span.style.fontWeight = '700';
        if (mark === 'em') span.style.fontStyle = 'italic';
        if (mark === 'code') span.style.fontFamily = 'monospace';
        if (mark === 'sup' || mark === 'sub') {
          span.style.verticalAlign = mark;
          span.style.fontSize = '.8em';
        }
        if (mark === 'u') span.style.textDecoration = 'underline';
        if (mark === 's') span.style.textDecoration = 'line-through';
        if (mark === 'break') span.style.whiteSpace = 'pre-line';
      }
      parent.append(span);
    }
  }
  let awaitingDropCap = false;
  const blockTextForToc = (block: Block) => block.inlines.map((i) => i.text).join('');
  function makeBlock(block: Block) {
    const navEntry = navigationById.get(block.id);
    const tag =
      block.kind === 'heading'
        ? s.rich.bookmarks
          ? navEntry
            ? `h${Math.min(6, navEntry.depth + 1)}`
            : 'div'
          : `h${block.level || 2}`
        : block.kind === 'pre'
          ? 'pre'
          : block.kind === 'quote'
            ? 'blockquote'
            : block.kind === 'table'
              ? 'table'
              : 'p';
    const node = document.createElement(tag);
    node.dataset.block = block.id;
    if (block.note) {
      node.classList.add('note');
      node.style.fontSize = s.rich.noteScale + 'em';
    }
    if (block.generated) node.dataset.generated = 'true';
    if (block.kind === 'heading' && tag === 'div') {
      node.style.fontWeight = '700';
      node.style.fontSize = s.headingScale + 'em';
      node.style.textAlign = 'left';
      node.style.margin = '.2em 0 .1em';
    }
    if (s.rich.passages && block.passage && s.rich.passageTypes.includes(block.passage))
      node.classList.add('special-passage', 'passage-' + block.passage);
    if (block.destination) {
      node.className = 'compact-toc';
      const link = document.createElement(s.rich.clickableLinks ? 'a' : 'span');
      link.className = 'compact-toc-title';
      if (link instanceof HTMLAnchorElement) link.href = '#destination-' + block.destination;
      link.textContent = blockTextForToc(block);
      link.style.paddingLeft = Math.min(3, block.tocDepth || 0) * 0.5 + 'em';
      const location = document.createElement('span');
      location.className = 'compact-toc-location';
      location.dataset.location = block.destination;
      location.textContent = booklet ? 'Page 00000' : 'Sheet 0000 · Back · Cell 16';
      node.append(link, location);
      return node;
    }
    if (block.inlines.some((inline) => inline.marks?.includes('break'))) {
      node.style.textAlign = 'left';
      node.style.textAlignLast = 'left';
    }
    if (block.align && block.kind !== 'heading') {
      node.style.textAlign = block.align;
      node.style.textAlignLast = block.align;
    }
    if (block.kind === 'list-item') {
      const markerWidth = Math.max(0.75, (block.listMarker?.length || 0) * 0.65);
      node.style.paddingLeft = `${markerWidth + Math.min(4, block.listDepth || 0) * 0.75}em`;
      node.style.textIndent = block.listMarker ? `-${markerWidth}em` : '0';
      if (block.listMarker) node.dataset.marker = block.listMarker + ' ';
      node.classList.add('list-item');
    }
    if (block.kind === 'table') {
      for (const row of block.rows || []) {
        const tr = document.createElement('tr');
        for (const [i, cell] of row.entries()) {
          const td = document.createElement('td');
          appendInlines(td, cell);
          tr.append(td);
          if (i < row.length - 1) tr.append(document.createTextNode(' '));
        }
        node.append(tr, document.createTextNode('\n'));
      }
    } else appendInlines(node, block.inlines);
    if (block.kind === 'heading' && s.rich.headingFonts === 'publisher' && block.publisherFont) {
      const family = loadedFonts.get(block.publisherFont.toLowerCase());
      if (family)
        node.style.fontFamily = `"${family}", "MicroBook Symbols", ${fontStacks['times-new-roman']}`;
    }
    const headingText = node.textContent || '';
    const numericLabel =
      block.headingKind === 'chapter' ? headingText.match(/^\s*\d{1,4}\s*[:.–—-]\s*/u) : undefined;
    const label =
      headingLabel(headingText) ||
      (numericLabel ? { kind: 'chapter' as const, length: numericLabel[0].length } : undefined);
    const kind = block.headingKind || label?.kind;
    if (block.kind === 'heading' && (kind || block.imageHeading || (block.level || 2) <= 2)) {
      node.classList.add('literary-heading');
      if (kind) node.classList.add(`heading-${kind}`);
      const text = node.textContent || '';
      if (label && label.length < text.length) {
        // Split only the presentation. Keep every source character and inline mark so
        // PDF extraction, fragment ranges and chapter navigation retain the original text.
        const prefix = document.createElement('span');
        prefix.className = 'heading-label';
        prefix.append(...fragment(node, 0, label.length).childNodes);
        const title = document.createElement('span');
        title.className = 'heading-title';
        title.append(...fragment(node, label.length, text.length).childNodes);
        node.replaceChildren(prefix, title);
      }
    }
    if (block.headingKind === 'chapter') awaitingDropCap = true;
    if (
      s.rich.dropCaps &&
      awaitingDropCap &&
      block.kind === 'paragraph' &&
      !block.generated &&
      !block.passage &&
      !block.note
    ) {
      awaitingDropCap = false;
      if (
        node.textContent &&
        node.textContent.length > 80 &&
        /^[\s“”‘’"'(]*[A-Za-zÀ-ž]/u.test(node.textContent)
      ) {
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const first = walker.nextNode() as Text | null;
        if (first) {
          const match = first.textContent?.match(/^[\s“”‘’"'(]*[A-Za-zÀ-ž]/u);
          if (match) {
            const cap = document.createElement('span');
            cap.className = 'drop-cap';
            cap.textContent = match[0];
            first.deleteData(0, match[0].length);
            first.parentNode!.insertBefore(cap, first);
            node.classList.add('special-passage');
          }
        }
      }
    }
    return node;
  }
  function fragment(original: HTMLElement, start: number, end: number) {
    const walker = document.createTreeWalker(original, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    while (walker.nextNode()) texts.push(walker.currentNode as Text);
    const locate = (offset: number): [Text, number] => {
      let consumed = 0;
      for (const t of texts) {
        if (offset <= consumed + t.length) return [t, offset - consumed];
        consumed += t.length;
      }
      return [texts.at(-1)!, texts.at(-1)!.length];
    };
    const range = document.createRange();
    range.setStart(...locate(start));
    range.setEnd(...locate(end));
    const node = original.cloneNode(false) as HTMLElement;
    node.append(range.cloneContents());
    if (start > 0) {
      node.style.textIndent = '0';
      delete node.dataset.marker;
      node.querySelectorAll('.drop-cap').forEach((cap) => {
        (cap as HTMLElement).style.float = 'none';
        (cap as HTMLElement).style.fontSize = '1em';
      });
    }
    return node;
  }
  const consumed = new Map<string, number>();
  const displayConsumed = new Map<string, number>();
  const renderedSources = new Map<string, string>();
  function sourceFragment(block: Block, start: number, end: number, fallback: string) {
    if (block.generated) return '';
    const inlines: Inline[] =
      block.kind === 'table'
        ? (block.rows || []).flatMap((row) => [
            ...row.flatMap((cell, i) => [...cell, ...(i < row.length - 1 ? [{ text: ' ' }] : [])]),
            { text: '\n' },
          ])
        : block.inlines;
    if (!inlines.some((i) => i.generated)) return fallback;
    let offset = 0,
      text = '';
    for (const inline of inlines) {
      const next = offset + inline.text.length;
      if (!inline.generated)
        text += inline.text.slice(Math.max(0, start - offset), Math.max(0, Math.min(next, end) - offset));
      offset = next;
    }
    return text;
  }
  function register(block: Block, text: string) {
    const displayStart = displayConsumed.get(block.id) || 0;
    displayConsumed.set(block.id, displayStart + text.length);
    renderedCharacters += text.length;
    text = sourceFragment(block, displayStart, displayStart + text.length, text);
    renderedSources.set(block.id, (renderedSources.get(block.id) || '') + text);
    const map = maps[current];
    map.sectionId ||= block.sectionId;
    if (map.text && map.blockIds.at(-1) !== block.id) map.text += '\n';
    if (!map.blockIds.includes(block.id)) map.blockIds.push(block.id);
    map.text += text;
    const start = consumed.get(block.id) || 0;
    (map.ranges ||= []).push({ blockId: block.id, start, end: start + text.length });
    consumed.set(block.id, start + text.length);
  }
  const placedCaptions = new Set<string>();
  const linkedPictures = new Map<HTMLImageElement, string>();
  let pendingLabels: Block[] = [];
  function labelNodes() {
    return pendingLabels.map((block) => {
      const node = document.createElement('div');
      node.className = 'source-page';
      node.textContent = block.pageLabel!;
      return node;
    });
  }
  function registerLabels() {
    for (const label of pendingLabels) register(label, '');
    pendingLabels = [];
  }
  let lastYield = performance.now();
  let lastFigure = -1;
  const lastText = selected.findLastIndex(
    (b) => !b.captionFor && !b.pageLabel && !['image', 'separator'].includes(b.kind),
  );
  // A run of charts may have a caption after each image. Look ahead only to
  // prose before the next heading, without moving or reversing any figures.
  const proseAhead = new Set<number>();
  let withinPassage = false;
  for (let i = selected.length - 1; i >= 0; i--) {
    const b = selected[i];
    if (b.kind === 'heading' || b.pageLabel || b.kind === 'separator') withinPassage = false;
    else if (b.kind === 'image') {
      if (withinPassage) proseAhead.add(i);
    } else if (!b.captionFor) withinPassage = true;
  }
  // An all-illustration book still needs its title on the opening side.
  if (lastText < 0) ensureHeader();
  for (let blockIndex = 0; blockIndex < selected.length; blockIndex++) {
    const block = selected[blockIndex];
    completedBlocks = blockIndex;
    reportProgress();
    if (placedCaptions.has(block.id)) continue;
    if (block.pageLabel) {
      // Page labels travel with the following content; they never consume a cell by themselves.
      if (
        s.rich.pageReferences === 'boundaries' ||
        (s.sourcePageNumbers && s.rich.pageReferences !== 'headers')
      )
        pendingLabels.push(block);
      continue;
    }
    if (spreadFull) {
      flow = nextCell();
      spreadFull = false;
    }
    // A short final paragraph can end before the figures we reserved. Start
    // the next chapter after those figures, including any attached credits.
    if (block.kind === 'heading' && current < lastFigure) {
      current = lastFigure;
      flow = maps[current].span || fullCells.has(current) ? nextCell() : flows[current];
    }
    if (block.kind === 'separator') {
      const line = document.createElement(block.pageLabel ? 'div' : 'hr');
      if (block.pageLabel) {
        line.className = 'source-page';
        line.textContent = block.pageLabel;
      }
      flow.append(line);
      if (!fit(line)) {
        line.remove();
        flow = nextCell();
        flow.append(line);
      }
      register(block, '');
      continue;
    }
    if (block.kind === 'image') {
      if (!s.includeImages) continue;
      const asset = assetsById.get(block.assetId!);
      if (!asset) throw new Error(`Missing image ${block.assetId}`);
      const img = document.createElement('img');
      const output = s.imageOutputOverrides?.[block.id] ??
        s.imageOutput ?? { mode: 'original' as const, strength: 'gentle' as const };
      const imageRotation = imageRotationForBlock(s, block.id);
      const imageUrl = `${assetBase}/${encodeURIComponent(asset.id)}${imageOutputQuery(output, imageRotation)}`;
      if (output.mode === 'original' && !imageRotation) img.src = imageUrl;
      else {
        // Embed the exact cached output. Reusing an image URL with different output
        // queries can fail decode in the warm Chromium print page.
        let resource = payload.resources?.get(imageUrl);
        if (!resource) {
          resource = fetch(imageUrl).then(async (response) => {
            if (!response.ok)
              throw new Error(`Could not prepare image ${asset.id}. Try Original color or retry.`);
            const blob = await response.blob();
            return new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result as string);
              reader.onerror = () => reject(new Error(`Could not read image ${asset.id}`));
              reader.readAsDataURL(blob);
            });
          });
          payload.resources?.set(imageUrl, resource);
        }
        img.src = await resource;
      }
      img.alt = asset.alt;
      if (s.rich.clickableLinks && block.linkedHref) {
        if (block.linkedTargetKey) linkedPictures.set(img, '#destination-' + block.linkedTargetKey);
        else if (/^(https?:|mailto:|tel:|\/\/)/i.test(block.linkedHref))
          linkedPictures.set(
            img,
            block.linkedHref.startsWith('//') ? 'https:' + block.linkedHref : block.linkedHref,
          );
      }
      if (asset.mediaType === 'image/svg+xml') img.dataset.vector = 'true';
      try {
        await img.decode();
      } catch {
        throw new Error(
          `Could not decode image ${asset.id} (${block.source}). Try Original color for this image.`,
        );
      }
      if (img.naturalWidth * img.naturalHeight > 40_000_000)
        throw new Error('An image exceeds the 40 megapixel limit');
      const captions: Block[] = [];
      for (let i = blockIndex + 1; selected[i]?.captionFor === block.id; i++) captions.push(selected[i]);
      const captionNode = captions.length ? document.createElement('div') : undefined;
      const captionNodes = captions.map(makeBlock);
      captionNode?.append(...captionNodes);
      const registerCaptions = () => {
        for (let i = 0; i < captions.length; i++) {
          const text = captionNodes[i].textContent || '';
          expectedCharacters += text.length;
          register(captions[i], text);
          placedCaptions.add(captions[i].id);
        }
      };
      const group = document.createElement('div');
      group.className = 'image-group';
      group.dataset.block = block.id;
      const labels = labelNodes();
      group.append(...labels, img);
      if (captionNode) group.append(captionNode);
      const treatment = s.imageTreatments[block.id];
      const layout = imageLayoutForBlock(s, block.id);
      if (layout === 'flourish') {
        const flourish = treatment?.kind === 'flourish' ? treatment : { widthEm: 4, gapEm: 0.25 };
        group.classList.add('flourish');
        group.style.padding = `${flourish.gapEm * s.fontSizePx}px 0`;
        const sizeFlourish = () => {
          const scale = Math.min(
            (flourish.widthEm * s.fontSizePx) / img.naturalWidth,
            (flow.clientWidth - 2) / img.naturalWidth,
            (s.fontSizePx * 3) / img.naturalHeight,
          );
          img.style.width = `${img.naturalWidth * scale}px`;
          img.style.height = `${img.naturalHeight * scale}px`;
        };
        sizeFlourish();
        flow.append(group);
        // Keep a small amount of following prose with an ornament at cell boundaries.
        const fitsWithFollowing = () =>
          fit(group) &&
          (!selected[blockIndex + 1] ||
            group.getBoundingClientRect().bottom + s.fontSizePx * s.lineHeight <=
              flow.getBoundingClientRect().bottom);
        if (!fitsWithFollowing()) {
          group.remove();
          flow = nextCell();
          flow.append(group);
          sizeFlourish();
        }
        if (!fit(group) && captionNode) captionNode.remove();
        if (!fit(group)) throw new Error(`Flourish cannot fit: ${block.source}`);
        registerLabels();
        register(block, '');
        if (captionNode?.parentElement === group) registerCaptions();
        continue;
      }
      if (layout === 'two-cells' || layout === 'four-cells') {
        const count = layout === 'four-cells' ? 4 : 2;
        // Reserve a whole rectangle, then resume at the text cursor. A row end
        // or a running title no longer forces every intervening cell to stay empty.
        const cursor = current;
        const occupied = Array.from(flow.children).some(
          (child) => !child.matches('.cell-position,.sheet-header,.book-header'),
        );
        let candidate = Math.max(cursor + Number(occupied), lastFigure + 1);
        let indices: number[] | undefined;
        while (!(indices = spreadIndices(candidate, count))) candidate++;
        ensureCellsThrough(Math.max(...indices));
        const resume =
          s.rich.openingImageOrder !== 'source' &&
          blockIndex < lastText &&
          candidate > cursor &&
          (!occupied || candidate > cursor + 1 || s.rich.openingImageOrder === 'text-first');
        if (!resume)
          for (let i = cursor + Number(occupied); i < candidate; i++) {
            if (!maps[i].span && maps[i].continuationOf === undefined) maps[i].blank = true;
          }
        current = lastFigure = candidate;
        flow = flows[current];
        const first = current;
        const owner = flow;
        imagePosition(owner);
        const cell = owner.parentElement!;
        ensureCellsThrough(Math.max(...indices!));
        const lastCell = flows[indices!.at(-1)!].parentElement!;
        cell.style.width = `${cellWidth * 2}px`;
        if (count === 4) {
          cell.style.height = `${cellHeight * 2}px`;
          cell.style.paddingBottom = getComputedStyle(lastCell).paddingBottom;
        }
        cell.style.paddingRight = getComputedStyle(lastCell).paddingRight;

        maps[first].span = count;
        for (const index of indices!.slice(1)) {
          const continuation = flows[index].parentElement!;
          continuation.style.display = 'none';
          continuation.dataset.continuation = String(first);
          flows[index].replaceChildren();
          delete positionHeaders[index];
          maps[index].continuationOf = first;
          maps[index].blockIds = [block.id];
          maps[index].sectionId = block.sectionId;
        }
        group.classList.add('image-spread');
        // Keep each full image and its caption in one physical print region.
        Object.assign(group.style, {
          position: 'relative',
          width: '100%',
          height: '100%',
          contain: 'layout paint',
        });
        const content = document.createElement('div');
        content.className = 'image-spread-content';
        // Orientation is already applied to the image asset. Layout must not
        // rotate it again; previews and printed images share the same choice.
        Object.assign(content.style, {
          position: 'absolute',
          inset: '0',
        });
        const labelsBox = document.createElement('div');
        labelsBox.append(...labels);
        const legacyTwoCell =
          count === 2 && !s.imageLayout && !(treatment?.kind === 'image' && treatment.layout);
        const imageWidth = owner.clientWidth;
        Object.assign(labelsBox.style, {
          position: 'absolute',
          top: '0',
          left: '50%',
          width: `${imageWidth}px`,
          transform: 'translateX(-50%)',
        });
        Object.assign(img.style, {
          position: 'absolute',
          left: '50%',
          top: '50%',
          margin: '0',
          transform: 'translate(-50%, -50%)',
        });
        if (captionNode)
          Object.assign(captionNode.style, {
            position: 'absolute',
            top: 'auto',
            bottom: '0',
            left: '50%',
            width: `${imageWidth}px`,
            transform: 'translateX(-50%)',
            margin: '0',
            textAlign: 'center',
            textAlignLast: 'center',
          });
        content.append(labelsBox, img);
        if (captionNode) content.append(captionNode);
        group.replaceChildren(content);
        owner.append(group);
        // Let the first illustration share a running title. Reserving a whole
        // header cell can waste the following cell as well in an image gallery.
        const available = owner.getBoundingClientRect().bottom - group.getBoundingClientRect().top;
        group.style.height = `${available}px`;
        const size = () => {
          const captionHeight = captionNode?.parentElement === content ? captionNode.offsetHeight : 0;
          const reserve = 2 * Math.max(captionHeight, labelsBox.offsetHeight) + 2;
          const room = content.clientHeight - reserve;
          if (room < s.fontSizePx) return false;
          const scale =
            Math.min(
              legacyTwoCell ? 1 : Infinity,
              (imageWidth - 2) / img.naturalWidth,
              room / img.naturalHeight,
            ) * s.imageScale;
          img.style.width = `${img.naturalWidth * scale}px`;
          img.style.height = `${img.naturalHeight * scale}px`;
          return true;
        };
        if (!size() && captionNode) captionNode.remove();
        if (!size()) throw new Error(`Illustration and page labels cannot fit: ${block.source}`);
        current = first;
        registerLabels();
        register(block, '');
        if (captionNode?.parentElement === content) registerCaptions();
        const returnToText = resume && (!captionNode || captionNode.parentElement === content);
        if (returnToText) current = cursor;
        flow = flows[current];
        spreadFull = !returnToText;
        continue;
      }
      // Put full illustrations in their own cells in source order, then
      // continue the paragraph in the available space before (and below) them.
      const cursor = current;
      const tail = flow.lastElementChild;
      const resume =
        layout === 'cell' &&
        s.rich.openingImageOrder === 'text-first' &&
        proseAhead.has(blockIndex) &&
        !pendingLabels.length &&
        maps[cursor].blockIds.length > 0 &&
        tail &&
        flow.getBoundingClientRect().bottom - tail.getBoundingClientRect().bottom >=
          3 * s.fontSizePx * s.lineHeight;
      if (layout === 'cell' && current <= lastFigure) {
        current = lastFigure;
        flow = nextCell();
      }
      while (
        layout === 'cell' &&
        Array.from(flow.children).some(
          (child) =>
            !child.classList.contains('cell-position') &&
            !child.classList.contains('sheet-header') &&
            !child.classList.contains('book-header'),
        )
      ) {
        flow = nextCell();
      }
      flow.append(group);
      const sizeImage = () => {
        imagePosition(flow);
        const captionHeight =
          captionNode?.parentElement === group ? captionNode.getBoundingClientRect().height : 0;
        const labelHeight = labels.reduce(
          (height, label) => height + label.getBoundingClientRect().height,
          0,
        );
        // Images can follow a running sheet header or ordinary content. Measure from
        // the group's actual top rather than treating the entire cell as available.
        const availableHeight =
          flow.getBoundingClientRect().bottom -
          group.getBoundingClientRect().top -
          captionHeight -
          labelHeight -
          2;
        if (availableHeight < s.fontSizePx) return false;
        const scale = Math.min(
          layout === 'cell' ? Infinity : s.imageScale,
          ((flow.clientWidth - 2) * s.imageScale) / img.naturalWidth,
          (availableHeight * s.imageScale) / img.naturalHeight,
        );
        img.style.width = `${img.naturalWidth * scale}px`;
        img.style.height = `${img.naturalHeight * scale}px`;
        return true;
      };
      if (!sizeImage() || !fit(group)) {
        group.remove();
        flow = nextCell();
        flow.append(group);
        // Fold padding differs by row and column. Refit to the destination cell.
        sizeImage();
      }
      if (!fit(group) && captionNode) {
        captionNode.remove();
        sizeImage();
      } // Long captions continue through the normal paragraph compositor.
      if (!fit(group)) throw new Error(`Illustration cannot fit: ${block.source}`);
      if (
        layout === 'cell' &&
        (s.fillImageSpace === false ||
          flow.getBoundingClientRect().bottom - group.getBoundingClientRect().bottom <
            s.fontSizePx * s.lineHeight)
      )
        spreadFull = true;
      registerLabels();
      register(block, '');
      if (captionNode?.parentElement === group) registerCaptions();
      if (layout === 'cell') {
        lastFigure = current;
        if (resume && cursor < current && (!captionNode || captionNode.parentElement === group)) {
          if (spreadFull) fullCells.add(current);
          spreadFull = false;
          current = cursor;
          flow = flows[current];
        }
      }
      continue;
    }
    const original = makeBlock(block);
    const justifyContinuation =
      ['paragraph', 'quote', 'list-item'].includes(block.kind) &&
      !block.generated &&
      !(s.rich.passages && block.passage && s.rich.passageTypes.includes(block.passage)) &&
      !original.querySelector('.drop-cap') &&
      !block.align &&
      !block.inlines.some((inline) => inline.marks?.includes('break'));
    const text = original.textContent || '';
    if (!text) continue;
    ensureHeader();
    if (pendingLabels.length) {
      const labels = labelNodes();
      flow.append(...labels, original);
      const room =
        fit(original) ||
        (block.kind !== 'heading' &&
          labels.at(-1)!.getBoundingClientRect().bottom + s.fontSizePx * s.lineHeight <=
            flow.getBoundingClientRect().bottom);
      original.remove();
      if (!room) {
        for (const label of labels) label.remove();
        flow = nextCell();
        flow.append(...labels);
      }
      registerLabels();
    }
    expectedCharacters += text.length;
    if (
      block.kind === 'paragraph' &&
      ['continuous', 'markers'].includes(s.paragraphStyle) &&
      justifyContinuation
    ) {
      original.style.display = 'inline';
      original.style.margin = '0';
      original.style.textIndent = '0';
      // An explicit separator keeps adjacent paragraphs distinct without dropping author text.
      const marker = document.createElement('span');
      marker.textContent = s.paragraphStyle === 'markers' ? ' ¶ ' : ' ';
      marker.dataset.decoration = 'true';
      flow.append(marker);
    }
    flow.append(original);
    if (
      block.kind === 'heading' &&
      original.getBoundingClientRect().bottom +
        (parseFloat(getComputedStyle(original).marginBottom) || 0) +
        s.fontSizePx * s.lineHeight * s.studio.headingLines >
        flow.getBoundingClientRect().bottom &&
      flow.querySelector(':scope > :not(.cell-position):first-child') !== original
    ) {
      original.remove();
      flow = nextCell();
      flow.append(original);
    }
    if (fit(original)) {
      register(block, text);
    } else {
      original.remove();
      let start = 0;
      let boundaries = Array.from(text.matchAll(/\S+\s*/g), (m) => m.index! + m[0].length);
      if (block.kind === 'table') {
        let consumed = 0;
        boundaries = Array.from(original.querySelectorAll('tr')).map((row) => {
          consumed += (row.textContent || '').length + 1;
          return consumed;
        });
      }
      if (boundaries.at(-1) !== text.length) boundaries.push(text.length);
      // Cache Pretext preparation by exact typography/text; Chromium remains the boundary authority.
      const key = `${s.fontSizePx}|${fontStack}|${text}`;
      let prepared = preparations.get(key);
      if (prepared) cacheHits++;
      else cacheMisses++;
      if (!prepared) {
        prepared = prepareWithSegments(text, `${s.fontSizePx}px ${fontStack}`);
        if (preparations.size > 2048) preparations.clear();
        preparations.set(key, prepared);
      }
      const estimated = layoutWithLines(prepared, cellWidth - 6, s.fontSizePx * s.lineHeight);
      const offsets = [0];
      for (const segment of prepared.segments) offsets.push(offsets.at(-1)! + segment.length);
      const predictedEnds = estimated.lines.map(
        (line) => (offsets[line.end.segmentIndex] ?? text.length) + line.end.graphemeIndex,
      );
      while (start < text.length) {
        let options = boundaries.filter((n) => n > start);
        let best = 0;
        let lo = 0;
        let hi = options.length - 1;
        const test = (end: number) => {
          const node = fragment(original, start, end);
          if (end < text.length && justifyContinuation && s.studio.alignment === 'justify')
            node.style.textAlignLast = 'justify';
          flow.append(node);
          const ok = fit(node);
          node.remove();
          return ok;
        };
        const remainingHeight =
          flow.getBoundingClientRect().bottom -
          (flow.lastElementChild?.getBoundingClientRect().bottom || flow.getBoundingClientRect().top);
        const linesAvailable = Math.max(1, Math.floor(remainingHeight / (s.fontSizePx * s.lineHeight)));
        const predicted = predictedEnds.filter((end) => end > start)[linesAvailable - 1] ?? text.length;
        let probe = options.findIndex((end) => end >= predicted);
        if (probe < 0) probe = options.length - 1;
        if (test(options[probe])) {
          best = options[probe];
          lo = probe + 1;
        } else hi = probe - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (test(options[mid])) {
            best = options[mid];
            lo = mid + 1;
          } else hi = mid - 1;
        }
        if (!best && flow.querySelector(':scope > :not(.cell-position)')) {
          flow = nextCell();
          continue;
        }
        if (!best && block.kind === 'table')
          throw new Error(
            `A table row is taller than a cell: ${block.source}. Use a smaller size or Basic mode.`,
          );
        if (!best) {
          options = Array.from(
            new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text.slice(start)),
            (x) => start + x.index + x.segment.length,
          );
          lo = 0;
          hi = options.length - 1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (test(options[mid])) {
              best = options[mid];
              lo = mid + 1;
            } else hi = mid - 1;
          }
        }
        if (!best) throw new Error(`Content cannot fit in a cell: ${block.source}`);
        const part = fragment(original, start, best);
        if (best < text.length && justifyContinuation && s.studio.alignment === 'justify')
          part.style.textAlignLast = 'justify';
        flow.append(part);
        register(block, text.slice(start, best));
        start = best;
        if (start < text.length) flow = nextCell();
      }
    }
    if (performance.now() - lastYield > (window.parent === window ? 160 : 35)) {
      await new Promise((r) => setTimeout(r, 0));
      lastYield = performance.now();
    }
  }
  ensureHeader();
  if (pendingLabels.length) {
    if (spreadFull) flow = nextCell();
    flow.append(...labelNodes());
    registerLabels();
  }
  if (!booklet && s.rich.openingImageOrder !== 'source')
    balanceBeforeFigures(maps, flows, selected, renderedSources, fragment, s.studio.alignment === 'justify');
  // A slot skipped by a wide figure should not print a position marker by itself.
  for (const map of maps) {
    if (
      map.continuationOf === undefined &&
      !map.blockIds.length &&
      !flows[map.index].querySelector('.book-header')
    ) {
      map.blank = true;
      positionHeaders[map.index]?.remove();
      delete positionHeaders[map.index];
    }
  }
  const blockCells = new Map<string, CellMap>();
  for (const cell of maps) {
    if (cell.continuationOf !== undefined) continue;
    for (const id of cell.blockIds) if (!blockCells.has(id)) blockCells.set(id, cell);
  }
  const destinations: Record<string, { page: number; x: number; y: number; cell: number }> = {};
  for (const node of document.querySelectorAll<HTMLElement>('[data-block]')) {
    const id = node.dataset.block!;
    if (destinations[id]) continue;
    const sheet = node.closest<HTMLElement>('.page')!;
    const rect = node.getBoundingClientRect(),
      bounds = sheet.getBoundingClientRect();
    const cell = blockCells.get(id);
    if (!cell) continue;
    node.id = 'destination-' + id;
    destinations[id] = {
      page: cell.page,
      cell: booklet ? cell.index + 1 : (cell.slot ?? cell.index % perSide) + 1,
      x: (rect.left - bounds.left) * 0.75,
      y: (rect.top - bounds.top) * 0.75,
    };
  }
  const sectionRegions: NonNullable<RenderResult['sectionRegions']> = [];
  const sectionByBlock = new Map(selected.map((block) => [block.id, block.sectionId]));
  const locatedSections = new Set<string>();
  const pageNodes = Array.from(document.querySelectorAll<HTMLElement>('.page'));
  for (const node of document.querySelectorAll<HTMLElement>('[data-block]')) {
    const sectionId = sectionByBlock.get(node.dataset.block || '');
    if (!sectionId || locatedSections.has(sectionId)) continue;
    const page = node.closest<HTMLElement>('.page');
    const cellNode = node.closest<HTMLElement>('.cell');
    if (!page || !cellNode) continue;
    const rect = node.getBoundingClientRect();
    const bounds = page.getBoundingClientRect();
    const cellBounds = cellNode.getBoundingClientRect();
    const cellBlocks = Array.from(cellNode.querySelectorAll<HTMLElement>('[data-block]'));
    const first = cellBlocks.indexOf(node);
    let bottom = rect.bottom;
    for (const block of cellBlocks.slice(first + 1)) {
      if (sectionByBlock.get(block.dataset.block || '') !== sectionId) break;
      bottom = Math.max(bottom, block.getBoundingClientRect().bottom);
    }
    sectionRegions.push({
      sectionId,
      page: pageNodes.indexOf(page),
      x: (rect.left - bounds.left) * 0.75,
      y: (rect.top - bounds.top) * 0.75,
      width: rect.width * 0.75,
      height: (Math.min(bottom, cellBounds.bottom) - rect.top) * 0.75,
    });
    locatedSections.add(sectionId);
  }
  const printLocation = (id: string) => {
    const d = destinations[id];
    return d
      ? booklet
        ? `Page ${d.page + 1}`
        : `Sheet ${Math.floor(d.page / 2) + 1} · ${d.page % 2 ? 'Back' : 'Front'} · Cell ${d.cell}`
      : 'Not in preview';
  };
  for (const node of document.querySelectorAll<HTMLElement>('[data-location]')) {
    node.textContent = node.classList.contains('reference-location')
      ? ` [${printLocation(node.dataset.location!)}]`
      : printLocation(node.dataset.location!);
  }
  // Raster compatibility is an explicit image-only operation, after physical placement.
  if (s.rich.vectors === 'raster')
    for (const img of document.images) {
      const asset = book.assets.find((a) => img.src.endsWith('/' + encodeURIComponent(a.id)));
      if (asset?.mediaType !== 'image/svg+xml') continue;
      const width = parseFloat(img.style.width) || img.width,
        height = parseFloat(img.style.height) || img.height;
      const scale = Math.min(600 / 96, Math.sqrt(40_000_000 / (width * height)));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(width * scale));
      canvas.height = Math.max(1, Math.ceil(height * scale));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      img.src = canvas.toDataURL('image/png');
      await img.decode();
    }
  const totalSheets = booklet ? imposeBooklet(maps.length, s).sheets : Math.ceil(maps.length / (perSide * 2));
  sheetsValue.textContent = String(booklet ? imposeBooklet(maps.length, s).pageCount : totalSheets);
  if (booklet && s.booklet.assemblyLabels) {
    const imposition = new Map(imposeBooklet(maps.length, s).placements.map((p) => [p.pageNumber, p]));
    pageNodes.forEach((node, index) => {
      const placement = imposition.get(index + 1)!;
      node.querySelector('.assembly-label')!.textContent =
        `S${placement.signature} · Piece ${placement.piece}`;
    });
  }
  const contextById = new Map<string, { chapter?: Block; pageLabel?: string }>();
  if (s.rich.chapterHeaders || s.rich.pageReferences === 'headers') {
    let chapter: Block | undefined, pageLabel: string | undefined;
    for (const b of selected) {
      if (b.headingKind === 'chapter') chapter = b;
      if (b.pageLabel) pageLabel = b.pageLabel;
      contextById.set(b.id, { chapter, pageLabel });
    }
  }
  const positionLabels: Record<number, string> = {};
  let positionWidthsChanged = false;
  let readingOffset = 0;
  const readingLength = (text: string) => normalizedText(text).replace(/\s/g, '').length;
  const totalReadingLength = preparedContent.source.reduce(
    (length, block) => length + readingLength(bookBlockText(block)),
    0,
  );
  for (const map of maps) {
    map.readingStart = readingOffset;
    readingOffset += readingLength(map.text);
    map.readingEnd = readingOffset;
    const sheetHeader = sheetHeaders.get(map.index);
    if (sheetHeader) {
      const sheet = Math.floor(map.page / 2) + 1;
      const percent = totalReadingLength ? Math.floor((map.readingStart / totalReadingLength) * 100) : 0;
      const remainingMinutes = totalReadingLength
        ? Math.ceil((minutes * Math.max(0, totalReadingLength - map.readingStart)) / totalReadingLength)
        : 0;
      sheetHeader.count.textContent = `${sheet} / ${totalSheets}`;
      sheetHeader.details.dataset.progress = [
        `${percent}% complete`,
        remainingMinutes ? `about ${formatMinutes(remainingMinutes)} left` : 'complete',
      ].join(' · ');
      sheetHeader.details.textContent = [
        book.metadata.author || 'MicroBook',
        sheetHeader.details.dataset.progress,
      ].join(' · ');
      map.sheetLabel = sheetHeader.element.textContent || '';
      const headerRect = sheetHeader.element.getBoundingClientRect();
      const pageRect = sheetHeader.element.closest('.page')!.getBoundingClientRect();
      map.sheetHeader = {
        x: (headerRect.x - pageRect.x) * 0.75,
        y: (headerRect.y - pageRect.y) * 0.75,
        width: headerRect.width * 0.75,
        height: headerRect.height * 0.75,
      };
    }
    if (positionHeaders[map.index]) {
      const previousWidth = positionHeaders[map.index].getBoundingClientRect().width;
      const side = `${Math.floor(map.page / 2) + 1}${map.page % 2 ? 'b' : 'a'}`;
      const percent = totalReadingLength ? Math.floor((map.readingStart / totalReadingLength) * 100) : 0;
      const firstId = map.blockIds.find((id) => !id.startsWith('generated-'));
      const { chapter, pageLabel } = contextById.get(firstId || '') || {};
      positionHeaders[map.index].textContent =
        `${side} / ${Math.ceil(maps.length / (perSide * 2))} · ${percent}%` +
        (s.rich.chapterHeaders && chapter ? ' · ' + bookBlockText(chapter) : '') +
        (s.rich.pageReferences === 'headers' && pageLabel ? ' · p. ' + pageLabel : '');
      positionHeaders[map.index].style.overflow = 'hidden';
      positionHeaders[map.index].style.textOverflow = 'ellipsis';
      positionLabels[map.index] = positionHeaders[map.index].textContent || '';
      map.positionLabel = positionLabels[map.index];
      const headerRect = positionHeaders[map.index].getBoundingClientRect();
      const pageRect = positionHeaders[map.index].closest('.page')!.getBoundingClientRect();
      map.positionHeader = {
        x: (headerRect.x - pageRect.x) * 0.75,
        y: (headerRect.y - pageRect.y) * 0.75,
        width: headerRect.width * 0.75,
        height: headerRect.height * 0.75,
      };
      const marker = positionHeaders[map.index];
      if (marker.style.width && marker.scrollWidth <= marker.clientWidth) {
        // Leave the measured space in the trailing margin, not in the hitbox.
        marker.style.width = 'auto';
        const ink = marker.getBoundingClientRect().width;
        marker.style.marginRight = `calc(.4em + ${Math.max(0, previousWidth - ink)}px)`;
        map.positionHeader.width = ink * 0.75;
      } else if (Math.abs(previousWidth - headerRect.width) > 0.05) positionWidthsChanged = true;
    }
  }
  for (const map of maps)
    map.printedText = Array.from(flows[map.index].children)
      .filter(
        (child) =>
          !child.classList.contains('book-header') &&
          !child.classList.contains('sheet-header') &&
          !child.classList.contains('cell-position'),
      )
      .map((child) => `${(child as HTMLElement).dataset.marker || ''}${child.textContent || ''}`)
      .join('\n');
  await (window as any).__microbookProgress?.('Checking layout');
  const justifyStarted = performance.now();
  document.body.classList.remove('measuring');
  void document.body.offsetHeight;
  const justificationMs = performance.now() - justifyStarted;
  for (const [index, f] of flows.entries()) {
    let used = 0;
    if (f.parentElement!.dataset.continuation !== undefined) continue;
    const bounds = f.getBoundingClientRect();
    const cell = f.parentElement!;
    const cellBounds = cell.getBoundingClientRect();
    const cellStyle = getComputedStyle(cell);
    const top = cellBounds.top + parseFloat(cellStyle.borderTopWidth) + parseFloat(cellStyle.paddingTop);
    const bottom =
      cellBounds.bottom - parseFloat(cellStyle.borderBottomWidth) - parseFloat(cellStyle.paddingBottom);
    if (bounds.top < top - 0.25 || bounds.bottom > bottom + 0.25) {
      overflows++;
      overflowDetails.push(
        `cell ${flows.indexOf(f) + 1} flow ${bounds.top.toFixed(1)}-${bounds.bottom.toFixed(1)} outside ${top.toFixed(1)}-${bottom.toFixed(1)}`,
      );
    }
    for (const child of Array.from(f.children)) {
      if (child.classList.contains('cell-position')) continue;
      const rect = child.getBoundingClientRect();
      used = Math.max(used, rect.bottom - bounds.top);
      // Split inline fragments can leave an empty direct child at a cell boundary.
      // It has no box or printable ink, so it cannot overflow the cell.
      if (!rect.width && !rect.height && !child.scrollWidth && !child.scrollHeight) continue;
      if (
        rect.bottom > bounds.bottom + 0.25 ||
        rect.right > bounds.right + 0.25 ||
        rect.left < bounds.left - 0.25 ||
        child.scrollWidth > Math.ceil(rect.width) + 1
      ) {
        overflows++;
        overflowDetails.push(
          `cell ${flows.indexOf(f) + 1} ${child.className || child.tagName} ${rect.width.toFixed(1)}x${rect.height.toFixed(1)} scroll ${child.scrollWidth}x${child.scrollHeight}`,
        );
      }
    }
    maps[index].fill = Math.max(0, Math.min(1, Math.round((100 * used) / bounds.height) / 100));
    for (const child of f.querySelectorAll(
      '.image-spread img, .image-spread p, .image-spread .source-page',
    )) {
      const rect = child.getBoundingClientRect();
      if (
        rect.top < bounds.top - 0.25 ||
        rect.bottom > bounds.bottom + 0.25 ||
        rect.left < bounds.left - 0.25 ||
        rect.right > bounds.right + 0.25
      ) {
        overflows++;
        overflowDetails.push(
          `cell ${flows.indexOf(f) + 1} spread ${child.className || child.tagName} ${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`,
        );
      }
    }
  }
  if (!positionWidthsChanged && (expectedCharacters !== renderedCharacters || overflows))
    throw new Error(
      `Layout verification failed: ${overflows} overflows, ${renderedCharacters}/${expectedCharacters} characters${overflowDetails.length ? ` (${overflowDetails.join('; ')})` : ''}`,
    );
  for (const block of selected) {
    if (block.generated || block.kind === 'image' || block.kind === 'separator' || block.kind === 'table')
      continue;
    const expected = normalizedText(
      block.inlines
        .filter((i) => !i.generated)
        .map((i) => i.text)
        .join(''),
    );
    if (normalizedText(renderedSources.get(block.id) || '') !== expected)
      throw new Error('Source coverage failed for ' + block.id);
  }

  // Give Chromium an exact PDF link rectangle without changing the
  // dimensions of the image, the caption or the surrounding prose.
  if (!positionWidthsChanged)
    for (const [img, href] of linkedPictures) {
      const page = img.closest<HTMLElement>('.page');
      if (!page || (href.startsWith('#') && !document.getElementById(href.slice(1)))) continue;
      const rect = img.getBoundingClientRect(),
        bounds = page.getBoundingClientRect();
      const link = document.createElement('a');
      link.href = href;
      link.setAttribute('aria-label', img.alt || 'Image link');
      Object.assign(link.style, {
        position: 'absolute',
        left: rect.left - bounds.left + 'px',
        top: rect.top - bounds.top + 'px',
        width: rect.width + 'px',
        height: rect.height + 'px',
      });
      page.append(link);
    }

  return {
    positionLabels,
    positionWidthsChanged,
    wordCount: words,
    destinations,
    sectionRegions,
    navigation: preparedContent.navigation,
    diagnostics: featureDiagnostics,
    cells: maps,
    justificationMs,
    measurementCache: { hits: cacheHits, misses: cacheMisses, entries: preparations.size },
    coverage: {
      expectedCharacters,
      renderedCharacters,
      complete: true,
      overflows,
    },
  };
}

// Guides are drawn once on top of the completed proof. Changing or hiding
// a guide never steals space from one neighbor or changes a line break.
function paintGuides(settings: RenderSettings, cells: CellMap[]) {
  document.querySelectorAll('.fold-guide').forEach((node) => node.remove());
  if (settings.printFormat === 'booklet' || settings.borderStyle === 'none') return;
  const pages = document.querySelectorAll('.page');
  const paths = Array<string>(pages.length).fill('');
  const columns = settings.studio.columns;
  // CSS borders round half-pixel offsets differently between preview and PDF.
  // Stroke the crease itself so ink straddles the exact paper coordinate.
  for (const map of cells) {
    if (map.continuationOf !== undefined || map.slot === undefined) continue;
    const x = map.x / 0.75,
      y = map.y / 0.75;
    const right = x + (map.width * (map.span ? 2 : 1)) / 0.75;
    const bottom = y + (map.height * (map.span === 4 ? 2 : 1)) / 0.75;
    if ((map.slot % columns) + (map.span ? 2 : 1) < columns)
      paths[map.page] += 'M' + right + ' ' + y + 'V' + bottom;
    if (map.slot >= columns) paths[map.page] += 'M' + x + ' ' + y + 'H' + right;
  }
  pages.forEach((page, i) => {
    if (!paths[i]) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.classList.add('fold-guide');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('viewBox', '0 0 816 1056');
    Object.assign(svg.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      pointerEvents: 'none',
    });
    const lines = document.createElementNS(svg.namespaceURI!, 'path');
    lines.setAttribute('d', paths[i]);
    lines.setAttribute('stroke', 'black');
    lines.setAttribute('fill', 'none');
    if (settings.borderStyle === 'dashed') lines.setAttribute('stroke-dasharray', '3 3');
    if (settings.borderStyle === 'dotted') {
      lines.setAttribute('stroke-dasharray', '0 2.5');
      lines.setAttribute('stroke-linecap', 'round');
    }
    svg.append(lines);
    page.append(svg);
  });
}

type LayoutInput = Parameters<typeof layoutBook>[0];
const authorLine = ({ metadata }: BookDocument) =>
  [metadata.author, metadata.year, metadata.series].filter(Boolean).join(' · ');
function printDate(at?: string) {
  return (
    ' · Printed ' +
    new Date(at || Date.now()).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
  );
}

const symbolPattern = /[\u{1f000}-\u{1faff}]/u;
const symbolsInMetadata = (book: BookDocument) => symbolPattern.test(book.metadata.title + authorLine(book));

// The browser worker keeps a single live proof. Nothing crosses books or users
// through persistent storage. Booklet imposition changes the DOM, so it opts out.
type Proof = Omit<Awaited<ReturnType<typeof layoutBook>>, 'positionLabels' | 'positionWidthsChanged'> & {
  composition: NonNullable<RenderResult['composition']>;
};
let live: { key: string; result: Proof; root: Element } | undefined;
function proofKey(payload: LayoutInput) {
  const { document: book, settings, assetBase, fontStack } = payload;
  if (settings.printFormat === 'booklet') return;
  // These settings affect only the overlay and the fixed, single-line date.
  const {
    borderStyle,
    rich: { printDate, ...rich },
    ...layout
  } = settings;
  return JSON.stringify([
    assetBase,
    fontStack,
    book.id,
    book.contentRevision,
    book.sourceHash,
    book.blocks,
    book.assets,
    book.sections,
    book.navigation,
    book.pageList,
    book.publisherFonts,
    Boolean(authorLine(book)),
    symbolsInMetadata(book),
    layout,
    rich,
  ]);
}
function refreshHeaders(payload: LayoutInput, proof: Proof) {
  const { document: book } = payload;
  for (const node of document.querySelectorAll('.book-title,.sheet-header-title'))
    node.textContent = book.metadata.title;
  const byline = document.querySelector('.book-byline');
  if (byline) byline.textContent = authorLine(book);
  const stats = document.querySelector('.book-stats');
  if (stats) {
    stats.querySelector('.print-date')?.remove();
    if (payload.settings.rich.printDate) {
      const stamp = document.createElement('span');
      stamp.className = 'print-date';
      stamp.textContent = printDate(payload.printedAt);
      stats.append(stamp);
    }
  }
  paintGuides(payload.settings, proof.cells);
  const headers = document.querySelectorAll<HTMLElement>('.sheet-header');
  let i = 0;
  for (const cell of proof.cells)
    if (cell.sheetHeader) {
      const node = headers[i++];
      const details = node.querySelector<HTMLElement>('.sheet-header-details')!;
      details.textContent = [book.metadata.author || 'MicroBook', details.dataset.progress].join(' · ');
      cell.sheetLabel = node.textContent || '';
    }
  return {
    ...proof,
    justificationMs: 0,
    composition: { ...proof.composition, reused: true, passes: 0, trials: [] },
  };
}

export async function renderBook(payload: LayoutInput): Promise<Proof> {
  const key = proofKey(payload);
  if (live && live.key === key && live.root.isConnected) return refreshHeaders(payload, live.result);
  live = undefined;
  const resources = new Map<string, Promise<string>>();
  const arranged = resolveArtwork(payload.document, payload.settings);
  let passes = 0;
  // Retain only the best complete candidate. Unsuccessful trials do not print,
  // encode images again, or require us to paginate the winning size a second time.
  const winner = await fitType(payload.settings, async (fontSizePx, cellLimit) => {
    const settings = { ...arranged, fontSizePx };
    let labels: Record<number, string> | undefined;
    if (settings.studio.targetSheets)
      await (window as any).__microbookProgress?.(`Fitting at ${fontSizePx} px`);
    try {
      for (let pass = 0; pass < 8; pass++) {
        passes++;
        const { positionLabels, positionWidthsChanged, ...result } = await layoutBook({
          ...payload,
          settings,
          cellLimit,
          resources,
          positionLabels: labels,
        });
        if (!positionWidthsChanged) {
          return {
            cells: result.cells.length,
            value: {
              result,
              pages: Array.from(document.body.children),
              styles: Array.from(document.head.querySelectorAll('style')),
            },
          };
        }
        labels = positionLabels;
      }
      throw new Error(
        'Position headers did not settle. Turn off position headers or adjust text size and retry.',
      );
    } catch (error) {
      if (error instanceof OverBudget) return;
      throw error;
    }
  });
  const { pages, styles, result } = winner.value;
  if (!pages[0].isConnected) {
    document.head.querySelectorAll('style').forEach((s) => s.remove());
    document.head.append(...styles);
    document.body.replaceChildren(...pages);
    document.body.classList.remove('measuring');
    void document.body.offsetHeight;
    await Promise.all([document.fonts.ready, ...Array.from(document.images, (img) => img.decode())]);
  }
  const proof = {
    ...result,
    composition: {
      fontSizePx: winner.sizePx,
      targetSheets: payload.settings.studio.targetSheets,
      trials: winner.trials,
      passes,
      reused: false,
    },
  };
  paintGuides(payload.settings, proof.cells);
  if (key) live = { key, result: proof, root: pages[0] };
  return proof;
}

/** Called after pagination; adds only blank padding pages and assembly furniture. */
export function prepareBooklet(
  layout: Pick<RenderResult, 'cells' | 'destinations' | 'sectionRegions'>,
  settings: RenderSettings,
) {
  const plan = imposeBooklet(layout.cells.length, settings);
  const geometry = bookletGeometry(settings);
  const nodes = Array.from(document.querySelectorAll<HTMLElement>('.page'));
  const byPage = new Map(plan.placements.map((p) => [p.pageNumber, p]));
  for (let index = nodes.length; index < plan.pageCount; index++) {
    const page = document.createElement('div');
    page.className = 'page';
    const placement = byPage.get(index + 1)!;
    const footer = document.createElement('div');
    footer.className = 'booklet-footer';
    footer.textContent = `${index + 1}${settings.booklet.assemblyLabels ? ` · S${placement.signature} · Piece ${placement.piece}` : ''}`;
    page.append(footer);
    document.body.append(page);
  }
  const pages = Array.from(document.querySelectorAll('.page'));
  const imageRegions = Array.from(document.images).flatMap((img) => {
    const page = img.closest('.page');
    if (!page) return [];
    const rect = img.getBoundingClientRect(),
      bounds = page.getBoundingClientRect();
    return [
      {
        blockId: img.closest<HTMLElement>('.image-group')?.dataset.block,
        ppi: img.dataset.vector || !rect.width ? undefined : Math.round((96 * img.naturalWidth) / rect.width),
        page: pages.indexOf(page),
        x: (rect.x - bounds.x) * 0.75,
        y: (rect.y - bounds.y) * 0.75,
        width: rect.width * 0.75,
        height: rect.height * 0.75,
      },
    ];
  });
  const cells = [...layout.cells];
  const offset = cells.at(-1)?.readingEnd;
  for (let index = cells.length; index < plan.pageCount; index++)
    cells.push({
      index,
      page: index,
      x: 0,
      y: 0,
      width: geometry.width,
      height: geometry.height,
      blockIds: [],
      text: '',
      blank: true,
      readingStart: offset,
      readingEnd: offset,
    });
  return {
    contentPages: plan.contentPages,
    pageCount: plan.pageCount,
    signatures: plan.signatures,
    width: geometry.width,
    height: geometry.height,
    placements: plan.placements,
    reading: { ...layout, cells, imageRegions },
  } satisfies NonNullable<RenderResult['booklet']>;
}

/** Move the already measured page nodes; no content is repaginated for printing. */
export function arrangeBooklet(booklet: NonNullable<RenderResult['booklet']>, settings: RenderSettings) {
  const logical = Array.from(document.querySelectorAll<HTMLElement>('.page'));
  const sheets = Math.max(...booklet.placements.map((p) => p.printPage)) + 1;
  const pages = Array.from({ length: sheets }, () => {
    const page = document.createElement('div');
    page.className = 'page';
    Object.assign(page.style, { width: '816px', height: '1056px' });
    return page;
  });
  const byPage = new Map(booklet.placements.map((p) => [p.pageNumber, p]));
  const guides = new Set<string>();
  for (const placement of booklet.placements) {
    const node = logical[placement.pageNumber - 1];
    node.className = 'booklet-leaf';
    Object.assign(node.style, {
      position: 'absolute',
      left: `${placement.x / 0.75}px`,
      top: `${placement.y / 0.75}px`,
      width: `${placement.width / 0.75}px`,
      height: `${placement.height / 0.75}px`,
      overflow: 'hidden',
    });
    pages[placement.printPage].append(node);
    // One rectangle/fold line per piece side, attached to its left-hand leaf.
    const key = `${placement.printPage}:${placement.signature}:${placement.piece}`;
    if (!guides.has(key)) {
      guides.add(key);
      const guide = document.createElement('div');
      guide.className = 'booklet-cut-guide';
      Object.assign(guide.style, {
        position: 'absolute',
        pointerEvents: 'none',
        boxSizing: 'border-box',
        zIndex: '2',
        left: `${placement.x / 0.75}px`,
        top: `${placement.y / 0.75}px`,
        width: `${(placement.width * 2) / 0.75}px`,
        height: `${placement.height / 0.75}px`,
        border: settings.booklet.cutGuides ? '.5px solid black' : 'none',
      });
      if (settings.booklet.foldGuides) {
        const fold = document.createElement('div');
        Object.assign(fold.style, {
          position: 'absolute',
          left: '50%',
          top: '0',
          bottom: '0',
          borderLeft: '.5px dashed black',
        });
        guide.append(fold);
      }
      pages[placement.printPage].append(guide);
    }
  }
  document.body.replaceChildren(...pages);
  const style = document.createElement('style');
  style.textContent =
    '@page{size:Letter portrait;margin:0}.booklet-leaf{break-after:auto;background:white}.page .booklet-leaf:last-child{break-after:auto}';
  document.head.append(style);
  const translate = <T extends { page: number; x: number; y: number }>(region: T): T => {
    const placement = byPage.get(region.page + 1)!;
    return { ...region, page: placement.printPage, x: region.x + placement.x, y: region.y + placement.y };
  };
  return {
    cells: booklet.reading.cells.map(translate),
    destinations: Object.fromEntries(
      Object.entries(booklet.reading.destinations || {}).map(([id, region]) => [id, translate(region)]),
    ),
    sectionRegions: booklet.reading.sectionRegions?.map(translate),
    imageRegions: booklet.reading.imageRegions?.map(translate),
  };
}
