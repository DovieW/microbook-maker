import { PrintCheck } from './PrintCheck';
import { PdfPagesPane } from './PdfPagesPane';
import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { LayoutControls, type Workspace } from './LayoutControls';
import { ContentsPane } from './ContentsPane';
import { BooksPane } from './BooksPane';
import { RenderActivity } from './RenderActivity';
import { ApplyButton } from './ApplyButton';
import type { SidebarTab } from './store';
import './motion-navigation.css';
export function WorkspaceSidebar({ w, narrow }: { w: Workspace; narrow: boolean }) {
  const tabs: [SidebarTab, string][] = [
    ...(w.doc ? [['layout', 'Layout'] as [SidebarTab, string]] : []),
    ...(w.doc && w.mode === 'book'
      ? [['contents', w.doc.format === 'pdf' ? 'Pages' : 'Content'] as [SidebarTab, string]]
      : []),
  ];
  const tab =
    w.prefs.sidebarTab === 'books'
      ? 'books'
      : tabs.some((t) => t[0] === w.prefs.sidebarTab)
        ? w.prefs.sidebarTab
        : w.doc
          ? 'layout'
          : 'books';
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const previousTab = useRef(tab);
  const tabChanged = previousTab.current !== tab;
  useLayoutEffect(() => {
    previousTab.current = tab;
  }, [tab]);
  useEffect(() => {
    if (tab === 'books') void w.showLibrary();
  }, [tab, w.doc?.id, w.doc?.lastRenderId]);
  useEffect(() => {
    if (tab !== 'books' || !(w.libraryLoading || w.libraryError)) return;
    const retry = () => void w.showLibrary();
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [tab, w.libraryLoading, w.libraryError, w.showLibrary]);
  const leaveHistory = () => {
    if (w.doc) w.setTab('layout');
    if (narrow) w.setMobileOpen(false);
  };
  const failed = ['failed', 'cancelled', 'interrupted'].includes(w.job?.status || '');
  const unapplied = w.dirty || failed;
  const applyLabel = unapplied
    ? w.error || w.job?.error || failed
      ? 'Retry'
      : 'Apply'
    : w.updateAvailable
      ? 'Update layout'
      : 'Apply';
  const contents = (
    <>
      {tab === 'books' ? (
        <div className="history-heading">
          <strong>History</strong>
          <button disabled={!w.doc} onClick={leaveHistory}>
            Back
          </button>
        </div>
      ) : (
        <div
          className="sidebar-tabs motion-tabs"
          role="tablist"
          aria-label="Workspace tools"
          style={
            {
              '--motion-tab-index': Math.max(
                0,
                tabs.findIndex(([id]) => id === tab),
              ),
              '--motion-tab-count': tabs.length,
            } as CSSProperties
          }
        >
          {tabs.map(([id, label], index) => (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              role="tab"
              aria-selected={tab === id}
              aria-controls={`pane-${id}`}
              tabIndex={tab === id ? 0 : -1}
              onClick={() => w.setTab(id)}
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const next =
                  e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? tabs.length - 1
                      : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
                w.setTab(tabs[next][0]);
                tabRefs.current[next]?.focus();
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div
        className={`sidebar-body${tabChanged ? ' motion-tab-panel-enter' : ''}`}
        role="tabpanel"
        id={`pane-${tab}`}
        aria-label={tab === 'books' ? 'History' : tabs.find((t) => t[0] === tab)?.[1]}
        key={`${w.doc?.id}-${tab}`}
      >
        {tab === 'layout' && <LayoutControls w={w} />}{' '}
        {tab === 'contents' && (w.doc?.format === 'pdf' ? <PdfPagesPane w={w} /> : <ContentsPane w={w} />)}{' '}
        {tab === 'books' && <BooksPane w={w} />}
      </div>
      {(w.doc || w.error || w.busy || w.active) && (
        <div className="sidebar-action">
          {tab !== 'books' && w.preview && !w.active && !w.busy && <PrintCheck w={w} />}
          {!w.busy && !w.active && (w.error || w.job?.error) && <p role="alert">{w.error || w.job?.error}</p>}
          {w.kept ? (
            <>
              <span className="muted">
                {w.kept.proofOnly && !w.kept.saved ? 'Review proof' : 'Kept version'}
              </span>
              <button onClick={w.returnCurrent}>Return to current</button>
              <button className="primary" onClick={w.useKeptSettings}>
                Use these settings
              </button>
            </>
          ) : (
            <>
              {w.busy || w.active ? (
                <RenderActivity
                  job={w.active ? w.job : undefined}
                  activity={w.active ? undefined : w.activity}
                  onCancel={w.active ? () => void w.cancel() : undefined}
                />
              ) : (
                <>
                  {unapplied && (
                    <button className="revert-changes" disabled={!w.preview} onClick={w.revert}>
                      Revert changes
                    </button>
                  )}
                  {!unapplied && w.updateAvailable && <span className="muted">Update layout available</span>}
                  <div className="apply-actions">
                    {w.preview && (
                      <button
                        className="keep-current"
                        disabled={w.dirty || !!w.preview.saved}
                        title={
                          w.dirty
                            ? 'Apply changes before keeping this version'
                            : 'Preserve this PDF and its settings as a named version in History'
                        }
                        onClick={() => void w.updateVersion(w.preview!.id, { saved: true })}
                      >
                        {w.preview.saved ? 'Version kept' : 'Keep version'}
                      </button>
                    )}
                    <ApplyButton
                      className="primary"
                      disabled={!(unapplied || w.updateAvailable) || !w.doc || !w.metadata}
                      successSerial={w.applySuccessSerial}
                      onClick={() =>
                        w.doc && w.metadata && void w.apply(w.doc, w.draft, w.metadata, undefined, true)
                      }
                    >
                      {applyLabel}
                    </ApplyButton>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
    </>
  );
  const panel = (
    <aside
      className="workspace-sidebar"
      style={{ width: w.prefs.sidebarWidth }}
      aria-label="Workspace sidebar"
    >
      {contents}
      <div
        className="sidebar-resizer"
        role="separator"
        aria-label="Resize sidebar"
        aria-orientation="vertical"
        aria-valuenow={w.prefs.sidebarWidth}
        aria-valuemin={280}
        aria-valuemax={440}
        tabIndex={0}
        onDoubleClick={() => w.prefs.patch({ sidebarWidth: 280 })}
        onKeyDown={(e) => {
          if (['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) {
            e.preventDefault();
            w.prefs.patch({
              sidebarWidth:
                e.key === 'Home'
                  ? 280
                  : Math.max(280, Math.min(440, w.prefs.sidebarWidth + (e.key === 'ArrowRight' ? 10 : -10))),
            });
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            w.prefs.patch({ sidebarWidth: Math.max(280, Math.min(440, e.clientX)) });
        }}
        onPointerUp={(e) => e.currentTarget.releasePointerCapture(e.pointerId)}
      />
    </aside>
  );
  if (!narrow) return panel;
  return (
    <Dialog.Root open={w.mobileOpen} onOpenChange={w.setMobileOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="tools-drawer redesign"
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            w.imageButton.current?.focus();
          }}
        >
          <div className="drawer-header">
            <Dialog.Title>MicroBook</Dialog.Title>
            <Dialog.Close aria-label="Close tools">
              <X size={18} />
            </Dialog.Close>
          </div>
          {contents}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
