import type { BookDocument, RenderJob } from '@microbook/core';

// Keep small history rows in the same transaction as the source. A second
// store would force old tabs to close during an IndexedDB schema upgrade.
function writeSummary(records: IDBObjectStore, key: string, value: unknown) {
  if (key.startsWith('doc:')) {
    const { id, metadata, format, lastRenderId, lastRenderIds, originalName, createdAt } =
      value as BookDocument;
    records.put(
      { documentId: id, id, metadata, format, lastRenderId, lastRenderIds, originalName, createdAt },
      'summary:' + key,
    );
  } else if (key.startsWith('job:')) {
    const {
      id,
      documentId,
      cacheKey,
      status,
      phase,
      settings,
      saved,
      savedAt,
      savedLabel,
      createdAt,
      updatedAt,
      result,
    } = value as RenderJob;
    records.put(
      {
        id,
        documentId,
        cacheKey,
        status,
        phase,
        settings,
        saved,
        savedAt,
        savedLabel,
        createdAt,
        updatedAt,
        result: result && { pages: result.pages, sheets: result.sheets, coverage: result.coverage },
      },
      'summary:' + key,
    );
  }
}
function write(records: IDBObjectStore, key: string, value: unknown) {
  records.put(value, key);
  writeSummary(records, key, value);
}

let connection: Promise<IDBDatabase> | undefined;
function database() {
  return (connection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('microbook-temporary-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }));
}
export async function get<T = any>(key: string): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const r = db.transaction('records').objectStore('records').get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
export async function put(key: string, value: unknown) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    write(tx.objectStore('records'), key, value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function indexHistory() {
  const db = await database();
  const keys = await new Promise<Set<IDBValidKey>>((resolve, reject) => {
    const request = db.transaction('records').objectStore('records').getAllKeys();
    request.onsuccess = () => resolve(new Set(request.result));
    request.onerror = () => reject(request.error);
  });
  // Backfill one item at a time. Never rewrite original books or PDFs.
  for (const key of keys) {
    if (
      typeof key !== 'string' ||
      !(key.startsWith('doc:') || key.startsWith('job:')) ||
      keys.has('summary:' + key)
    )
      continue;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite');
      const records = tx.objectStore('records');
      const request = records.get(key);
      request.onsuccess = () => {
        if (request.result) writeSummary(records, key, request.result);
      };
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  }
}
export async function entries(prefix: string): Promise<[string, any][]> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const rows: [string, any][] = [];
    const r = db
      .transaction('records')
      .objectStore('records')
      .openCursor(IDBKeyRange.bound(prefix, prefix + '\uffff'));
    r.onsuccess = () => {
      const c = r.result;
      if (c) {
        rows.push([String(c.key), c.value]);
        c.continue();
      } else resolve(rows);
    };
    r.onerror = () => reject(r.error);
  });
}
export async function remove(keys: string[]) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite');
    for (const key of keys) {
      tx.objectStore('records').delete(key);
      tx.objectStore('records').delete('summary:' + key);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
// Keep ownership checks and writes atomic with deletion/expiry.
export async function putOwned(key: string, value: { documentId: string; [key: string]: any }) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite'),
      records = tx.objectStore('records');
    const request = records.getKey('doc:' + value.documentId);
    request.onsuccess = () => {
      if (request.result) write(records, key, value);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
export async function removeDocument(id: string) {
  const db = await database();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction('records', 'readwrite'),
      request = tx.objectStore('records').openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        if (cursor.key === 'doc:' + id || cursor.value.documentId === id) cursor.delete();
        cursor.continue();
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}
