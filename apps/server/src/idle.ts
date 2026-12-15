import { deflateRawSync, inflateRawSync } from 'node:zlib';

// Large arrays dominate the retained size of imported books and render maps.
// Only apply this to freshly decoded JSON, never to in-flight mutable objects.
export function packArrays(record: object, fields: string[]) {
  for (const key of fields) {
    const value = Reflect.get(record, key);
    if (!Array.isArray(value) || !value.length) continue;
    const json = JSON.stringify(value);
    if (json.length < 16384) continue;
    const packed = deflateRawSync(json, { level: 1 });
    if (packed.length < json.length) installField(record, key, packed);
  }
}

// Isolate the closure from the original array. First use restores an ordinary
// writable field so nested edits, enumeration and serialization retain semantics.
function installField(record: object, key: string, packed: Buffer) {
  function restore(value: unknown) {
    Object.defineProperty(record, key, { value, writable: true, enumerable: true, configurable: true });
    return value;
  }
  Object.defineProperty(record, key, {
    configurable: true,
    enumerable: true,
    get: () => restore(JSON.parse(inflateRawSync(packed).toString('utf8'))),
    set: restore,
  });
}

// A render can arrive while Chromium is exiting. Wait for that exit before
// launching its replacement, otherwise the old close may clear the new handle.
export class IdleRenderer {
  private timer?: NodeJS.Timeout;
  private closing: Promise<void> = Promise.resolve();
  constructor(
    private close: () => Promise<void>,
    private delay = 60000,
  ) {}
  idle() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.closing = this.close();
    }, this.delay).unref();
  }
  acquire() {
    clearTimeout(this.timer);
    return this.closing;
  }
}
