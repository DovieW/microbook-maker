import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookmarkPlus, Check, LayoutGrid, Pencil, Redo2, Undo2, X } from 'lucide-react';
import {
  layoutRecord,
  portableLayout,
  presets,
  useLayout as applyLayout,
  withPreset,
  type LayoutRecord,
  type RenderSettings,
} from '@microbook/core';
import { api } from './api';
import { Dropdown, IconButton } from './ui';
import type { Workspace } from './LayoutControls';

const hosted = import.meta.env.VITE_HOSTED === '1';
const key = 'microbook.layouts.v1';
const readLocal = () => JSON.parse(localStorage.getItem(key) || '[]') as LayoutRecord[];
const states = [
  ['trial', 'Trial'],
  ['tested', 'Tested'],
  ['avoid', 'Avoid'],
] as const;
const endpoint = '/api/v1/layouts';

export function UndoControls({ w }: { w: Workspace }) {
  return (
    <div className="edit-history">
      <IconButton label="Undo edit" disabled={!w.undo} onClick={w.undo}>
        <Undo2 size={16} />
      </IconButton>
      <IconButton label="Redo edit" disabled={!w.redo} onClick={w.redo}>
        <Redo2 size={16} />
      </IconButton>
    </div>
  );
}

function LayoutGlyph({ s }: { s: RenderSettings }) {
  const booklet = s.printFormat === 'booklet';
  const rows = booklet ? 1 : s.studio.rows,
    columns = booklet ? 2 : s.studio.columns;
  const w = 42 / columns,
    h = (booklet ? 29 : 54) / rows;
  return (
    <svg viewBox="0 0 44 56" className="layout-glyph" aria-hidden="true">
      <g transform={booklet ? 'translate(1 14)' : 'translate(1 1)'}>
        <rect width={42} height={h * rows} rx="2" fill="currentColor" opacity=".13" />
        {Array.from({ length: rows * columns }, (_, i) => (
          <g key={i} transform={'translate(' + (i % columns) * w + ' ' + Math.floor(i / columns) * h + ')'}>
            <rect
              x="1"
              y="1"
              width={w - 2}
              height={h - 2}
              rx="0.6"
              fill="currentColor"
              opacity={i === 0 ? 0.85 : 0.34}
            />
            {Array.from({ length: Math.floor((h - 4) / 3) }, (_, line) => (
              <rect
                key={line}
                x="2.5"
                y={3 + 3 * line}
                height="1"
                width={w - 5}
                fill="#101c28"
                opacity=".65"
              />
            ))}
          </g>
        ))}
      </g>
    </svg>
  );
}

async function fetchLayouts() {
  if (hosted) return readLocal();
  const entries: LayoutRecord[] = [];
  let offset: number | null = 0;
  do {
    const page: { items: LayoutRecord[]; nextOffset: number | null } = await api(
      endpoint + '?limit=100&offset=' + offset,
    );
    entries.push(...page.items);
    offset = page.nextOffset;
  } while (offset !== null);
  return entries;
}

