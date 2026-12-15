import { afterEach, expect, it, vi } from 'vitest';
import { IdleRenderer, packArrays } from '../apps/server/src/idle.ts';
afterEach(() => {
  vi.useRealTimers();
});
it('keeps the library index hot and restores large arrays once, including edits', () => {
  const doc = {
    id: 'abc',
    blocks: Array.from({ length: 2000 }, (_, i) => ({ text: 'עולם ' + i })),
    assets: [1],
  };
  const before = JSON.stringify(doc);
  packArrays(doc, ['blocks', 'assets', 'missing']);
  expect(doc.id).toEqual('abc');
  expect(Object.getOwnPropertyDescriptor(doc, 'blocks')?.get).toBeTypeOf('function');
  expect(Object.getOwnPropertyDescriptor(doc, 'assets')?.get).toBeUndefined();
  expect(JSON.stringify(doc)).toEqual(before);
  doc.blocks[2].text = 'changed';
  expect(doc.blocks[2].text).toEqual('changed');
  expect(Object.getOwnPropertyDescriptor(doc, 'blocks')?.get).toBeUndefined();
  packArrays(doc, ['blocks']);
  doc.blocks = [];
  expect(doc.blocks).toEqual([]);
});
it('cancels pending cleanup during work and serializes a cold restart', async () => {
  vi.useFakeTimers();
  let finish!: () => void;
  const close = vi.fn(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  const idle = new IdleRenderer(close, 100);
  idle.idle();
  vi.advanceTimersByTime(99);
  await idle.acquire();
  vi.advanceTimersByTime(150);
  expect(close).not.toHaveBeenCalled();
  idle.idle();
  vi.advanceTimersByTime(100);
  expect(close).toHaveBeenCalledOnce();
  const ready = vi.fn();
  const pending = idle.acquire().then(ready);
  await Promise.resolve();
  expect(ready).not.toHaveBeenCalled();
  finish();
  await pending;
  expect(ready).toHaveBeenCalledOnce();
});
