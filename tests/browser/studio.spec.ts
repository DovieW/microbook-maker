import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
// @ts-expect-error shared generated EPUB fixture
import { syntheticEntries, zip, xhtml } from '../../tools/fixtures.mjs';
import { ready, preview, applied, tab } from './helpers';
import type { RenderJob } from '@microbook/core';

const text =
  '# Handout\n\n' +
  Array.from(
    { length: 47 },
    (_, n) =>
      '## Topic ' + (n + 1) + '\n\n' + 'Small printed books need generous margins at each fold. '.repeat(12),
  ).join('\n\n') +
  '\n\nSENTINEL[^foot].\n\n[^foot]: HIDDEN REFERENCE';
const file = () => ({
  name: 'handout-' + randomUUID() + '.md',
  mimeType: 'text/markdown',
  buffer: Buffer.from(text),
});
const visibleText = (pdf: Buffer) =>
  execFileSync('pdftotext', ['-raw', '-', '-'], { input: pdf, encoding: 'utf8' });
async function poll(request: APIRequestContext, id: string) {
  const path = '/api/v1/renders/' + id;
  await expect
    .poll(
      async () => {
        const result = await (await request.get(path)).json();
        return ['running', 'queued'].includes(result.status) ? 'pending' : result.error || result.status;
      },
      { timeout: 45000 },
    )
    .toBe('completed');
  return (await request.get(path)).json();
}
async function apply(page: Page, request: APIRequestContext, previous: string) {
  await applied(page);
  await expect(preview(page)).not.toHaveAttribute('data-render-id', previous, { timeout: 30000 });
  return (await ready(page, request)) as RenderJob;
}

test('Layouts, undo and print checks use the applied proof until the next Apply', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles(file());
  const first = await ready(page, request);
  expect(first.settings.mode).toBe('book');
  expect(first.settings.rich.notes).toBe('off');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const grid = page.getByLabel('Page grid', { exact: true });
  await button('Layouts').click();
  await page.getByRole('button', { name: /Talk notes/ }).click();
  await expect(grid).toContainText('3 × 3');
  await expect(preview(page)).toHaveAttribute('data-render-id', first.id);
  await button('Undo edit').click();
  await expect(grid).toContainText('4 × 4');
  await button('Redo edit').click();
  await expect(grid).toContainText('3 × 3');
  await button('Print check').click();
  await expect(page.getByRole('dialog')).toContainText('previous preview');
  await button('Close print check').click();
  await button('Layouts').click();
  await button('Save current layout').click();
  const name = 'Sheet ' + randomUUID().slice(0, 8);
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
  await button('Save layout').click();
  await expect(page.locator('.saved-layout').filter({ hasText: name })).toBeVisible();
  await button('Close layouts').click();
  const fitted = await apply(page, request, first.id);
  expect(fitted.result?.sheets).toBe(1);
  expect(fitted.result?.composition?.fontSizePx).toBeLessThan(10);
  expect(fitted.result?.composition?.fontSizePx).toBeGreaterThanOrEqual(5.5);
  expect(fitted.result?.coverage).toMatchObject({ complete: true, overflows: 0 });
  await button('Print check').click();
  await expect(page.getByRole('dialog')).toContainText('Target of 1 sheet met');
  await page.getByText('Give feedback on sheet 1').click();
  await page.getByLabel('What happened?').fill('The first proof uses readable labels.');
  await button('Save feedback').click();
  await expect(page.getByRole('status').filter({ hasText: 'Feedback saved' })).toBeVisible();
  await page.locator('.check-page button').last().click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const output = visibleText(await (await request.get('/api/renders/' + fitted.id + '/pdf')).body());
  expect(output).toContain('SENTINEL');
  expect(output.replace(/\s/g, '')).not.toContain('HIDDENREFERENCE');
  expect(output.replace(/\s+/g, '').match(/Smallprintedbooks/g)).toHaveLength(47 * 12);
});

