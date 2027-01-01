import { LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions, AnnotationMode, type PDFDocumentProxy } from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { PDFViewer, PDFLinkService, EventBus, PDFFindController } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
import type { RenderJob } from '@microbook/core';
import type { ReadingPosition } from './store';
import type { PreviewLoading } from './store';
import './motion-preview.css';
GlobalWorkerOptions.workerSrc = worker;
const PREVIEW_PAGE_BATCH = 10;
const PREVIEW_PAGE_TRIGGER = 7;

function previewPagesThrough(pageNumber: number) {
  const page = Math.max(1, pageNumber);
  return page < PREVIEW_PAGE_TRIGGER ? PREVIEW_PAGE_BATCH : page + PREVIEW_PAGE_TRIGGER - 1;
}

export type FindState = { current: number; total: number; pending?: boolean };
type Props = {
  job: RenderJob;
  bookletView?: 'reading' | 'print';
  cell: number;
  initial?: ReadingPosition;
  zoom: number;
  zoomMode: 'fit' | 'custom';
  loadingMode: PreviewLoading;
  visible?: boolean;
  onZoom: (n: number) => void;
  onReading: (id: string, p: ReadingPosition, cellIndex?: number) => void;
  selectedImageId?: string;
  selectedSectionId?: string;
  selectedSectionCell?: number;
  onImage: (id: string) => void;
  imageLabels?: Record<string, number>;
  jump?: {
    id: string;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    serial: number;
    cue: boolean;
  };
  query: string;
  findOpen: boolean;
  findCommand?: { serial: number; previous: boolean };
  onFind: (state: FindState) => void;
};
export function Preview(props: Props) {
  const { visible = true } = props;
  const reading = props.bookletView === 'reading' && !!props.job.result?.booklet;
  const booklet = props.job.result?.booklet;
  const job = reading
    ? { ...props.job, result: { ...props.job.result!, ...booklet!.reading, pages: booklet!.pageCount } }
    : props.job;
  const pageWidth = reading ? booklet!.width : 612;
  const pageHeight = reading ? booklet!.height : 792;
  const printCell = props.jump
    ? props.job.result?.cells.find(
        (c) =>
          c.page === props.jump!.page - 1 &&
          props.jump!.x >= c.x - 0.01 &&
          props.jump!.x < c.x + c.width &&
          props.jump!.y >= c.y - 0.01 &&
          props.jump!.y < c.y + c.height,
      )
    : undefined;
  const readingCell = printCell ? booklet?.reading.cells[printCell.index] : undefined;
  const jump =
    reading && props.jump && readingCell && printCell
      ? {
          ...props.jump,
          page: readingCell.page + 1,
          x: props.jump.x - printCell.x,
          y: props.jump.y - printCell.y,
        }
      : props.jump;
  const effective = { ...props, job, jump };

  const holder = useRef<HTMLDivElement>(null);
  const pages = useRef<HTMLDivElement>(null);
  const live = useRef(effective);
  live.current = effective;
  const [adapter, setAdapter] = useState<{
    viewer: PDFViewer;
    events: EventBus;
    find: PDFFindController;
    pdf: PDFDocumentProxy;
    generation: number;
  }>();
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState('');
  const [entered, setEntered] = useState(false);
  const restored = useRef(false);
  const enteredRef = useRef(false);
  const [error, setError] = useState('');
  const activeRef = useRef(visible);
  activeRef.current = visible;
  const lastJump = useRef(0);
  const cueTimer = useRef<number | undefined>(undefined);
  const cueFrame = useRef<number | undefined>(undefined);
  const revealFrame = useRef<number | undefined>(undefined);
  const revealReady = useRef<() => void>(() => {});
  const preloadPages = useRef<(through: number, restart?: boolean) => void>(() => {});
  const lastPosition = useRef<ReadingPosition | undefined>(undefined);
  const viewerGeneration = useRef(0);
  const viewerIdentity = useRef('');
  const resumePosition = useRef<ReadingPosition | undefined>(undefined);
  useEffect(() => {
    if (!holder.current || !pages.current) return;
    const generation = ++viewerGeneration.current;
    const identity = `${job.id}:${reading ? 'reading' : 'print'}`;
    const sameView = viewerIdentity.current === identity;
    resumePosition.current = sameView ? lastPosition.current : undefined;
    if (!sameView) {
      lastJump.current = 0;
      lastPosition.current = undefined;
    }
    viewerIdentity.current = identity;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let scrollTimer: ReturnType<typeof setTimeout>;
    let preloadRunning = false;
    let preloadThrough = 0;
    let nextPreloadIndex = 0;
    let adapterPdf: PDFDocumentProxy;
    setLoading(true);
    setError('');
    restored.current = false;
    enteredRef.current = false;
    setEntered(false);
    setReady('');
    const events = new EventBus();
    const linkService = new PDFLinkService({ eventBus: events });
    const find = new PDFFindController({ eventBus: events, linkService });
    const viewer = new PDFViewer({
      container: holder.current,
      viewer: pages.current,
      eventBus: events,
      linkService,
      findController: find,
      textLayerMode: 1,
      annotationMode: AnnotationMode.DISABLE,
      removePageBorders: true,
      maxCanvasPixels: 16_000_000,
      enableAutoLinking: false,
    });
    if (reading) viewer.spreadMode = 2; /* first page alone, then even/odd facing pairs */
    linkService.setViewer(viewer);
    const retainPages = props.loadingMode === 'all';
    const retainedDestroy = new Map<any, () => void>();
    const requestPreload = (through: number, restart = false) => {
      const end = Math.min(viewer.pagesCount, through);
      // Jump directly to the new window when restoring a place or following
      // a link. Rendering every skipped side would evict useful canvases.
      const start = retainPages ? 0 : Math.max(0, end - PREVIEW_PAGE_BATCH);
      if (restart || end < preloadThrough || start > nextPreloadIndex) nextPreloadIndex = start;
      preloadThrough = end;
      if (preloadRunning || nextPreloadIndex >= preloadThrough || !activeRef.current) return;
      preloadRunning = true;
      const draw = async (index: number) => {
        const pageView = viewer.getPageView(index);
        if (!pageView.pdfPage) {
          const page = await adapterPdf.getPage(index + 1);
          if (
            stopped ||
            !activeRef.current ||
            index >= preloadThrough ||
            (!retainPages && index < preloadThrough - PREVIEW_PAGE_BATCH)
          )
            return;
          if (!pageView.pdfPage) pageView.setPdfPage(page);
        }
        if (pageView.renderingState !== 0) return;
        const renderingQueue = pageView.renderingQueue;
        pageView.renderingQueue = undefined;
        try {
          await pageView.draw();
        } finally {
          pageView.renderingQueue = renderingQueue;
        }
      };
      void (async () => {
        try {
          // Leave time for input, the visible page and the PDF text layer
          // between small batches, even when loading an entire book.
          while (!stopped && activeRef.current && nextPreloadIndex < preloadThrough) {
            const drawing = [draw(nextPreloadIndex++)];
            if (nextPreloadIndex < preloadThrough) drawing.push(draw(nextPreloadIndex++));
            await Promise.allSettled(drawing);
            if (nextPreloadIndex < preloadThrough) await new Promise((resolve) => setTimeout(resolve, 0));
          }
        } finally {
          preloadRunning = false;
        }
      })();
    };
    preloadPages.current = requestPreload;
    const addSectionHit = (
      layer: HTMLElement,
      region: { x: number; y: number; width: number; height: number },
      sectionId: string,
      fallback = false,
    ) => {
      const hit = document.createElement('div');
      hit.className = `section-hit${fallback ? ' fallback' : ''}${sectionId === live.current.selectedSectionId ? ' selected' : ''}`;
      hit.dataset.sectionId = sectionId;
      Object.assign(hit.style, {
        left: `${(region.x / pageWidth) * 100}%`,
        top: `${(region.y / pageHeight) * 100}%`,
        width: `${(region.width / pageWidth) * 100}%`,
        height: `${(region.height / pageHeight) * 100}%`,
      });
      layer.append(hit);
    };
    const overlays = (side?: number) => {
      const end = side === undefined ? job.result!.pages : side + 1;
      for (let p = side ?? 0; p < end; p++) {
        const page = viewer.getPageView(p);
        if (!page?.div) continue;
        if (job.settings.mode !== 'book') continue;
        const existing = page.div.querySelector('.image-overlays') as HTMLElement | null;
        if (existing) {
          existing.querySelectorAll('.section-hit.fallback').forEach((hit) => hit.remove());
          existing.querySelectorAll<HTMLElement>('.image-hit').forEach((hit) => {
            hit.classList.toggle('selected', hit.dataset.imageBlock === live.current.selectedImageId);
          });
          existing.querySelectorAll<HTMLElement>('.section-hit').forEach((hit) => {
            hit.classList.toggle('selected', hit.dataset.sectionId === live.current.selectedSectionId);
          });
          const selectedCell = job.result!.cells[live.current.selectedSectionCell ?? -1];
          if (
            live.current.selectedSectionId &&
            selectedCell?.page === p &&
            !existing.querySelector(
              `.section-hit[data-section-id="${CSS.escape(live.current.selectedSectionId)}"]`,
            )
          )
            addSectionHit(existing, selectedCell, live.current.selectedSectionId, true);
          continue;
        }
        const layer = document.createElement('div');
        layer.className = 'image-overlays';
        for (const region of job.result!.imageRegions || [])
          if (region.page === p && region.blockId) {
            const hit = document.createElement('div');
            hit.className = `image-hit${region.blockId === live.current.selectedImageId ? ' selected' : ''}`;
            hit.dataset.imageBlock = region.blockId;
            Object.assign(hit.style, {
              left: `${(region.x / pageWidth) * 100}%`,
              top: `${(region.y / pageHeight) * 100}%`,
              width: `${(region.width / pageWidth) * 100}%`,
              height: `${(region.height / pageHeight) * 100}%`,
            });
            const button = document.createElement('button');
            button.type = 'button';
            button.textContent = 'Edit image';
            button.setAttribute(
              'aria-label',
              `Edit image ${live.current.imageLabels?.[region.blockId] ?? region.blockId}`,
            );
            button.onclick = () => live.current.onImage(region.blockId!);
            hit.append(button);
            layer.append(hit);
          }
        for (const region of job.result!.sectionRegions || [])
          if (region.page === p) addSectionHit(layer, region, region.sectionId);
        const selectedCell = job.result!.cells[live.current.selectedSectionCell ?? -1];
        if (
          live.current.selectedSectionId &&
          selectedCell?.page === p &&
          !(job.result!.sectionRegions || []).some(
            (region) => region.sectionId === live.current.selectedSectionId,
          )
        )
          addSectionHit(layer, selectedCell, live.current.selectedSectionId, true);
        page.div.append(layer);
      }
    };
    events.on('pagesinit', () => {
      if (!stopped) {
        if (retainPages)
          for (let i = 0; i < viewer.pagesCount; i++) {
            const pageView = viewer.getPageView(i);
            retainedDestroy.set(pageView, pageView.destroy.bind(pageView));
            pageView.destroy = () => {};
          }
        setReady(job.id);
        overlays();
      }
    });
    const revealVisiblePage = () => {
      if (!restored.current || enteredRef.current || !holder.current) return;
      const viewport = holder.current.getBoundingClientRect();
      for (let index = 0; index < viewer.pagesCount; index++) {
        const page = viewer.getPageView(index);
        if (page?.renderingState !== 3) continue;
        const rect = page.div.getBoundingClientRect();
        if (rect.bottom > viewport.top && rect.top < viewport.bottom) {
          enteredRef.current = true;
          setEntered(true);
          return;
        }
      }
    };
    revealReady.current = revealVisiblePage;
    events.on('pagerendered', ({ pageNumber }: { pageNumber: number }) => {
      if (!stopped && activeRef.current) {
        setLoading(false);
        revealVisiblePage();
        overlays(pageNumber - 1);
      }
    });
    events.on('scalechanging', ({ scale }: { scale: number }) => {
      if (activeRef.current) live.current.onZoom(scale);
    });
    events.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: FindState }) => {
      if (activeRef.current) live.current.onFind(matchesCount);
    });
    events.on(
      'updatefindcontrolstate',
      ({ state, matchesCount }: { state: number; matchesCount: FindState }) => {
        if (activeRef.current) live.current.onFind({ ...matchesCount, pending: state === 3 });
      },
    );
    events.on(
      'updateviewarea',
      ({ location }: { location: { pageNumber: number; left: number; top: number } }) => {
        if (stopped || !activeRef.current) return;
        if (live.current.loadingMode === 'smooth') requestPreload(previewPagesThrough(location.pageNumber));
        lastPosition.current = { page: location.pageNumber, left: location.left, top: location.top };
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          if (lastPosition.current) {
            const position = lastPosition.current;
            const logical = reading
              ? booklet!.reading.cells.find((c) => c.page === position.page - 1)
              : undefined;
            const current = props.job.result!.cells[live.current.cell];
            const index =
              logical?.index ??
              (booklet
                ? current?.page === position.page - 1
                  ? current.index
                  : props.job.result!.cells.find((c) => c.page === position.page - 1 && !c.blank)?.index
                : undefined);
            const printed = index === undefined ? undefined : props.job.result!.cells[index];
            live.current.onReading(
              job.id,
              printed
                ? {
                    page: printed.page + 1,
                    left: printed.x + (reading ? position.left : 0),
                    top: 792 - printed.y - (reading ? pageHeight - position.top : 0),
                  }
                : position,
              index,
            );
          }
        }, 120);
        clearTimeout(timer);
        timer = setTimeout(() => {
          overlays();
        }, 250);
      },
    );
    const task = getDocument({ url: `/api/renders/${job.id}/${reading ? 'reading-pdf' : 'pdf'}` });
    void task.promise
      .then((pdf) => {
        if (stopped) return;
        adapterPdf = pdf;
        linkService.setDocument(pdf);
        viewer.setDocument(pdf);
        setAdapter({ viewer, events, find, pdf, generation });
      })
      .catch((e) => {
        if (!stopped) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      stopped = true;
      window.clearTimeout(cueTimer.current);
      window.cancelAnimationFrame(cueFrame.current || 0);
      window.cancelAnimationFrame(revealFrame.current || 0);
      revealReady.current = () => {};
      preloadPages.current = () => {};
      clearTimeout(timer);
      clearTimeout(scrollTimer);
      for (const [pageView, destroy] of retainedDestroy) pageView.destroy = destroy;
      viewer.setDocument(null as unknown as PDFDocumentProxy);
      void task.destroy();
      setAdapter(undefined);
    };
  }, [job.id, props.loadingMode, reading]);
  useEffect(() => {
    if (!adapter || adapter.generation !== viewerGeneration.current || ready !== job.id) return;
    const { viewer } = adapter;
    if (!visible) {
      for (let i = 0; i < viewer.pagesCount; i++) viewer.getPageView(i).reset();
      return;
    }
    viewer.currentScaleValue = props.zoomMode === 'fit' ? 'page-width' : String(props.zoom);
    if (!restored.current) {
      restored.current = true;
      const stored = live.current.initial;
      const physical = props.job.result?.cells[live.current.cell];
      const p =
        resumePosition.current ??
        (reading && stored && physical
          ? {
              page: live.current.cell + 1,
              left: stored.left - physical.x,
              top: pageHeight - (792 - stored.top - physical.y),
            }
          : stored);
      const c = job.result!.cells[live.current.cell];
      if (p)
        viewer.scrollPageIntoView({
          pageNumber: Math.min(job.result!.pages, p.page),
          destArray: [null, { name: 'XYZ' }, p.left, p.top, null],
          allowNegativeOffset: true,
        });
      else if (c)
        viewer.scrollPageIntoView({
          pageNumber: c.page + 1,
          destArray: [null, { name: 'XYZ' }, c.x, pageHeight - c.y, null],
        });
    }
    viewer.update();
    if (props.loadingMode === 'all') preloadPages.current(viewer.pagesCount, true);
    else if (props.loadingMode === 'smooth')
      preloadPages.current(previewPagesThrough(viewer.currentPageNumber), true);
    props.onZoom(viewer.currentScale);
    window.cancelAnimationFrame(revealFrame.current || 0);
    revealFrame.current = window.requestAnimationFrame(() => revealReady.current());
    const resize = new ResizeObserver(() => {
      if (props.zoomMode === 'fit') {
        const p = lastPosition.current;
        viewer.currentScaleValue = 'page-width';
        if (p)
          viewer.scrollPageIntoView({
            pageNumber: p.page,
            destArray: [null, { name: 'XYZ' }, p.left, p.top, null],
            allowNegativeOffset: true,
          });
      }
    });
    if (holder.current) resize.observe(holder.current);
    return () => resize.disconnect();
  }, [adapter, visible, props.zoom, props.zoomMode, props.loadingMode, ready]);
  useEffect(() => {
    if (
      !adapter ||
      adapter.generation !== viewerGeneration.current ||
      ready !== job.id ||
      !visible ||
      jump?.id !== job.id ||
      lastJump.current === jump.serial
    )
      return;
    lastJump.current = jump.serial;
    adapter.viewer.scrollPageIntoView({
      pageNumber: jump.page,
      destArray: [null, { name: 'XYZ' }, jump.x, pageHeight - jump.y, null],
      allowNegativeOffset: true,
    });
    holder.current?.querySelector('.preview-jump-cue')?.remove();
    window.clearTimeout(cueTimer.current);
    window.cancelAnimationFrame(cueFrame.current || 0);
    if (jump.cue) {
      let attempts = 0;
      const showCue = () => {
        const page = adapter.viewer.getPageView(jump!.page - 1);
        const layer = (page?.div as HTMLElement | undefined)?.querySelector<HTMLElement>('.image-overlays');
        if (!layer) {
          if (++attempts < 30) cueFrame.current = window.requestAnimationFrame(showCue);
          return;
        }
        const cue = document.createElement('div');
        cue.className = 'preview-jump-cue';
        cue.dataset.jumpSerial = String(jump!.serial);
        Object.assign(cue.style, {
          left: `${(jump!.x / pageWidth) * 100}%`,
          top: `${(jump!.y / pageHeight) * 100}%`,
          width: `${(jump!.width / pageWidth) * 100}%`,
          height: `${(jump!.height / pageHeight) * 100}%`,
        });
        layer.append(cue);
        cueTimer.current = window.setTimeout(() => cue.remove(), 700);
      };
      showCue();
    }
  }, [adapter, visible, jump, ready]);
  useEffect(() => {
    holder.current
      ?.querySelectorAll<HTMLElement>('.image-hit')
      .forEach((hit) => hit.classList.toggle('selected', hit.dataset.imageBlock === props.selectedImageId));
    holder.current
      ?.querySelectorAll<HTMLElement>('.section-hit')
      .forEach((hit) => hit.classList.toggle('selected', hit.dataset.sectionId === props.selectedSectionId));
  }, [props.selectedImageId, props.selectedSectionId]);
  useEffect(() => {
    if (adapter && visible) {
      if (!props.findOpen) {
        adapter.events.dispatch('findbarclose', { source: holder.current });
        return;
      }
      props.onFind({ current: 0, total: 0, pending: !!props.query });
      adapter.events.dispatch('find', {
        source: holder.current,
        type: '',
        query: props.query,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious: false,
        matchDiacritics: false,
      });
    }
  }, [adapter, props.query, visible, props.findOpen]);
  useEffect(() => {
    if (adapter && visible && props.findOpen && props.findCommand)
      adapter.events.dispatch('find', {
        source: holder.current,
        type: 'again',
        query: props.query,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious: props.findCommand.previous,
        matchDiacritics: false,
      });
  }, [props.findCommand]);
  return (
    <div
      className={`viewer-holder${entered ? ' preview-entered' : ''}`}
      hidden={!visible}
      aria-label={reading ? 'Reading preview' : 'Print preview'}
      aria-busy={loading ? 'true' : 'false'}
      data-render-id={job.id}
    >
      <div className="pdf-viewport" ref={holder}>
        <div className="pdfViewer" ref={pages} />
      </div>
      {loading && (
        <div className="viewer-loading" role="status" aria-label="Loading preview">
          <LoaderCircle size={24} className="spin" aria-hidden="true" />
        </div>
      )}
      {error && (
        <p className="viewer-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