function Library({ s, choose }: { s: RenderSettings; choose: (settings: RenderSettings) => void }) {
  const [layouts, setLayouts] = useState<LayoutRecord[]>([]);
  const [editing, setEditing] = useState<LayoutRecord | 'new'>();
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [status, setStatus] = useState<LayoutRecord['status']>('trial');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const retry = useRef({ value: '', id: '' });
  useEffect(() => {
    let current = true;
    fetchLayouts()
      .then((items) => {
        if (current) setLayouts(items);
      })
      .catch(() => {
        if (current) setError('Could not read your saved layouts. Close and reopen Layouts to retry.');
      });
    return () => {
      current = false;
    };
  }, []);
  function edit(item?: LayoutRecord) {
    setEditing(item || 'new');
    setName(item?.name || '');
    setStatus(item?.status || 'trial');
    setNote(item?.note || '');
    setSaved('');
  }
  async function save() {
    if (!editing || busy) return;
    setBusy(true);
    setError('');
    const old = editing === 'new' ? undefined : editing;
    const data = {
      name,
      status,
      note,
      settings: old?.settings || portableLayout(s),
      revision: old?.revision,
    };
    const body = JSON.stringify(data);
    if (retry.current.value !== body)
      retry.current = { value: body, id: crypto.getRandomValues(new Uint32Array(4)).join('-') };
    try {
      let record: LayoutRecord;
      if (hosted) {
        const all = readLocal();
        record = layoutRecord(
          data,
          old?.id || retry.current.id,
          all.find((item) => item.id === old?.id),
        );
        localStorage.setItem(key, JSON.stringify([record, ...all.filter((item) => item.id !== record.id)]));
      } else {
        record = await api(endpoint + (old ? '/' + old.id : ''), {
          method: old ? 'PUT' : 'POST',
          body,
          headers: { 'Idempotency-Key': retry.current.id },
        });
      }
      setLayouts((items) => [record, ...items.filter((item) => item.id !== record.id)]);
      setSaved(record.name);
      setEditing(undefined);
      retry.current.value = '';
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="studio-scroll">
      {error && <p role="alert">{error}</p>}
      {editing ? (
        <form
          className="studio-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h3>{editing === 'new' ? 'Save current layout' : 'Edit layout details'}</h3>
          <p>
            {editing === 'new'
              ? 'Saves the draft settings without book text, section choices or individual image edits.'
              : 'Only the name, status and note will change.'}{' '}
            {hosted ? 'Saved in this browser.' : 'Saved in this library.'}
          </p>
          <label>
            Name
            <input
              required
              autoFocus
              maxLength={64}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="My pocket paperback"
            />
          </label>
          <label>
            Print status
            <Dropdown
              label="Print status"
              options={states}
              value={status}
              onChange={(v) => setStatus(v as LayoutRecord['status'])}
            />
          </label>
          <label>
            Print note{' '}
            <textarea
              maxLength={320}
              rows={3}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Paper, printer or fold adjustments"
            />
          </label>
          <div className="studio-actions">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setError('');
                setEditing(undefined);
              }}
            >
              Cancel
            </button>
            <button disabled={busy || !name.trim()} className="primary">
              {busy ? 'Saving…' : 'Save layout'}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="layout-choices">
            {presets.map((preset) => {
              const next = withPreset(s, preset.id);
              return (
                <button type="button" key={preset.id} className="layout-choice" onClick={() => choose(next)}>
                  <LayoutGlyph s={next} />
                  <span>
                    <strong>{preset.name}</strong>
                    <small>{preset.description}</small>
                  </span>
                </button>
              );
            })}
            <button className="layout-choice new-layout" onClick={() => edit()}>
              <BookmarkPlus size={22} />
              <span>Save current layout</span>
            </button>
          </div>
          {!!saved && (
            <p role="status" className="saved-status">
              <Check size={16} />
              {saved} saved
            </p>
          )}
          {!!layouts.length && (
            <>
              <h3 className="studio-subtitle">Saved layouts</h3>
              {layouts.map((item) => {
                const next = applyLayout(s, item);
                return (
                  <div key={item.id} className="saved-layout">
                    <button className="layout-choice" onClick={() => choose(next)}>
                      <LayoutGlyph s={next} />
                      <span>
                        <strong>
                          {item.name}{' '}
                          <small data-rating={item.status}>
                            {states.find(([v]) => v === item.status)?.[1]}
                          </small>
                        </strong>
                        <small>
                          {item.note ||
                            [
                              next.printFormat === 'booklet'
                                ? 'Booklet'
                                : next.studio.columns + ' × ' + next.studio.rows,
                              next.fontSizePx + ' px',
                            ].join(' · ')}
                        </small>
                      </span>
                      <ArrowUpRight size={16} />
                    </button>
                    <IconButton label={'Edit ' + item.name} onClick={() => edit(item)}>
                      <Pencil size={15} />
                    </IconButton>
                  </div>
                );
              })}
            </>
          )}
        </>
      )}
    </div>
  );
}

export function LayoutLibrary({ w, s }: { w: Workspace; s: RenderSettings }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className="layouts-trigger">
        <LayoutGrid size={15} /> Layouts
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="tips-overlay" />
        <Dialog.Content className="tips-dialog studio-dialog">
          <header>
            <div>
              <Dialog.Title>Layouts</Dialog.Title>
              <Dialog.Description>
                Pick a starting point, then Apply to update the preview. Your content selection stays in
                place.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close layouts">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>
          <Library
            s={s}
            choose={(next) => {
              w.edit(next);
              setOpen(false);
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