test('isolated proofs have bounded maps, retryable receipts, private feedback and an explicit adoption step', async ({
  request,
  page,
}) => {
  const upload = { ...file(), buffer: Buffer.from(text + '\n\nTwo symbols 💰🫵.') };
  const importKey = { 'Idempotency-Key': randomUUID() };
  const source = await (
    await request.post('/api/v1/books', { multipart: { file: upload }, headers: importKey })
  ).json();
  expect(source.notes).toBe(1);
  const again = await request.post('/api/v1/books', { multipart: { file: upload }, headers: importKey });
  expect((await again.json()).id).toBe(source.id);
  const renders = source.inspect + '/renders';
  const older = await request.post(renders, { data: { settings: { twoCellImages: false } } });
  const oldJob = await poll(request, (await older.json()).id);
  const settings = await (await request.get(oldJob.settings)).json();
  expect(settings.studio.artwork).toBe('manual');
  expect(settings.twoCellImages).toBe(false);
  const headers = { 'Idempotency-Key': randomUUID() };
  const data = { revision: source.revision, preset: 'notes', metadata: { title: 'Printable title' } };
  const a = await request.post(renders, { headers, data });
  expect(a.status()).toBe(202);
  const job = await a.json();
  const replay = await request.post(renders, { headers, data });
  expect((await replay.json()).id).toBe(job.id);
  expect((await request.post(renders, { headers, data: { preset: 'reading' } })).status()).toBe(409);
  const done = await poll(request, job.id);
  expect(done.isolated).toBe(true);
  expect(done.proof).toMatchObject({
    grid: { columns: 3, rows: 3 },
    sheets: 1,
    empty: 0,
    coverage: { complete: true },
  });
  expect(await (await request.post(renders, { data })).json()).toMatchObject({ id: job.id, cached: true });
  const map = await (await request.get(done.map + '?sheet=1&limit=1')).json();
  expect(map.items[0].rect).toEqual({ x: 0, y: 0, width: 204, height: 264 });
  expect(map.nextOffset).toBe(1);
  expect(JSON.stringify([done, map])).not.toMatch(/SENTINEL|REFERENCE/);
  expect((await (await request.get(done.inspect)).json()).renderId).toBe(job.id);
  const library = (await (await request.get('/api/documents')).json()).find((b: any) => b.id === source.id);
  expect(library.lastRenderId).toBeUndefined();
  expect(library.renders).toHaveLength(0);
  const f = { 'Idempotency-Key': randomUUID() };
  const report = { category: 'layout', sheet: 1, message: 'Check this fold', renderId: job.id };
  const reportId = (await (await request.post('/api/v1/feedback', { headers: f, data: report })).json()).id;
  const another = { ...report, relatedId: reportId };
  const repeat = { 'Idempotency-Key': randomUUID() };
  for (let i = 0; i < 2; i++) {
    const entry = await request.post('/api/v1/feedback', { headers: repeat, data: another });
    expect((await entry.json()).occurrences).toBe(2);
  }
  const activity = await (await request.get('/api/v1/activity')).json();
  expect(JSON.stringify(activity)).not.toMatch(/Printable title|Check this fold|SENTINEL/);
  await page.goto(map.items[0].preview);
  await expect(page.getByText('Review proof', { exact: true })).toBeVisible();
  await expect(preview(page)).toHaveAttribute('data-render-id', job.id);
  await page.getByRole('button', { name: 'Use these settings' }).click();
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await applied(page);
  await expect.poll(async () => (await (await request.get(source.inspect)).json()).lastRenderId).toBe(job.id);
  expect((await poll(request, job.id)).isolated).toBe(false);
  const updated = await request.post(renders, {
    data: { baseRenderId: job.id, metadata: { title: 'Changed title' } },
  });
  const titleOnly = await poll(request, (await updated.json()).id);
  expect(titleOnly.proof.composition).toMatchObject({ passes: 0, reused: true });
  const pdf = visibleText(await (await request.get(titleOnly.pdf)).body());
  expect(pdf.replace(/\s/g, '')).toContain('Changedtitle');
  expect(pdf.replace(/\s/g, '')).toContain('Twosymbols💰🫵.');
  expect(pdf.replace(/\s/g, '')).not.toContain('Printabletitle');
  expect((await (await request.get(source.inspect)).json()).lastRenderId).toBe(job.id);
});

