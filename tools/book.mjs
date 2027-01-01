#!/usr/bin/env node
// A small JSON client for the self-hosted API. No browser or model required.
import { parseArgs } from 'node:util';
import { readFile, open, unlink } from 'node:fs/promises';
import { basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { pipeline } from 'node:stream/promises';

const usage = `MicroBook · self-hosted
  book make FILE [--preset notes --sheets 1] [--out PRINT.pdf]
  book import FILE
  book books | inspect BOOK [--images] [--render RENDER] [--limit 30 --offset 0]
  book render BOOK [--base RENDER] [--preset ID | --layout ID] [--settings FILE|-]
  book status RENDER [--wait] | settings RENDER | keep RENDER | cancel RENDER
  book map RENDER [--sheet N] | compare RENDER OTHER | download RENDER --out FILE [--reading]
  book layouts | save RENDER --name NAME [--rating trial|tested|avoid] [--note TEXT]
  book feedback [--query TEXT] | report --category CATEGORY --message TEXT [--related ID --render ID --sheet N]
  book resolve FEEDBACK | reopen FEEDBACK
  book activity | capabilities | schema

Use --server URL or MICROBOOK_URL (default http://127.0.0.1:7777).
make and render wait unless --async is set. Both accept --grid 3x3, --sheets N,
--min PX, --max PX, --notes off|section|chapter|paragraph|book|source,
--revision N, --metadata FILE, --artwork balanced|large|compact|manual, --keep, --key KEY and --out FILE.
A settings file is a JSON object with only the settings to change. Render IDs
identify exact proofs. Writes never send a print job. Output is JSON.`;

const print = (value) => process.stdout.write(JSON.stringify(value) + '\n');
const fail = (error, code = 'invalid_arguments') => {
  throw Object.assign(new Error(error), { code });
};
const id = (value) => (/^[\w-]{1,100}$/.test(value || '') ? value : fail('Provide a valid ID.'));
const stdin = async () => {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
};
let key, bookId, renderId;
async function main() {
  const {
    values: o,
    positionals: [command, arg, other, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        [
          'server',
          'sheet',
          'revision',
          'metadata',
          'preset',
          'layout',
          'base',
          'settings',
          'out',
          'grid',
          'sheets',
          'min',
          'max',
          'notes',
          'artwork',
          'key',
          'limit',
          'offset',
          'name',
          'rating',
          'note',
          'query',
          'category',
          'message',
          'related',
          'render',
        ].map((k) => [k, { type: 'string' }]),
      ),
      ...Object.fromEntries(
        ['images', 'help', 'wait', 'async', 'keep', 'reading'].map((k) => [k, { type: 'boolean' }]),
      ),
    },
  });
  if (!command || o.help || command === 'help') return console.log(usage);
  const address = new URL(o.server || process.env.MICROBOOK_URL || 'http://127.0.0.1:7777');
  if (
    !['http:', 'https:'].includes(address.protocol) ||
    address.username ||
    address.password ||
    address.pathname !== '/' ||
    address.search ||
    address.hash
  )
    fail('Use the server origin without credentials or path.');
  const base = address.origin;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(address.hostname);
  if (!local && address.protocol !== 'https:') fail('Use HTTPS for a remote host.');
  const requestKey = o.key || randomUUID();
  if (!/^[a-zA-Z0-9_.:-]{1,100}$/.test(requestKey))
    fail('Use an idempotency key with 1–100 letters, numbers, dots, colons, underscores or hyphens.');
  if (extra.length || (other && command !== 'compare')) fail('Unexpected positional arguments.');
  const request = async (path, { body, file, op, method, download } = {}) => {
    const headers = { Accept: download ? 'application/pdf' : 'application/json' };
    if (
      process.env.MICROBOOK_TOKEN &&
      process.env.MICROBOOK_URL &&
      new URL(process.env.MICROBOOK_URL).origin === base
    )
      headers.Authorization = 'Bearer ' + process.env.MICROBOOK_TOKEN;
    if (op) {
      key = requestKey;
      headers['Idempotency-Key'] = requestKey + ':' + op;
      if (!file) headers['Content-Type'] = 'application/json';
    }
    const response = await fetch(base + '/api/v1/' + path, {
      method: method || (op ? 'POST' : 'GET'),
      redirect: 'error',
      headers,
      body: file || (op ? JSON.stringify(body || {}) : undefined),
      signal: AbortSignal.timeout(180000),
    });
    if (download && response.ok) {
      if (!response.headers.get('content-type')?.startsWith('application/pdf'))
        fail('The server did not return a PDF.', 'unexpected_response');
      const handle = await open(download, 'wx', 0o600);
      try {
        await pipeline(response.body, handle.createWriteStream());
      } catch (error) {
        await handle.close();
        await unlink(download).catch(() => {});
        throw error;
      }
      return download;
    }
    const result = await response
      .json()
      .catch(() =>
        fail('Expected MicroBook JSON. Check the server and your sign-in.', 'unexpected_response'),
      );
    if (!response.ok)
      throw Object.assign(new Error(result.error || 'Request failed.'), {
        code: result.code || 'server_error',
        requestId: result.requestId,
        next: result.next,
      });
    return result;
  };
  const integers = ['revision', 'sheet', 'limit', 'offset', 'sheets'];
  for (const field of [...integers, 'min', 'max']) {
    if (o[field] === undefined) continue;
    const x = Number(o[field]);
    if (
      !o[field].trim() ||
      !Number.isFinite(x) ||
      x < 0 ||
      (integers.includes(field) && !Number.isInteger(x))
    )
      fail('Provide a valid number for --' + field + '.');
  }
  if (o.preset && o.layout) fail('Choose --preset or --layout.');
  if (o.reading && !o.out) fail('Use --reading with --out FILE.');
  const query = new URLSearchParams();
  if (o.limit) query.set('limit', o.limit);
  if (o.offset) query.set('offset', o.offset);
  if (o.render && command === 'inspect') query.set('renderId', id(o.render));
  if (o.sheet && command === 'map') query.set('sheet', o.sheet);
  if (o.images) query.set('view', 'images');
  if (o.query) query.set('q', o.query);
  const paged = (path) => request(path + '?' + query);
  const getJob = (k) => request('renders/' + id(k));
  const savePdf = (k) => {
    if (!o.out) fail('Specify --out FILE. Existing files are never replaced.');
    return request('renders/' + id(k) + (o.reading ? '/reading-pdf' : '/pdf'), { download: o.out });
  };
  const operate = (k, op) => request('renders/' + id(k) + '/' + op, { op });
  const upload = async () => {
    if (!arg) fail('Choose an EPUB, Markdown, TXT or PDF file.');
    const file = new FormData();
    file.set('file', new Blob([await readFile(arg)]), basename(arg));
    return request('books', { file, op: 'upload' });
  };
  const finish = async (job, wait) => {
    renderId = job.id;
    bookId = job.bookId;
    const deadline = Date.now() + 30 * 60_000;
    while (wait && ['queued', 'running'].includes(job.status)) {
      if (Date.now() > deadline)
        throw Object.assign(new Error('Job still active. Poll with status.'), {
          code: 'timeout',
          renderId: job.id,
        });
      await delay(job.retryAfterMs || 500);
      job = await getJob(job.id);
    }
    if (job.status === 'completed') {
      if (o.keep) job = { ...(await operate(job.id, 'keep')), cached: job.cached };
      if (o.out) job.output = await savePdf(job.id);
    } else if (!['queued', 'running'].includes(job.status)) process.exitCode = 1;
    return { ...job, preview: job.preview && base + job.preview, pdf: job.pdf && base + job.pdf };
  };
  if (o.async && (o.wait || o.keep || o.out)) fail('Use --async without --keep, --wait or --out.');
  switch (command) {
    case 'schema':
      return print(await request('openapi.json'));
    case 'capabilities':
      return print(await request(command));
    case 'activity':
    case 'books':
    case 'feedback':
    case 'layouts':
      return print(await paged(command));
    case 'import':
      return print(await upload());
    case 'inspect':
      return print(await paged('books/' + id(arg)));
    case 'map':
      return print(await paged('renders/' + id(arg) + '/map'));
    case 'settings':
      return print(await request('renders/' + id(arg) + '/settings'));
    case 'cancel':
    case 'keep':
      return print(await operate(arg, command));
    case 'download':
      return print({ id: id(arg), output: await savePdf(arg) });
    case 'status':
      return print(await finish(await getJob(arg), o.wait || o.out || o.keep));
    case 'compare': {
      const jobs = await Promise.all([getJob(arg), getJob(other)]);
      if (jobs[0].bookId !== jobs[1].bookId || !jobs.every((j) => j.proof))
        fail('Compare two completed proofs of one book.');
      return print(
        jobs.map(({ id, proof: p }) => ({
          id,
          sheets: p.sheets,
          words: p.words,
          fontSizePx: p.composition?.fontSizePx,
          empty: p.empty,
          sparse: p.sparse,
          coverage: p.coverage,
          checks: p.findings.map((f) => f.code),
          totalMs: p.timingsMs.total,
        })),
      );
    }
    case 'save': {
      const settings = await request('renders/' + id(arg) + '/settings');
      const layout = await request('layouts', {
        op: 'layout',
        body: { name: o.name, status: o.rating, note: o.note, settings },
      });
      return print({ id: layout.id, name: layout.name, status: layout.status, revision: layout.revision });
    }
    case 'resolve':
    case 'reopen':
      return print(
        await request('feedback/' + id(arg), {
          op: command,
          method: 'PATCH',
          body: { status: command === 'resolve' ? 'resolved' : 'open' },
        }),
      );
    case 'report':
      return print(
        await request('feedback', {
          op: 'feedback',
          body: {
            category: o.category,
            message: o.message,
            relatedId: o.related,
            renderId: o.render,
            sheet: o.sheet === undefined ? undefined : Number(o.sheet),
          },
        }),
      );
    case 'make':
    case 'render': {
      const settings = o.settings
        ? JSON.parse(o.settings === '-' ? await stdin() : await readFile(o.settings, 'utf8'))
        : {};
      if (!settings || typeof settings !== 'object' || Array.isArray(settings))
        fail('Expected a JSON object of settings.');
      const studio = settings.studio || {};
      if (o.grid) {
        if (!/^[234][x×][234]$/.test(o.grid)) fail('Use columns x rows, for example 3x3.');
        [studio.columns, studio.rows] = o.grid.split(/[x×]/).map(Number);
      }
      if (o.sheets !== undefined) studio.targetSheets = Number(o.sheets);
      if (o.min !== undefined) studio.minFontSizePx = Number(o.min);
      if (o.max !== undefined) settings.fontSizePx = Number(o.max);
      if (o.artwork) studio.artwork = o.artwork;
      if (o.notes) settings.rich = { ...settings.rich, notes: o.notes };
      if (Object.keys(studio).length) settings.studio = studio;
      const metadata = o.metadata ? JSON.parse(await readFile(o.metadata, 'utf8')) : undefined;
      const revision = o.revision === undefined ? undefined : Number(o.revision);
      bookId = command === 'make' ? (await upload()).id : id(arg);
      const job = await request('books/' + bookId + '/renders', {
        op: 'render',
        body: { metadata, revision, preset: o.preset, baseRenderId: o.base, layoutId: o.layout, settings },
      });
      return print(await finish(job, !o.async));
    }
    default:
      fail('Unknown command. Use book --help.');
  }
}
main().catch((e) => {
  print({
    code: e.code || 'request_failed',
    error: e.message,
    requestId: e.requestId,
    renderId: e.renderId || renderId,
    bookId,
    next: e.next,
    retryKey: key,
  });
  process.exitCode = 1;
});
