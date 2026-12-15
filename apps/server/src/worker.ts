import { IdleRenderer } from './idle.ts';
import { render, fingerprint, cancelRender, stopRenderer } from '@microbook/renderer';
import type { BookDocument, RenderJob } from '@microbook/core';
const idle = new IdleRenderer(stopRenderer);
let busy = false;
let cancelled = false;
const send = (message: unknown) => process.send?.(message);
process.on('message', async (message: any) => {
  if (message.type === 'cancel') {
    cancelled = true;
    await cancelRender();
    return;
  }
  if (message.type === 'shutdown') {
    await idle.acquire();
    await stopRenderer();
    process.exit(0);
  }
  if (message.type !== 'render' || busy) return;
  busy = true;
  cancelled = false;
  const job: RenderJob = message.job;
  const document: BookDocument = message.document;
  try {
    await idle.acquire();
    if (cancelled) return;
    const result = await render(
      job,
      document,
      message.documentDir,
      message.outputDir,
      message.baseUrl,
      (phase, progress) => send({ type: 'progress', id: job.id, phase, progress }),
    );
    send({ type: 'complete', id: job.id, result });
  } catch (error) {
    send({ type: 'failed', id: job.id, error: (error as Error).message });
  } finally {
    idle.idle();
    busy = false;
    send({ type: 'idle' });
  }
});
try {
  send({ type: 'ready', fingerprint: await fingerprint() });
  idle.idle();
} catch (error) {
  send({ type: 'fatal', error: (error as Error).message });
  process.exit(1);
}
