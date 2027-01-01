import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  activeJob,
  newRichFeatures,
  initialSections,
  resolveArtwork,
  imageOrderToken,
  orderedContent,
  sourceLocation,
  cellAtLocation,
  type SourceLocation,
  effectiveSettings,
  settingsSchema,
  defaultSettings,
  type BookDocument,
  type Metadata,
  type Mode,
  type RenderJob,
  type RenderSettings,
  type LibraryDocument,
} from '@microbook/core';
import { usePreferences, type ReadingPosition, type SidebarTab } from './store';
import { useOutput, type OutputAction } from './useOutput';
import { api, post, downloadPdf, type DocumentDetail } from './api';
import { imageLocations } from './imageLocations';

const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
export function useWorkspace() {
  const prefs = usePreferences();
  const input = useRef<HTMLInputElement>(null);
  const [doc, setDoc] = useState<BookDocument>();
  const documentRef = useRef(doc);
  documentRef.current = doc;
  const [mobileOpen, setMobileOpen] = useState(false);
  const imagesOpen = prefs.sidebarTab === 'contents';
  const setImagesOpen = (open: boolean) => {
    if (open) {
      prefs.patch({ sidebarTab: 'contents', sidebarOpen: true });
      if (matchMedia('(max-width:959px)').matches) setMobileOpen(true);
    }
  };
  const [kept, setKept] = useState<RenderJob>();
  const [keptCell, setKeptCell] = useState(0);
  const [jump, setJump] = useState<{
    id: string;
    page: number;
    x: number;
    y: number;
    width: number;
    height: number;
    serial: number;
    cue: boolean;
  }>();
  const output = useOutput();
  const outputRef = useRef(output);
  outputRef.current = output;
  const imageButton = useRef<HTMLButtonElement>(null);
  const [previews, setPreviews] = useState<Partial<Record<Mode, RenderJob>>>({});
  const [job, setJob] = useState<RenderJob>();
  const [busy, setBusy] = useState(false);
  const [activity, setActivity] = useState('');
  const [error, setError] = useState('');
  const [applyError, setApplyError] = useState(false);
  const [applySuccessSerial, setApplySuccessSerial] = useState(0);
  const [library, setLibrary] = useState<LibraryDocument[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryError, setLibraryError] = useState('');
  const libraryRequest = useRef<AbortController | undefined>(undefined);
  const [dragging, setDragging] = useState(false);
  const [selectedSectionId, setSelectedSectionId] = useState<string>();
  const [selectedSectionCell, setSelectedSectionCell] = useState<number>();
  const [actualZoom, setActualZoom] = useState(1);
  const generation = useRef(0);
  const jumpSerial = useRef(0);
  const successSequence = useRef(0);
  const successTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const exportNext = useRef<{ id: string; action: OutputAction } | undefined>(undefined);
  const location = useRef<SourceLocation>({ cell: 0 });
  const currentJob = useRef<string | undefined>(undefined);
  const docPrefs = doc ? prefs.documents[doc.id] : undefined;
  const mode = kept?.settings.mode || docPrefs?.mode || 'book';
  const currentPreview = previews[mode];
  const preview = kept || currentPreview;
  const draft = docPrefs?.drafts[mode] || prefs.settings[mode];
  const metadata = kept?.metadata || docPrefs?.metadata || doc?.metadata;
  const arranged = useMemo(
    () => (doc ? resolveArtwork(doc, kept ? settingsSchema.parse(kept.settings) : draft) : draft),
    [doc, kept, draft],
  );
  type Snapshot = { settings: RenderSettings; metadata: Metadata; manualFields?: string[] };
  const scope = [doc?.id, mode, doc?.contentRevision].join('/');
  const [stack, setStack] = useState<{ scope: string; past: Snapshot[]; future: Snapshot[] }>({
    scope,
    past: [],
    future: [],
  });
  const { past, future } = stack.scope === scope ? stack : { past: [], future: [] };
  const snapshot = (): Snapshot => ({
    settings: draft,
    metadata: metadata!,
    manualFields: docPrefs?.manualFields,
  });
  const remember = () => {
    if (doc && metadata && !kept) setStack({ scope, past: [...past.slice(-39), snapshot()], future: [] });
  };
  function moveHistory(forward: boolean) {
    const next = (forward ? future : past).at(-1);
    if (!next || !doc || kept || !metadata) return;
    setStack({
      scope,
      past: forward ? [...past, snapshot()] : past.slice(0, -1),
      future: forward ? future.slice(0, -1) : [...future, snapshot()],
    });
    prefs.edit(doc.id, next.settings);
    prefs.document(doc.id, { metadata: next.metadata, manualFields: next.manualFields });
    setError('');
  }
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        !doc ||
        kept ||
        e.defaultPrevented ||
        (!e.metaKey && !e.ctrlKey) ||
        e.altKey ||
        (e.target as HTMLElement)?.closest?.('input,textarea,[contenteditable="true"],[role="textbox"]') ||
        document.querySelector('[role="dialog"]:not(.tools-drawer),.folding-simulator')
      )
        return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      moveHistory(e.shiftKey || key === 'y');
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  });
  const cell = Math.min(
    kept ? keptCell : (docPrefs?.cells?.[mode] ?? docPrefs?.cell ?? 0),
    (preview?.result?.cells.length || 1) - 1,
  );
  const dirty =
    !!doc &&
    !kept &&
    (!preview ||
      preview.proofOnly ||
      (doc.contentRevision || 0) !== (preview.contentRevision || 0) ||
      !equal(effectiveSettings(draft), effectiveSettings(preview.settings)) ||
      !equal(metadata, preview.metadata));
  const availableFingerprint = (doc as DocumentDetail | undefined)?.rendererFingerprint;
  const updateAvailable =
    !!preview && !kept && !!availableFingerprint && !equal(preview.result?.fingerprint, availableFingerprint);
  const active = activeJob(job);
  const other = preview && doc?.renderStats?.[preview.settings.mode === 'book' ? 'classic' : 'book'];
  const difference = other && preview?.result ? preview.result.pages - other.pages : undefined;
  const allImageEntries = useMemo(
    () => (doc ? imageLocations(doc, preview?.result, kept?.settings || draft, true) : []),
    [doc, preview, draft, kept],
  );
  const imageEntries = useMemo(
    () =>
      allImageEntries.filter(
        ({ heading, block }) => !heading || (kept?.settings || draft).imageTreatments?.[block.id],
      ),
    [allImageEntries, kept, draft],
  );
  const imageLookup = useMemo(() => {
    const positions = new Map(imageEntries.map((entry, i) => [entry.block.id, i]));
    const entries = new Map(allImageEntries.map((entry) => [entry.block.id, entry]));
    return { positions, entries };
  }, [allImageEntries, imageEntries]);
  const selectImage = (id: string) => {
    setSelectedSectionId(undefined);
    setSelectedSectionCell(undefined);
    if (doc) prefs.document(doc.id, { selectedImageId: id });
  };
  const jumpImage = (id: string) => {
    if (!doc) return;
    setSelectedSectionId(undefined);
    setSelectedSectionCell(undefined);
    const entry = allImageEntries.find((i) => i.block.id === id);
    const target = entry?.cell || entry?.context;
    if (target) goTo(target.index, entry?.region);
    prefs.document(doc.id, {
      selectedImageId: id,
      ...(!kept ? { sourceBlock: id } : {}),
    });
  };
  const jumpSection = (id: string, index?: number) => {
    if (!doc) return;
    setSelectedSectionId(id);
    setSelectedSectionCell(index);
    prefs.document(doc.id, { selectedImageId: undefined });
    const region = preview?.result?.sectionRegions?.find((item) => item.sectionId === id);
    if (index !== undefined) goTo(index, region);
  };
  useEffect(() => {
    setSelectedSectionId(undefined);
    setSelectedSectionCell(undefined);
  }, [doc?.id]);
  const openImages = (id?: string) => {
    if (!doc) return;
    if (id) selectImage(id);
    else if (!allImageEntries.some((i) => i.block.id === docPrefs?.selectedImageId)) {
      const initial =
        imageEntries.find((i) => i.cell?.page === preview?.result?.cells[cell]?.page) ||
        imageEntries[0] ||
        allImageEntries[0];
      if (initial) prefs.document(doc.id, { selectedImageId: initial.block.id });
    }
    setImagesOpen(true);
  };
  function goTo(
    index: number,
    region?: { page: number; x: number; y: number; width?: number; height?: number },
  ) {
    const target = preview?.result?.cells[index];
    if (!target || !preview) return;
    if (kept) setKeptCell(index);
    else if (doc)
      prefs.document(doc.id, {
        cell: index,
        cells: { ...docPrefs?.cells, [mode]: index },
        sourceBlock: target.blockIds[0],
        reading: {
          ...docPrefs?.reading,
          [mode]: {
            page: (region?.page ?? target.page) + 1,
            left: region?.x ?? target.x,
            top: 792 - (region?.y ?? target.y),
          },
        },
      });
    setJump({
      id: preview.id,
      page: (region?.page ?? target.page) + 1,
      x: region?.x ?? target.x,
      y: region?.y ?? target.y,
      width: region?.width ?? target.width,
      height: region?.height ?? target.height,
      serial: ++jumpSerial.current,
      cue: true,
    });
    setMobileOpen(false);
  }
  const selectCell = (index: number) => goTo(index);
  const onReading = (id: string, position: ReadingPosition, cellIndex?: number) => {
    if (preview?.id !== id || !doc) return;
    const cell =
      (cellIndex === undefined ? undefined : preview.result?.cells[cellIndex]) ||
      preview.result?.cells.find(
        (c) =>
          c.page === position.page - 1 &&
          position.left >= c.x &&
          position.left < c.x + c.width &&
          792 - position.top >= c.y &&
          792 - position.top < c.y + c.height,
      ) ||
      preview.result?.cells.find((c) => c.page === position.page - 1);
    if (kept) {
      if (cell) setKeptCell(cell.index);
      return;
    }
    prefs.document(doc.id, {
      reading: { ...docPrefs?.reading, [mode]: position },
      ...(cell ? { cells: { ...docPrefs?.cells, [mode]: cell.index }, cell: cell.index } : {}),
    });
  };
  const accept = useCallback(async (next: RenderJob, sequence: number) => {
    if (generation.current !== sequence || currentJob.current !== next.id || !next.result) return;
    const state = usePreferences.getState();
    const stored = state.documents[next.documentId];
    const nextMode = next.settings.mode;
    const previousId = stored?.previewIds?.[nextMode];
    const selected =
      documentRef.current?.id === next.documentId && stored?.selectedImageId === location.current.block
        ? imageLocations(documentRef.current, next.result, next.settings, true).find(
            (i) => i.block.id === stored.selectedImageId,
          )
        : undefined;
    const target =
      (selected?.cell || selected?.context)?.index ?? cellAtLocation(next.result.cells, location.current);
    const targetCell = next.result.cells[target];
    state.document(next.documentId, {
      reading: {
        ...stored?.reading,
        [nextMode]: targetCell
          ? {
              page: targetCell.page + 1,
              left: selected?.region?.x ?? targetCell.x,
              top: 792 - (selected?.region?.y ?? targetCell.y),
            }
          : undefined,
      },
      previewIds: { ...stored?.previewIds, [nextMode]: next.id },
      cells: { ...stored?.cells, [nextMode]: target },
      pendingId: undefined,
      ...(stored?.mode === nextMode ? { previewId: next.id, cell: target } : {}),
    });
    setPreviews((previews) => ({ ...previews, [nextMode]: next }));
    if (targetCell)
      setJump({
        id: next.id,
        page: targetCell.page + 1,
        x: selected?.region?.x ?? targetCell.x,
        y: selected?.region?.y ?? targetCell.y,
        width: selected?.region?.width ?? targetCell.width,
        height: selected?.region?.height ?? targetCell.height,
        serial: ++jumpSerial.current,
        cue: false,
      });
    if (successSequence.current === sequence) {
      successSequence.current = 0;
      setApplySuccessSerial((serial) => serial + 1);
      clearTimeout(successTimer.current);
      successTimer.current = setTimeout(() => setApplySuccessSerial(0), 900);
    }
    setJob(undefined);
    currentJob.current = undefined;
    setError('');
    setDoc((document) =>
      document?.id === next.documentId
        ? {
            ...document,
            lastRenderId: next.id,
            lastRenderIds: { ...document.lastRenderIds, [nextMode]: next.id },
            renderStats: {
              ...document.renderStats,
              [next.settings.mode]: {
                settings: next.settings,
                metadata: next.metadata,
                pages: next.result!.pages,
                sheets: next.result!.sheets,
                cells: next.result!.cells.length,
              },
            },
          }
        : document,
    );
    if (previousId && previousId !== next.id) void post(`/api/renders/${previousId}/release`).catch(() => {});
    if (exportNext.current?.id === next.id && stored?.mode === nextMode) {
      const action = exportNext.current.action;
      exportNext.current = undefined;
      try {
        await outputRef.current.perform(next, action);
      } catch (error) {
        setError(message(error));
      }
    }
  }, []);
  const apply = useCallback(
    async (
      document: BookDocument,
      settings: RenderSettings,
      meta: Metadata,
      shouldExport?: OutputAction,
      showSuccess = false,
    ) => {
      outputRef.current.cancel();
      const sequence = ++generation.current;
      successSequence.current = showSuccess ? sequence : 0;
      clearTimeout(successTimer.current);
      setApplySuccessSerial(0);
      setError('');
      setApplyError(false);
      setBusy(true);
      setActivity('Submitting render');
      exportNext.current = undefined;
      location.current =
        previews[settings.mode]?.documentId === document.id
          ? sourceLocation(
              previews[settings.mode]?.result?.cells[
                usePreferences.getState().documents[document.id]?.cells?.[settings.mode] ?? cell
              ],
              settings.mode === mode
                ? usePreferences.getState().documents[document.id]?.sourceBlock
                : undefined,
            )
          : sourceLocation(preview?.documentId === document.id ? preview.result?.cells[cell] : undefined);
      try {
        if (!equal(meta, document.metadata)) {
          const updated = await api<Pick<BookDocument, 'metadata'>>(`/api/documents/${document.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ metadata: meta }),
          });
          if (generation.current !== sequence) return;
          setDoc({ ...document, metadata: updated.metadata });
        }
        const next = await post<RenderJob>(`/api/documents/${document.id}/renders`, {
          settings: structuredClone(settings),
        });
        if (generation.current !== sequence) return;
        currentJob.current = next.id;
        if (shouldExport) exportNext.current = { id: next.id, action: shouldExport };
        usePreferences.getState().document(document.id, { pendingId: next.id });
        setJob(next);
        if (next.status === 'completed') await accept(next, sequence);
      } catch (error) {
        if (generation.current === sequence) {
          if (successSequence.current === sequence) successSequence.current = 0;
          setError(message(error));
          setApplyError(true);
        }
      } finally {
        if (generation.current === sequence) {
          setBusy(false);
          setActivity('');
        }
      }
    },
    [accept, previews, preview, cell, mode, imagesOpen],
  );
  async function openDocument(
    id: string,
    savedId?: string,
    preferredMode?: Mode,
    showLayout = false,
    focus?: number,
  ) {
    clearTimeout(successTimer.current);
    setApplySuccessSerial(0);
    output.cancel();
    setKept(undefined);
    setMobileOpen(false);
    const sequence = ++generation.current;
    currentJob.current = undefined;
    exportNext.current = undefined;
    setBusy(true);
    setActivity('Opening book');
    setError('');
    setJob(undefined);
    setPreviews({});
    try {
      const local = usePreferences.getState().documents[id];
      const requested = [
        savedId,
        local?.pendingId,
        local?.previewId,
        ...Object.values(local?.previewIds || {}),
      ]
        .filter((id) => id && /^[\w-]{1,100}$/.test(id))
        .join(',');
      const document = await api<DocumentDetail>(`/api/documents/${id}`, {
        headers: { 'X-Microbook-Renders': requested },
      });
      if (generation.current !== sequence) return;
      setDoc(document);
      const state = usePreferences.getState();
      const stored = state.documents[id];
      const keptId = savedId;
      const saved = document.renders.find((r) => r.id === keptId && r.status === 'completed');
      if (savedId && !saved) setError('This proof is unavailable. Opening the current book.');
      setKept(saved);
      const at = focus === undefined ? undefined : saved?.result?.cells[focus];
      setKeptCell(at?.index || 0);
      if (saved && at)
        setJump({
          id: saved.id,
          page: at.page + 1,
          x: at.x,
          y: at.y,
          width: at.width,
          height: at.height,
          serial: ++jumpSerial.current,
          cue: true,
        });
      const available: Partial<Record<Mode, RenderJob>> = {};
      for (const target of ['classic', 'book'] as const) {
        const completed = document.renders
          .filter((r) => !r.proofOnly && r.settings.mode === target && r.status === 'completed' && r.result)
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        available[target] =
          completed.find((r) => r.id === stored?.previewIds?.[target]) ||
          completed.find((r) => r.id === stored?.previewId) ||
          completed.find((r) => r.id === document.lastRenderIds?.[target]) ||
          completed[0];
      }
      const mode =
        document.format === 'pdf'
          ? 'book'
          : preferredMode ||
            stored?.mode ||
            (document.lastRenderId &&
              document.renders.find((render) => render.id === document.lastRenderId)?.settings.mode) ||
            state.explicitMode ||
            (document.format === 'txt' ? 'classic' : 'book');
      const completed = available[mode];
      const drafts = { ...stored?.drafts };
      for (const target of ['classic', 'book'] as const)
        drafts[target] = settingsSchema.parse(
          drafts[target] ||
            available[target]?.settings ||
            (target === 'book'
              ? {
                  ...state.settings.book,
                  rich: newRichFeatures(),
                  selectedSections: initialSections(document),
                  studio:
                    document.format === 'pdf'
                      ? defaultSettings().studio
                      : { ...state.settings.book.studio, targetSheets: 0 },
                }
              : state.settings[target]),
        );
      state.document(id, {
        mode,
        drafts,
        metadata: stored?.metadata || document.metadata,
        openedAt: Date.now(),
        keptId: saved?.id,
        previewId: completed?.id,
        previewIds: { classic: available.classic?.id, book: available.book?.id },
        cells: { ...stored?.cells, [mode]: stored?.cells?.[mode] ?? stored?.cell ?? 0 },
      });
      state.patch({ lastDocumentId: id, ...(showLayout ? { sidebarTab: 'layout', sidebarOpen: true } : {}) });
      setPreviews(available);
      const pending = !savedId && document.renders.find((r) => r.id === stored?.pendingId);
      if (pending) {
        currentJob.current = pending.id;
        setJob(pending);
        location.current = sourceLocation(
          available[pending.settings.mode]?.result?.cells[
            stored?.cells?.[pending.settings.mode] ?? stored?.cell ?? 0
          ],
          pending.settings.mode === mode ? stored?.sourceBlock : undefined,
        );
        if (pending.status === 'completed') await accept(pending, sequence);
      } else if (!completed && !saved) {
        setBusy(false);
        await apply(
          document,
          usePreferences.getState().documents[id].drafts[mode] || state.settings[mode],
          document.metadata,
        );
      }
    } catch (error) {
      if (generation.current === sequence) setError(message(error));
    } finally {
      if (generation.current === sequence) {
        setBusy(false);
        setActivity('');
      }
    }
  }
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const target = params.get('book');
    if (target && /^[\w-]{1,100}$/.test(target)) {
      const render = params.get('render') || undefined;
      const focus = params.get('index');
      void openDocument(
        target,
        render,
        undefined,
        true,
        focus && /^\d+$/.test(focus) ? Number(focus) : undefined,
      );
      window.history.replaceState(null, '', window.location.pathname);
      return;
    }
    const id = usePreferences.getState().lastDocumentId;
    if (id) void openDocument(id, usePreferences.getState().documents[id]?.keptId);
  }, []);
  useEffect(() => () => clearTimeout(successTimer.current), []);
  useEffect(() => {
    if (!job || !activeJob(job)) return;
    const sequence = generation.current;
    const id = job.id;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      try {
        const next = await api<RenderJob>(`/api/renders/${id}`);
        if (stopped || generation.current !== sequence || currentJob.current !== id) return;
        setJob(next);
        if (next.status === 'completed') {
          await accept(next, sequence);
          return;
        }
        if (!activeJob(next)) {
          exportNext.current = undefined;
          usePreferences.getState().document(next.documentId, { pendingId: next.id });
          return;
        }
        setError('');
      } catch (error) {
        if (!stopped) setError(message(error));
      }
      if (!stopped) timer = setTimeout(poll, 350);
    };
    timer = setTimeout(poll, 140);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [job?.id, job?.status, accept]);
  useEffect(() => {
    const renew = () =>
      [...Object.values(previews), kept, output.fallback].forEach((preview) => {
        if (preview) void post(`/api/renders/${preview.id}/lease`).catch(() => {});
      });
    renew();
    const interval = setInterval(renew, 120_000);
    return () => clearInterval(interval);
  }, [previews, kept, output.fallback]);
  async function importFile(file?: File) {
    if (!file) return;
    clearTimeout(successTimer.current);
    setApplySuccessSerial(0);
    output.cancel();
    exportNext.current = undefined;
    const sequence = ++generation.current;
    currentJob.current = undefined;
    setBusy(true);
    setActivity('Importing book');
    setError('');
    setJob(undefined);
    try {
      const data = new FormData();
      data.append('file', file);
      const document = await api<BookDocument>('/api/documents', {
        method: 'POST',
        body: data,
      });
      if (generation.current !== sequence) return;
      setKept(undefined);
      setDoc(document);
      setPreviews({});
      const state = usePreferences.getState();
      const mode =
        document.format === 'pdf'
          ? 'book'
          : state.explicitMode || (document.format === 'txt' ? 'classic' : 'book');
      const bookSettings = {
        ...state.settings.book,
        studio:
          document.format === 'pdf'
            ? defaultSettings().studio
            : { ...state.settings.book.studio, targetSheets: 0 },
        ...(document.format === 'pdf'
          ? {
              printFormat: 'folded-sheet' as const,
              selectedSections: null,
              sectionOrder: [],
              pdf: defaultSettings('book').pdf,
            }
          : {}),
        selectedSections: initialSections(document),
        rich: newRichFeatures(),
        imageOutput: { mode: 'laser' as const, strength: 'gentle' as const },
        imageOutputOverrides: {},
        imageRotations: {},
      };
      const initialSettings = mode === 'book' ? bookSettings : state.settings[mode];
      state.document(document.id, {
        mode,
        drafts: { book: bookSettings, [mode]: initialSettings },
        metadata: document.metadata,
        cell: 0,
      });
      state.patch({ lastDocumentId: document.id, sidebarTab: 'layout' });
      setMobileOpen(false);
      await apply(document, initialSettings, document.metadata);
    } catch (error) {
      if (generation.current === sequence) setError(message(error));
    } finally {
      if (generation.current === sequence) {
        setBusy(false);
        setActivity('');
      }
      if (input.current) input.current.value = '';
    }
  }
  async function importSettings(file?: File) {
    if (!file) return;
    if (!doc || !metadata) {
      setError('Open a book before importing settings.');
      return;
    }
    if (file.size > 1024 * 1024) {
      setError('Settings JSON must be smaller than 1 MB.');
      return;
    }
    try {
      const parsed = settingsSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) throw Error('Choose a MicroBook settings JSON file.');
      const sectionIds = new Set(doc.sections.map((section) => section.id));
      const imageIds = new Set(doc.blocks.filter((block) => block.kind === 'image').map((block) => block.id));
      const validImages = <T>(values: Record<string, T>) =>
        Object.fromEntries(Object.entries(values).filter(([id]) => imageIds.has(id)));
      const selectedSections = parsed.data.selectedSections?.filter((id) => sectionIds.has(id));
      const imported: RenderSettings = {
        ...parsed.data,
        ...(doc.format === 'pdf' ? { mode: 'book' as const } : {}),
        selectedSections: selectedSections?.length ? selectedSections : null,
        sectionOrder: parsed.data.sectionOrder.filter((id) => sectionIds.has(id)),
        excludedImageIds: parsed.data.excludedImageIds.filter((id) => imageIds.has(id)),
        imageCellSpans: validImages(parsed.data.imageCellSpans),
        imageTreatments: validImages(parsed.data.imageTreatments),
        imageOutputOverrides: validImages(parsed.data.imageOutputOverrides),
        imageRotations: validImages(parsed.data.imageRotations),
      };
      output.cancel();
      setKept(undefined);
      exportNext.current = undefined;
      prefs.patch({ explicitMode: imported.mode, sidebarTab: 'layout' });
      remember();
      prefs.edit(doc.id, imported);
      prefs.document(doc.id, { mode: imported.mode, keptId: undefined });
      await apply(doc, imported, metadata);
    } catch (error) {
      setError(error instanceof SyntaxError ? 'Choose a valid JSON file.' : message(error));
    }
  }
  async function applyDocumentChange(updated: BookDocument, addedSectionId?: string, addedImageId?: string) {
    const selectedSections = addedSectionId
      ? draft.selectedSections
        ? [...new Set([...draft.selectedSections, addedSectionId])]
        : null
      : draft.selectedSections;
    const sectionOrder =
      addedSectionId && draft.sectionOrder.length
        ? [...draft.sectionOrder.filter((id) => id !== addedSectionId), addedSectionId]
        : draft.sectionOrder;
    const next = settingsSchema.parse({ ...draft, selectedSections, sectionOrder });
    setKept(undefined);
    setDoc(updated);
    prefs.edit(updated.id, next);
    prefs.document(updated.id, {
      keptId: undefined,
      ...(addedImageId ? { selectedImageId: addedImageId } : {}),
    });
    if (addedImageId) prefs.patch({ sidebarTab: 'contents' });
    if (addedSectionId && !addedImageId) prefs.patch({ sidebarTab: 'contents' });
    await apply(updated, next, metadata || updated.metadata);
  }
  function stageAddedContent(
    updated: BookDocument,
    addedSectionId: string | undefined,
    addedImageId: string | undefined,
    position: number,
  ) {
    const selectedSections = addedSectionId
      ? draft.selectedSections
        ? [...new Set([...draft.selectedSections, addedSectionId])]
        : null
      : draft.selectedSections;
    const sectionOrder = orderedContent(updated, draft.sectionOrder)
      .map((item) => (item.kind === 'section' ? item.id : imageOrderToken(item.id)))
      .filter((id) => id !== addedSectionId);
    if (addedSectionId) {
      const target = Math.max(1, Math.min(Math.trunc(position) || 1, sectionOrder.length + 1));
      sectionOrder.splice(target - 1, 0, addedSectionId);
    }
    const next = settingsSchema.parse({ ...draft, selectedSections, sectionOrder });
    setKept(undefined);
    setDoc(updated);
    prefs.edit(updated.id, next);
    prefs.document(updated.id, {
      keptId: undefined,
      ...(addedImageId ? { selectedImageId: addedImageId } : {}),
    });
    prefs.patch({ sidebarTab: 'contents' });
  }
  async function addText(
    title: string,
    markdown: string,
    position: number,
    headingStyle: 'none' | 'compact' | 'chapter' | 'part',
  ) {
    if (!doc || kept) return;
    setError('');
    try {
      const before = new Set(doc.sections.map((section) => section.id));
      const updated = await api<BookDocument>(`/api/documents/${doc.id}/text`, {
        method: 'POST',
        body: JSON.stringify({ title, markdown, headingStyle }),
      });
      const section = updated.sections.find((entry) => !before.has(entry.id));
      stageAddedContent(updated, section?.id, undefined, position);
    } catch (error) {
      setError(message(error));
      throw error;
    }
  }
  async function addImage(file: File, title: string, alt: string, position: number) {
    if (!doc || kept) return;
    setError('');
    try {
      const beforeSections = new Set(doc.sections.map((section) => section.id));
      const beforeBlocks = new Set(doc.blocks.map((block) => block.id));
      const body = new FormData();
      body.append('file', file);
      body.append('title', title);
      body.append('alt', alt);
      const updated = await api<BookDocument>(`/api/documents/${doc.id}/images`, {
        method: 'POST',
        body,
      });
      const section = updated.sections.find((entry) => !beforeSections.has(entry.id));
      const block = updated.blocks.find((entry) => !beforeBlocks.has(entry.id) && entry.kind === 'image');
      stageAddedContent(updated, section?.id, block?.id, position);
    } catch (error) {
      setError(message(error));
      throw error;
    }
  }
  async function replaceDocumentImage(blockId: string, file: File, alt: string) {
    if (!doc || kept) return;
    setError('');
    try {
      const body = new FormData();
      body.append('file', file);
      body.append('alt', alt);
      const updated = await api<BookDocument>(
        `/api/documents/${doc.id}/images/${encodeURIComponent(blockId)}`,
        {
          method: 'PUT',
          body,
        },
      );
      await applyDocumentChange(updated, undefined, blockId);
    } catch (error) {
      setError(message(error));
      throw error;
    }
  }
  async function restoreDocumentImage(blockId: string) {
    if (!doc || kept) return;
    setError('');
    try {
      const updated = await api<BookDocument>(
        `/api/documents/${doc.id}/images/${encodeURIComponent(blockId)}`,
        { method: 'DELETE' },
      );
      await applyDocumentChange(updated, undefined, blockId);
    } catch (error) {
      setError(message(error));
      throw error;
    }
  }
  const edit = (value: Partial<RenderSettings>) => {
    if (!doc || kept) return;
    const next = settingsSchema.safeParse({ ...draft, ...value });
    if (!next.success) {
      setError(next.error.issues[0].message);
      return;
    }
    if (equal(next.data, draft)) return;
    remember();
    prefs.edit(doc.id, next.data);
  };
  const editMetadata = (next: Metadata, field?: string) => {
    if (!doc || kept || equal(next, metadata)) return;
    remember();
    prefs.document(doc.id, {
      metadata: next,
      manualFields: field ? [...new Set([...(docPrefs?.manualFields || []), field])] : docPrefs?.manualFields,
    });
  };
  const switchMode = (mode: Mode) => {
    if (doc?.format === 'pdf') return;
    if (
      !doc ||
      (mode === docPrefs?.mode && !kept) ||
      busy ||
      (active && !previews[mode] && job?.settings.mode !== mode)
    )
      return;
    setKept(undefined);
    output.cancel();
    exportNext.current = undefined;
    const cached = previews[mode];
    prefs.patch({ explicitMode: mode });
    prefs.document(doc.id, {
      mode,
      keptId: undefined,
      previewId: cached?.id,
      cell: docPrefs?.cells?.[mode] || 0,
      sourceBlock: undefined,
    });
    // Draft edits stay unapplied. Generate only when this mode has no preview yet.
    if (!cached && !active && metadata)
      void apply(doc, docPrefs?.drafts[mode] || prefs.settings[mode], metadata);
  };
  async function cancel() {
    if (!job) return;
    ++generation.current;
    output.cancel();
    currentJob.current = undefined;
    exportNext.current = undefined;
    try {
      const next = await post<RenderJob>(`/api/renders/${job.id}/cancel`);
      setJob(next);
      prefs.document(job.documentId, { pendingId: undefined });
    } catch (error) {
      setError(message(error));
    }
  }
  async function showLibrary() {
    libraryRequest.current?.abort();
    const controller = new AbortController();
    libraryRequest.current = controller;
    setLibraryLoading(true);
    setLibraryError('');
    try {
      const items = await api<LibraryDocument[]>('/api/documents', { signal: controller.signal });
      if (!controller.signal.aborted) setLibrary(items);
    } catch (error) {
      if (!controller.signal.aborted) setLibraryError(message(error));
    } finally {
      if (!controller.signal.aborted) setLibraryLoading(false);
    }
  }
  async function removeDocument(id: string) {
    try {
      await api(`/api/documents/${id}`, { method: 'DELETE' });
      setLibrary((items) => items.filter((d) => d.id !== id));
      if (doc?.id === id) {
        ++generation.current;
        currentJob.current = undefined;
        exportNext.current = undefined;
        output.cancel();
        setKept(undefined);
        setDoc(undefined);
        setPreviews({});
        setJob(undefined);
        prefs.patch({ lastDocumentId: undefined });
      }
    } catch (error) {
      setError(message(error));
    }
  }
  const doOutput = async (action: OutputAction) => {
    if (!doc || !metadata || !preview) return;
    if (dirty) await apply(doc, draft, metadata, action);
    else
      try {
        await output.perform(preview, action);
      } catch (e) {
        setError(message(e));
      }
  };
  const returnCurrent = () => {
    output.cancel();
    setKept(undefined);
    if (doc) {
      prefs.document(doc.id, { keptId: undefined });
      if (!previews[docPrefs?.mode || 'book']) void openDocument(doc.id, undefined, docPrefs?.mode, true);
    }
  };
  const useKeptSettings = () => {
    if (!doc || !kept) return;
    const snapshot = kept;
    output.cancel();
    setKept(undefined);
    // With an imported proof there may be no previous working PDF. Keep it
    // visible as a draft until Apply explicitly adopts it.
    if (!previews[snapshot.settings.mode]) setPreviews((p) => ({ ...p, [snapshot.settings.mode]: snapshot }));
    prefs.edit(doc.id, settingsSchema.parse(snapshot.settings));
    prefs.document(doc.id, { keptId: undefined, metadata: snapshot.metadata, mode: snapshot.settings.mode });
    prefs.patch({ sidebarTab: 'layout' });
  };
  const revert = () => {
    if (!doc || !currentPreview) return;
    remember();
    prefs.edit(doc.id, settingsSchema.parse(currentPreview.settings));
    prefs.document(doc.id, { metadata: currentPreview.metadata });
    setError('');
    setJob(undefined);
    prefs.document(doc.id, { pendingId: undefined });
  };
  const updateVersion = async (id: string, change: { saved?: boolean; label?: string }) => {
    try {
      const updated = await api<RenderJob>(`/api/renders/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(change),
      });
      setPreviews((p) =>
        Object.fromEntries(Object.entries(p).map(([m, r]) => [m, r?.id === id ? updated : r])),
      );
      setKept((k) => (k?.id === id ? updated : k));
      await showLibrary();
    } catch (e) {
      setError(message(e));
    }
  };
  const downloadVersion = async (id: string) => {
    try {
      const render = await api<RenderJob>(`/api/renders/${id}`);
      await downloadPdf(render);
    } catch (error) {
      setError(message(error));
    }
  };
  const setTab = (tab: SidebarTab) => {
    prefs.patch({ sidebarTab: tab, sidebarOpen: true });
  };
  useEffect(() => {
    if (!usePreferences.getState().lastDocumentId) {
      prefs.patch({ sidebarTab: 'books' });
    }
  }, []);
  return {
    prefs,
    input,
    doc,
    docPrefs,
    mode,
    preview,
    previews,
    kept,
    cell,
    draft,
    arranged,
    editMetadata,
    undo: past.length ? () => moveHistory(false) : undefined,
    redo: future.length ? () => moveHistory(true) : undefined,
    metadata,
    dirty,
    updateAvailable,
    busy,
    active,
    activity,
    job,
    error,
    setError,
    applyError,
    applySuccessSerial,
    imageEntries,
    allImageEntries,
    imageLookup,
    jump,
    goTo,
    onReading,
    selectCell,
    openImages,
    selectImage,
    jumpImage,
    selectedSectionId,
    selectedSectionCell,
    jumpSection,
    mobileOpen,
    setMobileOpen,
    imageButton,
    setTab,
    actualZoom,
    setActualZoom,
    dragging,
    setDragging,
    importFile,
    importSettings,
    addText,
    addImage,
    replaceDocumentImage,
    restoreDocumentImage,
    apply,
    cancel,
    edit,
    switchMode,
    revert,
    library,
    libraryLoading,
    libraryError,
    showLibrary,
    removeDocument,
    openDocument,
    doOutput,
    returnCurrent,
    useKeptSettings,
    updateVersion,
    downloadVersion,
    output,
    difference,
  };
}