test('invalid agent input is actionable and an impossible target never truncates the source', async ({
  request,
}) => {
  const doc = await (await request.post('/api/v1/books', { multipart: { file: file() } })).json();
  const url = doc.inspect + '/renders';
  const malformed = await request.post(url, {
    headers: { 'Content-Type': 'application/json' },
    data: '{"PRIVATE_VALUE":',
  });
  expect(malformed.status()).toBe(400);
  expect(await malformed.json()).toMatchObject({
    code: 'bad_request',
    error: 'Invalid JSON body.',
    requestId: malformed.headers()['x-request-id'],
  });
  for (const headers of [{ Origin: 'https://other.invalid' }, { 'Sec-Fetch-Site': 'same-site' }] as Record<
    string,
    string
  >[]) {
    const denied = await request.post(url, { data: {}, headers });
    expect(denied.status()).toBe(403);
    expect((await denied.json()).code).toEqual('forbidden');
  }
  const schema = await (await request.get('/api/v1/openapi.json')).json();
  expect(schema.paths['/renders/{id}/map'].get.operationId).toBe('renderMap');
  for (const data of [
    { preset: 'missing' },
    { settings: { studio: { column: 3 } } },
    { settings: { imageRotations: { unknown: 90 } } },
    { settings: { fontSizePx: 5, studio: { targetSheets: 1, minFontSizePx: 6 } } },
    { settings: { studio: { columns: 3 }, readingOrder: 'quadrants' } },
  ]) {
    const error = await request.post(url, { data });
    expect(error.status()).toBe(422);
    expect((await error.json()).requestId).toEqual(error.headers()['x-request-id']);
  }
  expect((await request.post(url, { data: { revision: 1000 } })).status()).toBe(409);
  const start = await request.post(url, {
    data: { preset: 'notes', settings: { studio: { minFontSizePx: 10 }, rich: { notes: 'section' } } },
  });
  const done = await poll(request, (await start.json()).id);
  expect(done.proof.sheets).toBeGreaterThan(1);
  expect(done.proof.findings).toContainEqual(expect.objectContaining({ code: 'budget' }));
  const text = visibleText(await (await request.get(done.pdf)).body());
  expect(text).toContain('SENTINEL');
  expect(text.replace(/\s/g, '')).toContain('HIDDENREFERENCE');
  expect(text).not.toMatch(/return to reference/i);
});

