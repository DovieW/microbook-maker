import { useMemo, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { CheckCircle2, ChevronLeft, ChevronRight, CircleAlert, MessageSquarePlus, X } from 'lucide-react';
import { previewRegion, printProof, type RenderJob, type FeedbackInput } from '@microbook/core';
import { Dropdown, IconButton } from './ui';
import type { Workspace } from './LayoutControls';
import { api } from './api';
import { ArtworkGallery } from './ArtworkGallery';

type Proof = NonNullable<ReturnType<typeof printProof>>;
type Adjustment = NonNullable<Proof['findings'][number]['suggestion']>['settings'];
function downloadJson(name: string, value: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([value], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
type Jump = (index: number) => void;
const hosted = import.meta.env.VITE_HOSTED === '1';

function PrintNote({ id, sheet }: { id: string; sheet: number }) {
  const [category, setCategory] = useState<FeedbackInput['category']>('layout');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const retry = useRef({ value: '', id: '' });
  async function submit() {
    if (busy) return;
    const body = JSON.stringify({ renderId: id, sheet, category, message: message.trim() });
    if (body !== retry.current.value)
      retry.current = { value: body, id: crypto.getRandomValues(new Uint32Array(4)).join('-') };
    setBusy(true);
    setError('');
    try {
      if (hosted) {
        downloadJson('microbook-print-note.json', body);
        setSaved('Note downloaded');
      } else {
        const response = await api<{ id: string }>('/api/v1/feedback', {
          method: 'POST',
          body,
          headers: { 'Idempotency-Key': retry.current.id },
        });
        setSaved('Feedback saved in this library · ' + response.id.slice(0, 8));
      }
      setMessage('');
      retry.current.value = '';
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="print-note">
      <summary>
        <MessageSquarePlus size={16} /> Give feedback on sheet {sheet}
      </summary>
      <form
        className="studio-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label>
          Topic
          <Dropdown
            label="Feedback topic"
            value={category}
            options={[
              ['layout', 'Layout'],
              ['images', 'Images'],
              ['speed', 'Speed'],
              ['workflow', 'Workflow'],
              ['feature', 'Feature request'],
              ['other', 'Other'],
            ]}
            onChange={(value) => setCategory(value as FeedbackInput['category'])}
          />
        </label>
        <label>
          What happened?
          <textarea
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setSaved('');
            }}
            rows={3}
            minLength={3}
            maxLength={1200}
            required
            placeholder="Describe the print or preview issue."
          />
        </label>
        <p>
          {hosted
            ? 'Downloads a note for you to share.'
            : 'Stored in this library with the render ID and sheet number.'}{' '}
          No book text or page images are attached.
        </p>
        {error && <p role="alert">{error}</p>}
        {saved && <p role="status">{saved}</p>}
        <button className="primary" disabled={busy || message.trim().length < 3}>
          {hosted ? 'Download note' : 'Save feedback'}
        </button>
      </form>
    </details>
  );
}

function SheetMap({ job, sheet, goTo }: { job: RenderJob; sheet: number; goTo: Jump }) {
  const result = job.result!;
  const labels = !!result.booklet;
  return (
    <div className="check-maps">
      {['Front', 'Back'].map((side, offset) => {
        const page = (sheet - 1) * 2 + offset;
        const cells = result.cells.filter((c) => c.page === page && c.continuationOf === undefined);
        return (
          <div key={side}>
            <div className="check-page">
              {page >= result.pages ? (
                <span>Unprinted</span>
              ) : (
                cells.map((cell) => {
                  const region = previewRegion(result.cells, cell.index)!;
                  const n = labels ? cell.index + 1 : (cell.slot ?? cell.index) + 1;
                  const padding = !!result.booklet && cell.index >= result.booklet.contentPages;
                  const usage = padding
                    ? 'binding blank'
                    : cell.blank
                      ? 'empty'
                      : region.fill !== undefined
                        ? Math.round(region.fill * 100) + '% full'
                        : '';
                  const label = [side, (labels ? 'page ' : 'cell ') + n, usage].filter(Boolean).join(' · ');
                  return (
                    <button
                      key={cell.index}
                      aria-label={label}
                      title={label}
                      className={
                        padding
                          ? 'padding'
                          : cell.blank
                            ? 'empty'
                            : cell.fill !== undefined &&
                                cell.fill < 0.2 &&
                                cell.index !== result.cells.length - 1
                              ? 'sparse'
                              : ''
                      }
                      style={{
                        left: region.x / 6.12 + '%',
                        top: region.y / 7.92 + '%',
                        width: region.width / 6.12 + '%',
                        height: region.height / 7.92 + '%',
                      }}
                      onClick={() => goTo(cell.index)}
                    >
                      <i style={{ height: cell.blank ? 0 : (cell.fill ?? 1) * 100 + '%' }} />
                      <span>{padding ? '–' : n}</span>
                    </button>
                  );
                })
              )}
            </div>
            <small>{side}</small>
          </div>
        );
      })}
    </div>
  );
}

function Review({
  job,
  proof,
  current,
  goTo,
  adjust,
  reviewImages,
}: {
  reviewImages?: React.ReactNode;
  job: RenderJob;
  proof: Proof;
  current: number;
  goTo: Jump;
  adjust?: (value: Adjustment) => void;
}) {
  const [sheet, setSheet] = useState(Math.floor((job.result?.cells[current]?.page || 0) / 2) + 1);
  const compose = proof.composition;
  const time = proof.timingsMs.total;
  const measured = !!compose;
  return (
    <div className="studio-scroll">
      <div className="check-stats">
        <div>
          <strong>{proof.sheets}</strong> {proof.sheets === 1 ? 'sheet' : 'sheets'}
        </div>
        <div>
          <strong>{proof.sides}</strong> {proof.sides === 1 ? 'side' : 'sides'}
        </div>
        {measured && (
          <div>
            <strong>{compose.fontSizePx}</strong> px
          </div>
        )}
        {measured && (
          <div>
            <strong>{proof.empty}</strong> empty
          </div>
        )}
        {measured && (
          <div>
            <strong>{proof.sparse}</strong> sparse
          </div>
        )}
      </div>
      <div className="check-layout">
        <div>
          <div className="sheet-stepper">
            <IconButton
              label="Previous print sheet"
              disabled={sheet === 1}
              onClick={() => setSheet(sheet - 1)}
            >
              <ChevronLeft size={16} />
            </IconButton>
            <span aria-live="polite">
              Sheet {sheet} / {proof.sheets}
            </span>
            <IconButton
              label="Next print sheet"
              disabled={sheet === proof.sheets}
              onClick={() => setSheet(sheet + 1)}
            >
              <ChevronRight size={16} />
            </IconButton>
          </div>
          <SheetMap job={job} sheet={sheet} goTo={goTo} />
          <p>
            {measured ? 'Shading shows used height. ' : ''}Pick a {'booklet' in proof ? 'page' : 'cell'} to
            open it in the preview.
          </p>
        </div>
        <div className="check-facts">
          <h3>
            {proof.status === 'clear'
              ? 'Checks passed'
              : proof.status === 'review'
                ? 'Before you print'
                : 'Check failed'}
          </h3>
          {proof.coverage.complete && !proof.coverage.overflows && (
            <p className="coverage">
              <CheckCircle2 size={15} />
              {measured ? 'All selected text fits' : 'No overflow detected'}
            </p>
          )}
          {!!compose?.targetSheets && (
            <p>
              Target of {compose.targetSheets} {compose.targetSheets === 1 ? 'sheet' : 'sheets'}{' '}
              {proof.sheets <= compose.targetSheets ? 'met' : 'exceeded'} · {compose.fontSizePx} px (
              {+(compose.fontSizePx * 0.75).toFixed(2)} pt)
            </p>
          )}
          {'grid' in proof && (
            <p>
              {proof.grid.columns} × {proof.grid.rows} · {proof.marginMm} mm outer margin · {proof.foldGapMm}{' '}
              mm fold gap
            </p>
          )}
          {'booklet' in proof && (
            <p>
              {proof.booklet.pages} pages · {proof.booklet.signatures} signatures ·{' '}
              {proof.booklet.paddedPages - proof.booklet.pages} blank pages
            </p>
          )}
          {proof.findings.map((item) => (
            <div className="check-finding" key={item.code}>
              <strong>{item.message}</strong>
              <p>{item.action}</p>
              {item.code === 'resolution' && reviewImages}
              {item.suggestion && adjust && (
                <button className="check-adjust" onClick={() => adjust(item.suggestion!.settings)}>
                  {item.suggestion.label} in draft
                </button>
              )}
              {!!item.locations.length && (
                <div className="check-links">
                  {item.locations.map((l) => (
                    <button key={l.index} onClick={() => goTo(l.index)}>
                      {'page' in l
                        ? 'Page ' + l.page
                        : 'Sheet ' + l.sheet + ' ' + l.side + (l.cell ? ' · ' + l.cell : '')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
      <p className="print-advice">{proof.instructions}</p>
      <details className="print-note">
        <summary>Render details {time !== undefined ? '· ' + (time / 1000).toFixed(2) + ' s' : ''}</summary>
        <p>
          {proof.words.toLocaleString()} words · {proof.images} images
        </p>
        {compose && (
          <p>
            {compose.reused
              ? 'Previous layout reused'
              : compose.passes + ' layout ' + (compose.passes === 1 ? 'pass' : 'passes')}
          </p>
        )}
        {!!compose?.trials.length && (
          <p>
            {compose.trials
              .map((t) => t.sizePx + ' px → ' + (t.stoppedEarly ? 'over limit' : t.sheets + ' sheets'))
              .join(' · ')}
          </p>
        )}
        <p>
          {Object.entries(proof.timingsMs)
            .filter(([k]) => k !== 'total')
            .map(([k, v]) => k + ' ' + v + ' ms')
            .join(' · ')}
        </p>
      </details>
      <button
        className="check-download"
        onClick={() => downloadJson('microbook-print-check.json', JSON.stringify(proof, null, 2))}
      >
        Download print check · JSON
      </button>
      <PrintNote id={job.id} sheet={sheet} />
    </div>
  );
}

export function PrintCheck({ w }: { w: Workspace }) {
  const job = w.preview;
  const proof = useMemo(() => (job?.result ? printProof(job) : undefined), [job]);
  const [open, setOpen] = useState(false);
  if (!proof || !job) return null;
  const clear = proof.status === 'clear';
  const size = proof.composition;
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="print-check" data-status={proof.status} aria-label="Print check">
        {clear ? <CheckCircle2 size={15} /> : <CircleAlert size={15} />} Print check
        <span>
          {size?.targetSheets
            ? size.fontSizePx +
              ' px · ' +
              proof.sheets +
              '/' +
              size.targetSheets +
              (size.targetSheets === 1 ? ' sheet' : ' sheets')
            : clear
              ? 'Passed'
              : proof.findings.length + ' to review'}
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="tips-overlay" />
        <Dialog.Content className="tips-dialog studio-dialog">
          <header>
            <div>
              <Dialog.Title>Print check</Dialog.Title>
              <Dialog.Description>
                {w.dirty
                  ? 'Showing the previous preview. Apply your edits to check the new layout.'
                  : 'Review the applied layout before printing.'}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close print check">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>
          <Review
            key={job.id}
            job={job}
            proof={proof}
            current={w.cell}
            reviewImages={
              !w.dirty &&
              !w.kept &&
              !w.active && <ArtworkGallery w={w} softOnly onEdit={() => setOpen(false)} />
            }
            adjust={
              w.dirty || w.kept || w.active
                ? undefined
                : ({ studio, rich, ...rest }) => {
                    w.edit({
                      ...rest,
                      ...(studio && { studio: { ...w.draft.studio, ...studio } }),
                      ...(rich && { rich: { ...w.draft.rich, ...rich } }),
                    });
                    setOpen(false);
                  }
            }
            goTo={(i) => {
              setOpen(false);
              w.goTo(i);
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
