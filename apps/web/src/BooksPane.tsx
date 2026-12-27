import { useState } from 'react';
import { ArrowUpDown, Plus, MoreHorizontal, BookOpen, Download } from 'lucide-react';
import { modeLabels, type LibraryRender } from '@microbook/core';
import { Dropdown, IconButton } from './ui';
import type { Workspace } from './LayoutControls';
export function BooksPane({ w }: { w: Workspace }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('recent');
  const books = w.library
    .filter((b) =>
      `${b.metadata.title} ${b.metadata.author} ${b.originalName}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) =>
      sort === 'title'
        ? a.metadata.title.localeCompare(b.metadata.title)
        : (w.prefs.documents[b.id]?.openedAt || Date.parse(b.createdAt)) -
          (w.prefs.documents[a.id]?.openedAt || Date.parse(a.createdAt)),
    );
  const label = (r: LibraryRender) =>
    r.savedLabel ||
    `${modeLabels[r.settings.mode]} · ${r.settings.fontSizePx} px · ${r.createdAt?.slice(0, 10) || 'Earlier version'}`;
  return (
    <div className="books-pane">
      {w.library.length > 0 && (
        <div className="books-actions">
          <input
            type="search"
            aria-label="Find book"
            placeholder="Find book…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Dropdown
            label="Sort books"
            value={sort}
            onChange={setSort}
            className="books-sort"
            trigger={
              <span className="books-sort-icon" aria-hidden="true">
                <ArrowUpDown size={16} />
              </span>
            }
            options={[
              ['recent', 'Recently opened'],
              ['title', 'Title'],
            ]}
          />
          <IconButton
            label="Import"
            className="books-import"
            data-tooltip="Import book"
            onClick={() => w.input.current?.click()}
          >
            <Plus size={16} />
          </IconButton>
        </div>
      )}
      {w.libraryLoading && <p role="status">Loading books…</p>}
      {w.libraryError && (
        <div role="alert">
          <p>{w.libraryError}</p>
          <button onClick={() => void w.showLibrary()}>Retry</button>
        </div>
      )}
      {!w.libraryLoading &&
        !w.libraryError &&
        !books.length &&
        (w.library.length ? (
          <p className="muted">No matching books</p>
        ) : (
          <div className="books-empty">
            <span className="books-empty-icon" aria-hidden="true">
              <BookOpen size={26} />
            </span>
            <strong>No books yet</strong>
            <p>Books you open will appear here, along with their saved layouts.</p>
            <button className="primary" onClick={() => w.input.current?.click()}>
              <Plus size={16} aria-hidden="true" /> Import book
            </button>
            <small>EPUB · PDF · TXT · Markdown</small>
          </div>
        ))}
      {books.map((book) => {
        const latest =
          book.renders.find((r) => r.id === book.lastRenderId && r.status === 'completed') ||
          book.renders.find((r) => r.status === 'completed');
        return (
          <article className={`book-row${book.id === w.doc?.id ? ' current' : ''}`} key={book.id}>
            <div className="book-row-main">
              <button
                className="book-open"
                onClick={() => void w.openDocument(book.id, undefined, undefined, true)}
              >
                {latest && <img src={`/api/renders/${latest.id}/thumbnail`} alt="" loading="lazy" />}
                <span>
                  <strong>{book.metadata.title}</strong>
                  <small>{book.metadata.author || book.format.toUpperCase()}</small>
                </span>
              </button>
              <IconButton
                label={`Download ${book.metadata.title}`}
                className="history-download"
                data-tooltip={latest ? 'Download PDF' : 'No completed PDF yet'}
                disabled={!latest}
                onClick={() => latest && void w.downloadVersion(latest.id)}
              >
                <Download size={16} />
              </IconButton>
              <details className="overflow-menu">
                <summary aria-label={`Book actions for ${book.metadata.title}`}>
                  <MoreHorizontal size={16} />
                </summary>
                <div>
                  <small>{book.originalName}</small>
                  <small>Imported {new Date(book.createdAt).toLocaleDateString()}</small>
                  <button
                    className="danger"
                    disabled={book.renders.some((r) => ['running', 'queued'].includes(r.status))}
                    onClick={() => void w.removeDocument(book.id)}
                  >
                    Remove book
                  </button>
                </div>
              </details>
            </div>
            <div className="book-layouts">
              {(['classic', 'book'] as const).map((mode) => {
                const r =
                  book.renders.find((r) => r.id === book.lastRenderIds?.[mode]) ||
                  book.renders.find((r) => r.settings.mode === mode && r.status === 'completed');
                return (
                  r && (
                    <button key={mode} onClick={() => void w.openDocument(book.id, undefined, mode, true)}>
                      {book.format === 'pdf' ? 'PDF pages' : modeLabels[mode]} · {r.result?.sheets}{' '}
                      {r.result?.sheets === 1 ? 'sheet' : 'sheets'}
                    </button>
                  )
                );
              })}
            </div>
            {book.renders.some((r) => r.saved) && (
              <details className="kept-versions">
                <summary>Kept versions</summary>
                {book.renders
                  .filter((r) => r.saved)
                  .map((r) => (
                    <div className="kept-row" key={r.id}>
                      <button onClick={() => void w.openDocument(book.id, r.id, undefined, true)}>
                        {label(r)}
                      </button>
                      <IconButton
                        label={`Download version ${label(r)}`}
                        className="history-download"
                        data-tooltip="Download this version"
                        disabled={r.status !== 'completed'}
                        onClick={() => void w.downloadVersion(r.id)}
                      >
                        <Download size={14} />
                      </IconButton>
                      <details>
                        <summary aria-label={`Version actions for ${label(r)}`}>
                          <MoreHorizontal size={14} />
                        </summary>
                        <div>
                          <input
                            aria-label="Version name"
                            defaultValue={label(r)}
                            maxLength={200}
                            onBlur={(e) => {
                              if (e.target.value.trim() && e.target.value.trim() !== label(r))
                                void w.updateVersion(r.id, { label: e.target.value.trim() });
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') e.currentTarget.blur();
                            }}
                          />
                          <button onClick={() => void w.updateVersion(r.id, { saved: false })}>
                            Stop keeping version
                          </button>
                        </div>
                      </details>
                    </div>
                  ))}
              </details>
            )}
          </article>
        );
      })}
    </div>
  );
}