// Exercise the exported PDF with an independent rasterizer. Check actual
// white space at every crease, including when there is no visible guide.
test('fold guides overlay the printed Letter page without displacing ink', async ({ request }) => {
  const doc = await (
    await request.post('/api/v1/books', {
      multipart: {
        file: {
          ...file(),
          buffer: Buffer.from(
            '# PRINT PROOF\n\n' +
              'Heavy lines, ascenders, accents and descenders test geometry. Green fog glows quietly. Edges matter every single time. '.repeat(
                400,
              ),
          ),
        },
      },
    })
  ).json();
  const width = 2448,
    height = 3168; // US Letter at 288 dpi
  async function raster(columns: number, rows: number, borderStyle: string) {
    const response = await request.post(doc.inspect + '/renders', {
      data: {
        preset: 'pocket',
        settings: { marginMm: 5, foldGapMm: 4, borderStyle, studio: { columns, rows, foldPattern: 'all' } },
      },
    });
    const done = await poll(request, (await response.json()).id);
    expect(done.proof.coverage).toMatchObject({ complete: true, overflows: 0 });
    if (borderStyle === 'solid') expect(done.proof.composition).toMatchObject({ passes: 0, reused: true });
    const file = await (await request.get(done.pdf)).body();
    const pgm = execFileSync('pdftoppm', ['-gray', '-singlefile', '-r', '288', '-'], {
      input: file,
      maxBuffer: 10 * 1024 * 1024,
    });
    const header = 'P5\n' + width + ' ' + height + '\n255\n';
    expect(pgm.subarray(0, header.length).toString()).toBe(header);
    return pgm.subarray(header.length);
  }
  for (const [columns, rows] of [
    [2, 3],
    [3, 3],
    [4, 4],
  ]) {
    const plain = await raster(columns, rows, 'none');
    const lined = await raster(columns, rows, 'solid');
    const xInk = new Uint8Array(width),
      yInk = new Uint8Array(height);
    const dx = new Uint32Array(width),
      dy = new Uint32Array(height);
    let unexpected = 0;
    for (let i = 0; i < plain.length; i++) {
      const x = i % width,
        y = Math.floor(i / width);
      if (plain[i] < 180) xInk[x] = yInk[y] = 1;
      if (plain[i] === lined[i]) continue;
      dx[x]++;
      dy[y]++;
      if (
        Math.abs(x - (Math.round((x * columns) / width) * width) / columns) > 3 &&
        Math.abs(y - (Math.round((y * rows) / height) * height) / rows) > 3
      )
        unexpected++;
    }
    expect(unexpected).toBe(0);
    for (const [ink, changes, divisions] of [
      [xInk, dx, columns],
      [yInk, dy, rows],
    ] as const) {
      const mm = 288 / 25.4;
      expect(ink.indexOf(1) / mm).toBeGreaterThan(4.65);
      expect((ink.length - 1 - ink.lastIndexOf(1)) / mm).toBeGreaterThan(4.65);
      for (let k = 1; k < divisions; k++) {
        const crease = (k * ink.length) / divisions;
        const left = crease - 1 - ink.lastIndexOf(1, crease - 1),
          right = ink.indexOf(1, crease) - crease;
        expect(Math.min(left, right) / mm).toBeGreaterThan(1.65);
        expect(Math.max(left, right) / mm).toBeLessThan(4.5);
        const line = [-3, -2, -1, 0, 1, 2].filter((i) => changes[crease + i] > 500);
        expect(line.length).toBeGreaterThanOrEqual(2);
        expect(Math.abs((line[0] + line.at(-1)! + 1) / 2)).toBeLessThanOrEqual(0.5);
      }
    }
  }
});

