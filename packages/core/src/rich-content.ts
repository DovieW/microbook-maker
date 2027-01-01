import {
  bookBlockText,
  normalizedText,
  selectedDocumentBlocks,
  type Block,
  type BookDocument,
  type Inline,
  type RenderSettings,
} from './index.ts';

export type RichNavigation = { title: string; blockId: string; depth: number };
const contentsTitle = (text: string) => /^(?:table of )?contents$/iu.test(normalizedText(text));
/** EPUBs may carry both a short front contents and a full inline contents elsewhere. */
function publisherContentsSections(source: Block[]) {
  const sections = new Set(source.filter((block) => block.tocContent).map((block) => block.sectionId));
  const grouped = new Map<string, Block[]>();
  for (const block of source) {
    const blocks = grouped.get(block.sectionId) || [];
    blocks.push(block);
    grouped.set(block.sectionId, blocks);
  }
  for (const [sectionId, blocks] of grouped) {
    const hasTitle = blocks.some((block) => block.kind === 'heading' && contentsTitle(bookBlockText(block)));
    const linkedEntries = blocks.filter((block) =>
      [...block.inlines, ...(block.rows?.flat(2) || [])].some((inline) => inline.targetKey),
    );
    if (hasTitle && linkedEntries.length >= 2) sections.add(sectionId);
  }
  return sections;
}
export function prepareRichContent(doc: BookDocument, settings: RenderSettings) {
  const options = settings.rich;
  const source = selectedDocumentBlocks(doc, settings).map((b): Block =>
    b.imageHeading ? { ...b, kind: 'heading', align: 'left', inlines: [{ text: b.imageHeading }] } : { ...b },
  );
  // Many EPUBs use plain paragraphs rather than figcaption for chart credits.
  // Infer only explicit source lines and short, numbered chart labels immediately
  // following them. Keep the imported document and block identities unchanged.
  for (let i = 0; i < source.length; i++) {
    const image = source[i];
    if (image.kind !== 'image') continue;
    let credit = false;
    for (let j = i + 1; j < source.length; j++) {
      const block = source[j];
      if (block.sectionId !== image.sectionId) break;
      if (block.captionFor === image.id) continue;
      if (block.kind !== 'paragraph' || block.captionFor || block.headingKind) break;
      const text = normalizedText(bookBlockText(block));
      const sourceLine = /^(?:principal\s+)?sources?\s*[:;]/iu.test(text) && text.length <= 500;
      const chartLabel = credit && text.length <= 140 && /\[\d+\](?:\s+linear scale)?$/iu.test(text);
      if (!sourceLine && !chartLabel) break;
      block.captionFor = image.id;
      credit ||= sourceLine;
    }
  }
  // Globally hidden illustrations cannot be PDF link destinations. Their captions remain text.
  if (!settings.includeImages)
    for (let i = source.length - 1; i >= 0; i--) if (source[i].kind === 'image') source.splice(i, 1);
  const sourceById = new Map(source.map((b, i) => [b.id, { block: b, index: i }]));
  const contentsSections = publisherContentsSections(source);
  const anchors = new Map<string, string>();
  for (const b of source)
    for (const key of [...(b.anchorKeys || []), b.source]) if (!anchors.has(key)) anchors.set(key, b.id);
  // Hidden page markers and rules still identify the following visible source content.
  for (const [key, id] of anchors) {
    const index = sourceById.get(id)?.index ?? -1,
      target = source[index];
    if (target?.kind === 'separator') {
      const visible = (b: Block) => b.kind !== 'separator';
      const next = source.slice(index + 1).find(visible) || source.slice(0, index).findLast(visible);
      if (next) anchors.set(key, next.id);
      else anchors.delete(key);
    }
  }
  const diagnostics: { code: string; message: string; source?: string }[] = [];
  const warn = (code: string, message: string, source?: string) => {
    if (!diagnostics.some((d) => d.code === code && d.source === source))
      diagnostics.push({ code, message, source });
  };
  const nav: RichNavigation[] = [];
  const navIds = new Set<string>();
  const hiddenNote = (b: Block) => options.notes !== 'legacy' && (b.note || b.sectionId === 'notes');
  for (const [key, id] of anchors) {
    const b = sourceById.get(id)?.block;
    if (b && hiddenNote(b)) anchors.delete(key);
  }
  for (const entry of doc.navigation || []) {
    const blockId = anchors.get(entry.targetKey);
    const block = blockId ? sourceById.get(blockId)?.block : undefined;
    if (blockId && block && !hiddenNote(block) && !navIds.has(blockId)) {
      navIds.add(blockId);
      nav.push({
        title: entry.title,
        blockId,
        depth: block.headingKind === 'chapter' ? Math.max(1, entry.depth) : entry.depth,
      });
    }
  }
  for (const b of source)
    if (b.kind === 'heading' && b.headingKind && !hiddenNote(b) && !navIds.has(b.id))
      nav.push({ title: bookBlockText(b), blockId: b.id, depth: b.headingKind === 'part' ? 0 : 1 });
  nav.sort((a, b) => sourceById.get(a.blockId)!.index - sourceById.get(b.blockId)!.index);
  if (options.contents !== 'publisher') {
    for (let i = nav.length - 1; i >= 0; i--)
      if (contentsSections.has(sourceById.get(nav[i].blockId)?.block.sectionId || '')) nav.splice(i, 1);
    for (const [key, id] of anchors)
      if (contentsSections.has(sourceById.get(id)?.block.sectionId || '')) {
        if (
          options.contents === 'compact' &&
          (options.contentsDepth === 'all'
            ? nav.length
            : nav.some((n) => sourceById.get(n.blockId)?.block.headingKind))
        )
          anchors.set(key, 'generated-toc-title');
        else anchors.delete(key);
      }
  }
  const chapterNav = nav.filter((n) => sourceById.get(n.blockId)?.block.headingKind);
  const navigation = (depth: string) => (depth === 'all' ? nav : chapterNav);
  const generated = (id: string, text: string, sectionId: string): Block => ({
    id: 'generated-' + id,
    kind: 'paragraph',
    sectionId,
    source: '',
    generated: true,
    inlines: [{ text }],
  });

  // Resolve note groups before section exclusion, so included references retain their notes.
  const notes = new Map<string, Block[]>();
  for (const b of doc.blocks)
    if (b.note && b.noteKey) {
      const group = notes.get(b.noteKey) || [];
      group.push(b);
      notes.set(b.noteKey, group);
    }
  for (const [key, group] of notes)
    if (group.length) {
      if (options.notes === 'off') anchors.delete(key);
      else anchors.set(key, group[0].id);
    }
  const firstReference = new Map<string, string>();
  const allReferenced = new Set<string>();
  if (notes.size && options.notes !== 'off' && options.notes !== 'legacy') {
    for (const b of doc.blocks)
      if (!b.note) {
        for (const inline of [...b.inlines, ...(b.rows?.flat(2) || [])])
          if (inline.targetKey && notes.has(inline.targetKey)) allReferenced.add(inline.targetKey);
      }
  }
  for (const b of source)
    if (!b.note && (options.contents === 'publisher' || !contentsSections.has(b.sectionId)))
      for (const inline of [...b.inlines, ...(b.rows?.flat(2) || [])])
        if (inline.targetKey && notes.has(inline.targetKey) && !firstReference.has(inline.targetKey))
          firstReference.set(inline.targetKey, b.id);
  const chapterByBlock = new Map<string, string>();
  let chapter = '';
  for (const b of source) {
    if (b.headingKind === 'chapter') chapter = b.id;
    chapterByBlock.set(b.id, chapter || b.originSectionId || b.sectionId);
  }

  let blocks = source.filter(
    (block) => options.contents === 'publisher' || !contentsSections.has(block.sectionId),
  );
  if (options.notes === 'off') {
    blocks = blocks.filter((b) => !b.note && b.sectionId !== 'notes');
  } else if (options.notes !== 'legacy') {
    blocks = blocks.filter((b) => !b.note && b.sectionId !== 'notes');
    const chapterEnd = new Map<string, string>(),
      sectionEnd = new Map<string, string>();
    const previous = new Map<string, string | undefined>();
    const sectionFor = new Map<string, string>();
    let markdownSection = '';
    let last: string | undefined;
    const included = new Set(blocks.map((b) => b.id));
    for (const b of source) {
      previous.set(b.id, last);
      if (!included.has(b.id)) continue;
      last = b.id;
      chapterEnd.set(chapterByBlock.get(b.id)!, b.id);
      if (doc.format === 'markdown' && b.kind === 'heading' && (b.level || 1) <= 2) markdownSection = b.id;
      const scope = markdownSection || b.sectionId;
      sectionFor.set(b.id, scope);
      sectionEnd.set(scope, b.id);
    }
    const after = new Map<string, Block[]>(),
      tail: Block[] = [];
    for (const [key, group] of notes) {
      const ref = firstReference.get(key);
      if (!ref && (allReferenced.has(key) || !group.some((b) => sourceById.has(b.id)))) continue;
      const owner = ref && sourceById.get(ref)?.block.sectionId;
      let target: string | undefined;
      if (options.notes === 'paragraph') target = ref;
      if (options.notes === 'chapter' && ref) target = chapterEnd.get(chapterByBlock.get(ref)!);
      if (options.notes === 'section')
        target = sectionEnd.get((ref && sectionFor.get(ref)) || owner || group[0].originSectionId || '');
      if (options.notes === 'source') target = previous.get(group[0].id);
      const content = group.map((b) => ({
        ...b,
        sectionId: owner || b.sectionId,
      }));
      // Make the first word a PDF return link. No extra printed line or URL.
      const [first, ...rest] = content[0].inlines;
      const word = first?.text.match(/^\s*\S+/u)?.[0];
      if (options.clickableLinks && ref && word && !first.href && !first.targetKey) {
        content[0].inlines = [
          { ...first, text: word, targetKey: '@' + ref },
          ...(word.length < first.text.length ? [{ ...first, text: first.text.slice(word.length) }] : []),
          ...rest,
        ];
      }
      if (target) {
        if (!after.has(target)) after.set(target, []);
        after.get(target)!.push(...content);
      } else tail.push(...content);
    }
    // Unmarked notes are never discarded.
    tail.push(...source.filter((b) => b.note && !b.noteKey));
    blocks = blocks.flatMap((b) => [b, ...(after.get(b.id) || [])]);
    if (tail.length)
      blocks.push({ ...generated('notes', 'Notes', 'notes'), kind: 'heading', level: 2 }, ...tail);
  }

  const references = new Map<string, { url: string; href: string; id: string; number: number }[]>();
  const externalUrl = (href: string) => {
    try {
      const url = new URL(href.startsWith('//') ? 'https:' + href : href);
      return ['http:', 'https:'].includes(url.protocol)
        ? href.startsWith('//')
          ? 'https:' + href
          : href
        : ['mailto:', 'tel:'].includes(url.protocol)
          ? href.slice(href.indexOf(':') + 1)
          : undefined;
    } catch {
      return;
    }
  };
  blocks = blocks.flatMap((b, index, all) => {
    // The image itself carries a digital link. Only add a printed label when
    // URLs were requested, after the last source caption in the same group.
    if (options.urls === 'hidden' || !settings.includeImages) return [b];
    const image = b.captionFor ? sourceById.get(b.captionFor)?.block : b;
    if (
      image?.kind !== 'image' ||
      !image.linkedHref ||
      image.linkedTargetKey ||
      all[index + 1]?.captionFor === image.id
    )
      return [b];
    const alt = doc.assets.find((a) => a.id === image.assetId)?.alt || 'Image link';
    const label = generated('image-link-' + image.id, alt, b.sectionId);
    chapterByBlock.set(label.id, chapterByBlock.get(image.id) || b.sectionId);
    return [
      b,
      {
        ...label,
        captionFor: image.id,
        inlines: [{ text: alt, href: image.linkedHref, targetKey: image.linkedTargetKey, generated: true }],
      },
    ];
  });
  const enrichBlock = (b: Block): Block => {
    if (b.kind === 'image')
      return b.linkedTargetKey ? { ...b, linkedTargetKey: anchors.get(b.linkedTargetKey) } : b;
    const next: Inline[] = [];
    // Join adjacent fragments of one link so styling does not repeat its destination.
    for (let i = 0; i < b.inlines.length;) {
      const first = b.inlines[i],
        group: Inline[] = [{ ...first }];
      let j = i + 1;
      if (first.href || first.targetKey)
        while (
          j < b.inlines.length &&
          b.inlines[j].href === first.href &&
          b.inlines[j].targetKey === first.targetKey
        )
          group.push({ ...b.inlines[j++] });
      const visible = normalizedText(group.map((x) => x.text).join(''));
      if (
        options.notes === 'off' &&
        (first.marks?.includes('noteref') || (first.targetKey && notes.has(first.targetKey)))
      ) {
        // Keep descriptive link text, dropping only recognizable note callouts.
        if (!/^[\[(]?(?:note\s*)?(?:\p{N}+[a-z]?|[ivxlcdm]+|[*†‡§¶]+)[\]).]?$/iu.test(visible))
          next.push(...group.map(({ targetKey, href, ...inline }) => inline));
        i = j;
        continue;
      }
      if (
        first.targetKey &&
        (/^(?:(?:go )?back to (?:note )?reference|return to (?:the )?(?:note )?reference)\s*\d*\.?$/iu.test(
          visible,
        ) ||
          (b.note && /^(?:return to (?:the )?text|[↩↵↑]\uFE0E?)$/iu.test(visible)))
      ) {
        i = j;
        continue;
      }
      next.push(...group);
      if (first.targetKey) {
        const target = first.targetKey.startsWith('@')
          ? first.targetKey.slice(1)
          : anchors.get(first.targetKey);
        for (const inline of next.slice(-group.length)) inline.targetKey = target ? '@' + target : undefined;
        if (!target)
          warn('link-target', 'A linked section is missing or excluded; its label was retained.', b.source);
        // Some publishers wrap chapter headings in backlinks to their contents page. Those
        // links are useful in an ebook, but printing a location beside every chapter heading
        // makes the heading look like source text (and can expose the pagination placeholder).
        // Keep printable locations for actual cross-references in prose and contents entries.
        if (
          target &&
          options.internalReferences &&
          !notes.has(first.targetKey) &&
          !b.note &&
          !b.generated &&
          b.kind !== 'heading'
        )
          next.push({ text: ' [location]', generated: true, locationTarget: target });
      } else if (first.href) {
        const url = externalUrl(first.href);
        if (!url) warn('link-scheme', 'An unsupported link was retained as plain text.', b.source);
        if (url && options.urls !== 'hidden' && visible !== url && visible !== first.href) {
          if (options.urls === 'inline')
            next.push({ text: ' (' + url + ')', href: first.href, generated: true });
          else {
            const key = options.urls === 'book' ? 'book' : chapterByBlock.get(b.id) || b.sectionId;
            const list = references.get(key) || [];
            let item = list.find((r) => r.url === url);
            if (!item) {
              item = {
                url,
                href: first.href!,
                number: list.length + 1,
                id: 'generated-url-' + references.size + '-' + list.length,
              };
              list.push(item);
            }
            references.set(key, list);
            next.push({ text: ' [URL ' + item.number + ']', targetKey: '@' + item.id, generated: true });
          }
        }
      }
      i = j;
    }
    return { ...b, inlines: next };
  };
  blocks = blocks.map((b) =>
    b.kind === 'table'
      ? {
          ...b,
          rows: b.rows?.map((row) =>
            row.map((cell) => enrichBlock({ ...b, kind: 'paragraph', inlines: cell }).inlines),
          ),
        }
      : enrichBlock(b),
  );
  for (const [key, refs] of references) {
    const list = refs.map((r) => ({
      ...generated(r.id.replace('generated-', ''), '[URL ' + r.number + '] ' + r.url, key),
      inlines: [{ text: '[URL ' + r.number + '] ' + r.url, href: r.href, generated: true }],
    }));
    const at =
      options.urls === 'book'
        ? blocks.length - 1
        : blocks.findLastIndex((b) => (chapterByBlock.get(b.id) || b.sectionId) === key);
    blocks.splice(
      at + 1,
      0,
      { ...generated('urls-' + key, 'Link references', key), kind: 'heading', level: 3 },
      ...list,
    );
  }
  if (options.contents === 'compact' && navigation(options.contentsDepth).length) {
    const navigationBlocks = new Set(navigation(options.contentsDepth).map((entry) => entry.blockId));
    const firstReading = blocks.findIndex((block) => navigationBlocks.has(block.id));
    const fallback = blocks.findIndex((block) => block.kind !== 'image');
    const at = firstReading >= 0 ? firstReading : fallback >= 0 ? fallback : blocks.length;
    const contentsSection =
      doc.blocks.find((block) => block.tocContent)?.sectionId ||
      doc.sections.find((item) => contentsSections.has(item.id))?.id;
    const section = contentsSection || blocks[at]?.sectionId || blocks.at(-1)?.sectionId || 'contents';
    const tocBlocks = [
      { ...generated('toc-title', 'Contents', section), kind: 'heading' as const, level: 2 },
      generated(
        'toc-help',
        `Cells are numbered 1–${settings.studio.columns * settings.studio.rows}, left to right, top to bottom on each printed side.`,
        section,
      ),
      ...navigation(options.contentsDepth).map((n, i) => ({
        ...generated('toc-' + i, n.title, section),
        destination: n.blockId,
        tocDepth: n.depth,
      })),
    ];
    blocks.splice(at, 0, ...tocBlocks);
  }
  // Page-list-only EPUBs do not always provide explicit pagebreak elements.
  // Generated markers preserve all existing source block IDs and use the same compositor.
  const pageLabels = new Map<string, string>();
  for (const entry of doc.pageList || []) {
    const id = anchors.get(entry.targetKey);
    if (id && !source.some((b) => b.pageLabel && b.anchorKeys?.includes(entry.targetKey)))
      pageLabels.set(id, entry.label);
  }
  blocks = blocks.flatMap((b) =>
    pageLabels.has(b.id)
      ? [
          {
            ...generated('page-' + b.id, '', b.sectionId),
            kind: 'separator' as const,
            pageLabel: pageLabels.get(b.id),
          },
          b,
        ]
      : [b],
  );
  const renderedSource = blocks
    .filter((b) => !b.generated)
    .map((b) => ({
      ...b,
      inlines: b.inlines.filter((i) => !i.generated),
      ...(b.rows ? { rows: b.rows.map((row) => row.map((cell) => cell.filter((i) => !i.generated))) } : {}),
    }));
  return {
    blocks,
    source: renderedSource,
    navigation: navigation(options.bookmarkDepth),
    diagnostics,
    anchors,
  };
}