test('Review images batches a filtered group in one reversible edit and keeps spoilers blurred', async ({
  page,
  request,
}) => {
  const fixture = zip({
    ...syntheticEntries,
    'OEBPS/text/one.xhtml': xhtml(
      '<h1>Charts</h1>' + '<p>Near a bend.</p><img src="../images/landscape.svg"/>'.repeat(3),
    ),
    'OEBPS/text/two.xhtml': xhtml('<p>End</p>'),
  });
  await page.goto('/');
  await page
    .getByLabel('Import book', { exact: true })
    .setInputFiles({ name: 'charts.epub', mimeType: 'application/epub+zip', buffer: fixture });
  const first = await ready(page, request);
  await page.getByLabel('Spoiler-free mode').click();
  await page.setViewportSize({ width: 360, height: 740 });
  await expect(page.getByRole('button', { name: 'Open tools', exact: true })).toBeVisible();
  await tab(page, 'Content');
  const open = page.getByRole('button', { name: /Review images/ });
  await open.click();
  const gallery = page.locator('.artwork-gallery');
  const select = async (label: string, option: string) => {
    await gallery.getByRole('combobox', { name: label }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };
  await select('Filter images', 'Repeated');
  await expect(gallery.locator('.contact-sheet button')).toHaveCount(3);
  const photo = gallery.locator('img').first();
  await expect.poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(photo).toHaveCSS('filter', /blur/);
  expect(await photo.evaluate((el) => Math.abs(el.clientWidth - el.clientHeight))).toBeLessThanOrEqual(1);
  expect(await gallery.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await gallery.getByText('Select shown (3)').click();
  await expect(gallery.getByRole('status')).toContainText('3 selected');
  await select('Group layout', 'Inline');
  await select('Group orientation', '90° right');
  await gallery.getByRole('button', { name: 'Update draft' }).click();
  await expect(gallery).toHaveCount(0);
  await expect(preview(page)).toHaveAttribute('data-render-id', first.id);
  await tab(page, 'Layout');
  await page.getByRole('button', { name: 'Undo edit' }).click();
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Redo edit' }).click();
  const next = await apply(page, request, first.id);
  expect(Object.values(next.settings.imageRotations)).toEqual([90, 90, 90]);
  expect(Object.values(next.settings.imageTreatments)).toEqual(
    Array(3).fill({ kind: 'image', layout: 'inline' }),
  );
});

test('print check recommendations only update the draft and its portable report contains no prose', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles(file());
  const first = await ready(page, request);
  await page.getByText('Margins & folds', { exact: true }).click();
  const margin = page.getByLabel('Page margins', { exact: true });
  await margin.fill('1');
  await margin.blur();
  const second = await apply(page, request, first.id);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Print check').click();
  const download = page.waitForEvent('download');
  await button('Download print check · JSON').click();
  const report = await (await import('node:fs/promises')).readFile(await (await download).path(), 'utf8');
  expect(report).not.toMatch(/SENTINEL|printed books|REFERENCE/);
  expect(
    JSON.parse(report).findings.find((f: { code: string }) => f.code === 'edges').suggestion.settings,
  ).toEqual({ marginMm: 3 });
  await button('Set outer margin to 3 mm in draft').click();
  await expect(margin).toHaveValue('3');
  await expect(preview(page)).toHaveAttribute('data-render-id', second.id);
  await button('Undo edit').click();
  await expect(margin).toHaveValue('1');
});

test('low-resolution artwork links to the group editor and has the same checks in booklets', async ({
  page,
  request,
}) => {
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 42, height: 57, channels: 3, background: '#4b7663' } })
    .png()
    .toBuffer();
  const fixture = zip({
    ...syntheticEntries,
    'OEBPS/book.opf': syntheticEntries['OEBPS/book.opf']
      .replace('images/landscape.svg', 'images/sample.png')
      .replace('image/svg+xml', 'image/png'),
    'OEBPS/images/sample.png': png,
    'OEBPS/text/one.xhtml': xhtml(
      '<h1>Map</h1><p>Caption</p><img src="../images/sample.png"/><p>Along a ridge.</p>',
    ),
    'OEBPS/text/two.xhtml': xhtml('<p>End</p>'),
  });
  await page.goto('/');
  await page
    .getByLabel('Import book', { exact: true })
    .setInputFiles({ name: 'map.epub', mimeType: 'application/epub+zip', buffer: fixture });
  const first = await ready(page, request);
  await page.getByRole('button', { name: 'Print check', exact: true }).click();
  await page.getByRole('button', { name: 'Review low-resolution images', exact: true }).click();
  const gallery = page.locator('.artwork-gallery');
  await expect(gallery.locator('.gallery-ppi')).toContainText('ppi');
  await gallery.getByText('Select shown (1)').click();
  await gallery.getByRole('combobox', { name: 'Group layout' }).click();
  await page.getByRole('option', { name: 'Flourish', exact: true }).click();
  await gallery.getByRole('button', { name: 'Update draft' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const updated = await apply(page, request, first.id);
  expect(updated.result?.imageRegions?.[0].ppi).toBeGreaterThan(first.result.imageRegions[0].ppi);
  const url = '/api/v1/books/' + first.documentId;
  const submitted = await request.post(url + '/renders', {
    data: { preset: 'signature', settings: { imageLayout: 'cell' } },
  });
  const job = await poll(request, (await submitted.json()).id);
  expect(job.proof.findings).toContainEqual(expect.objectContaining({ code: 'resolution' }));
  const images = await (await request.get(url + '?view=images&renderId=' + job.id)).json();
  expect(images.items[0]).toMatchObject({ lowResolution: true, occurrences: 1, layout: 'cell' });
  expect(images.items[0].ppi).toBeLessThan(120);
});

test('CLI retries one import, compares private proofs, protects downloads and closes feedback', async ({
  baseURL,
}, testInfo) => {
  const run = (...args: string[]) =>
    JSON.parse(
      execFileSync(process.execPath, ['tools/book.mjs', '--server', baseURL!, ...args], {
        encoding: 'utf8',
        env: { ...process.env, MICROBOOK_TOKEN: '' },
      }),
    );
  const key = randomUUID();
  const make = ['make', 'tests/fixtures/classic-duplex.txt', '--preset', 'pocket', '--key', key];
  const x = run(...make);
  expect(x.proof.coverage.complete).toBe(true);
  expect(run(...make).id).toBe(x.id);
  const first = run('map', x.id, '--sheet', '1');
  expect(first.nextOffset).toBeNull();
  expect(first.items).toHaveLength(32);
  const out = testInfo.outputPath('download.pdf');
  const y = run('render', x.bookId, '--base', x.id, '--grid', '3x3', '--out', out, '--keep');
  expect(y.kept).toBe(true);
  expect(y.proof.grid).toMatchObject({ rows: 3, columns: 3 });
  expect(run('compare', x.id, y.id).map((j: { id: string }) => j.id)).toEqual([x.id, y.id]);
  const { readFile } = await import('node:fs/promises');
  const pdf = await readFile(out);
  expect(pdf.subarray(0, 4).toString()).toBe('%PDF');
  expect(() => run('download', x.id, '--out', out)).toThrow();
  expect(await readFile(out)).toEqual(pdf);
  const issue = run(
    'report',
    '--category',
    'layout',
    '--message',
    'Outer margin',
    '--render',
    y.id,
    '--sheet',
    '1',
  );
  expect(run('resolve', issue.id).status).toBe('resolved');
  expect(run('reopen', issue.id).status).toBe('open');
});

test('numbered lists leave the printed progress label clear at the start of a cell', async ({ request }) => {
  const items = Array.from({ length: 380 }, (_, i) => '<li>Entry ' + (i + 1) + '</li>').join('');
  const buffer = zip({
    ...syntheticEntries,
    'OEBPS/text/one.xhtml': xhtml('<ol>' + items + '</ol>'),
    'OEBPS/text/two.xhtml': xhtml('<p>The end.</p>'),
  });
  const book = await (
    await request.post('/api/v1/books', {
      multipart: { file: { name: 'list.epub', mimeType: 'application/epub+zip', buffer } },
    })
  ).json();
  const job = await (
    await request.post(book.inspect + '/renders', {
      data: {
        settings: {
          fontSizePx: 10,
          positionHeaders: true,
          borderStyle: 'none',
          rich: { sheetHeaders: 'off', contents: 'none' },
        },
      },
    })
  ).json();
  const done = await poll(request, job.id);
  const result = (await (await request.get('/api/renders/' + job.id)).json()).result;
  const input = await (await request.get(done.pdf)).body();
  const bbox = execFileSync('pdftotext', ['-raw', '-bbox', '-', '-'], { input, encoding: 'utf8' });
  const pages = bbox.split('<page ').slice(1);
  let seen = 0;
  for (const cell of result.cells) {
    const box = cell.positionHeader;
    if (!box || !/^\d+\./.test(cell.printedText)) continue;
    const words = Array.from(
      pages[cell.page].matchAll(
        /<word xMin="([^"]+)" yMin="([^"]+)" xMax="([^"]+)" yMax="([^"]+)">([^<]+)<\/word>/g,
      ),
    );
    const firstLine = words.filter(
      ([, left, top, , bottom]) =>
        Number(left) >= box.x - 0.1 &&
        Number(left) < cell.x + cell.width &&
        (+top + +bottom) / 2 >= box.y &&
        (+top + +bottom) / 2 < box.y + box.height,
    );
    const marker = firstLine.find((w) => /^\d+\.$/.test(w[5]));
    expect(marker).toBeTruthy();
    expect(Number(marker![1])).toBeGreaterThan(box.x + box.width);
    seen++;
  }
  expect(seen).toBeGreaterThanOrEqual(3);
});
