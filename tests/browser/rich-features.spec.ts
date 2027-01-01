import { test, expect } from '@playwright/test';
import { preview, ready } from './helpers';
// @ts-expect-error fixture generator
import { richEntries, richFixture } from '../../tools/rich-fixture.mjs';
// @ts-expect-error fixture generator
import { xhtml, zip } from '../../tools/fixtures.mjs';

const guideContentsFixture = () =>
  zip({
    ...richEntries,
    'OEBPS/book.opf': richEntries['OEBPS/book.opf']
      .replace(
        '</manifest>',
        '<item id="guide-toc" href="text/contents.xhtml" media-type="application/xhtml+xml"/></manifest>',
      )
      .replace('<spine>', '<spine><itemref idref="guide-toc"/>')
      .replace('</package>', '<guide><reference type="toc" href="text/contents.xhtml"/></guide></package>'),
    'OEBPS/text/contents.xhtml': xhtml(
      '<h1>Contents</h1><p><a href="one.xhtml#chapter1">First chapter</a></p>',
    ),
  });

test('generated contents stay at the front and can be excluded from the Contents tab', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles({
    name: 'guide-contents.epub',
    mimeType: 'application/epub+zip',
    buffer: guideContentsFixture(),
  });
  const initial = await ready(page, request);
  const documentResponse = await request.get(`/api/documents/${initial.documentId}`);
  const document = await documentResponse.json();
  await page.getByRole('tab', { name: 'Content', exact: true }).click();
  const include = page.getByRole('checkbox', { name: 'Include Contents', exact: true });
  await expect(include).toBeChecked();
  const row = page.locator('.contents-row').filter({ has: include });
  await expect(row).not.toContainText('Not in preview');
  await row.locator('.contents-jump').click();
  await expect(row).toHaveClass(/selected/);
  await expect(row.locator('.section-mini-preview canvas')).toBeVisible();
  await expect(row.locator('.section-preview-loading')).toHaveCount(0);
  const contentsSection = document.blocks.find((block: any) => block.tocContent).sectionId;
  const contentsRegion = initial.result.sectionRegions.find(
    (region: any) => region.sectionId === contentsSection,
  );
  const previewCell = initial.result.cells.find(
    (cell: any) =>
      cell.page === contentsRegion.page &&
      contentsRegion.x >= cell.x &&
      contentsRegion.x < cell.x + cell.width &&
      contentsRegion.y >= cell.y &&
      contentsRegion.y < cell.y + cell.height,
  );
  const canvasRatio = await row
    .locator('.section-mini-preview canvas')
    .evaluate((canvas: HTMLCanvasElement) => canvas.height / canvas.width);
  expect(canvasRatio).toBeCloseTo(
    Math.min(contentsRegion.height, previewCell.width * 0.65) / previewCell.width,
    2,
  );
  await expect(preview(page).locator('.section-hit.selected')).toHaveCount(1);
  const position = page.getByLabel('Position of Contents', { exact: true });
  await expect(position).toBeDisabled();
  const firstTarget = document.blocks.find((block: any) =>
    block.anchorKeys?.includes(document.navigation[0].targetKey),
  );
  const sidebarOrder = await page
    .locator('.contents-list [data-content-token]')
    .evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.contentToken));
  expect(sidebarOrder.indexOf(contentsSection)).toBeLessThan(sidebarOrder.indexOf(firstTarget.sectionId));
  const contentsCell = initial.result.cells.find((cell: any) =>
    cell.blockIds.includes('generated-toc-title'),
  );
  const firstReadingCell = initial.result.cells.find((cell: any) => cell.blockIds.includes(firstTarget.id));
  expect(contentsCell.index).toBeLessThanOrEqual(firstReadingCell.index);
  await include.uncheck();
  await expect(include).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const render = await ready(page, request);
  expect(render.settings.rich.contents).toBe('none');
});
test('Rich books omit notes and print references by default and restore them on request', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page
    .getByLabel('Import book', { exact: true })
    .setInputFiles({ name: 'rich.epub', mimeType: 'application/epub+zip', buffer: richFixture() });
  const initial = await ready(page, request);
  expect(initial.settings.rich).toMatchObject({
    notes: 'off',
    urls: 'hidden',
    internalReferences: false,
    clickableLinks: true,
  });
  const text = initial.result.cells.map((cell: { printedText: string }) => cell.printedText).join(' ');
  expect(text).not.toMatch(/NOTE-BODY|Return to reference|example\.com|\[1\]|\[Sheet /i);
  expect(text).toContain('Later prose refers to the same note');
  await page.getByText('Links & notes', { exact: true }).click();
  await page.getByLabel('Note placement', { exact: true }).click();
  await page.getByRole('option', { name: 'After section' }).click();
  await page.getByLabel('Printed URLs', { exact: true }).click();
  await page.getByRole('option', { name: 'After link text' }).click();
  await page.getByLabel('Print internal link locations').check();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const render = await ready(page, request);
  expect(render.id).not.toBe(initial.id);
  expect(render.settings.rich.contents).toBe('compact');
  expect(render.result.destinations).toBeDefined();
  expect(render.result.coverage.complete).toBe(true);
  await page.route('**/rich-test-pdf.mjs', (r) =>
    r.fulfill({ path: 'node_modules/pdfjs-dist/build/pdf.mjs', contentType: 'text/javascript' }),
  );
  await page.route('**/rich-test-worker.mjs', (r) =>
    r.fulfill({ path: 'node_modules/pdfjs-dist/build/pdf.worker.min.mjs', contentType: 'text/javascript' }),
  );
  const result = await page.evaluate(async (id) => {
    const url = '/rich-test-pdf.mjs';
    const pdfjs = await import(/* @vite-ignore */ url);
    pdfjs.GlobalWorkerOptions.workerSrc = '/rich-test-worker.mjs';
    const task = pdfjs.getDocument({ url: '/api/renders/' + id + '/pdf' }),
      pdf = await task.promise;
    const outline = await pdf.getOutline();
    let text = '',
      links = 0,
      internal = 0;
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      text +=
        (await page.getTextContent()).items
          .filter((x: any) => 'str' in x)
          .map((x: any) => x.str)
          .join(' ') + '\n';
      for (const a of await page.getAnnotations()) {
        if (a.url) links++;
        if (a.dest) internal++;
      }
    }
    await task.destroy();
    return { outline, text, links, internal };
  }, render.id);
  expect(result.outline?.length).toBeGreaterThan(0);
  expect(result.links).toBeGreaterThan(0);
  expect(result.internal).toBeGreaterThan(0);
  expect(result.text).not.toContain('Return to reference');
  expect(result.text).toContain('NOTE-BODY');
  expect(result.text.match(/NOTE-BODY/g)).toHaveLength(1);
  expect(result.text).toContain('example.com/articles?edition=1#details');
  expect(result.text).toContain('Cell');
});

test('optional Rich formatting renders, reverts, and preserves PDF text', async ({ page, request }) => {
  await page.goto('/');
  await page
    .getByLabel('Import book', { exact: true })
    .setInputFiles({ name: 'features.epub', mimeType: 'application/epub+zip', buffer: richFixture() });
  const original = await ready(page, request);
  await page.getByText('Navigation & references', { exact: true }).click();
  await page.getByLabel('Chapter names in mini headers', { exact: true }).check();
  await expect(page.getByRole('button', { name: 'Revert changes', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Revert changes', exact: true }).click();
  await expect(page.getByLabel('Chapter names in mini headers', { exact: true })).not.toBeChecked();
  for (const notes of ['paragraph', 'book', 'source']) {
    const response = await request.post('/api/documents/' + original.documentId + '/renders', {
      data: {
        settings: {
          ...original.settings,
          rich: {
            ...original.settings.rich,
            notes,
            urls: 'book',
            pageReferences: 'boundaries',
            contentsDepth: 'all',
            bookmarkDepth: 'all',
            dropCaps: true,
            dropCapLines: 3,
            vectors: 'raster',
          },
        },
      },
    });
    expect(response.ok()).toBe(true);
    const job = await response.json();
    let completed: any;
    await expect
      .poll(
        async () => {
          completed = await (await request.get('/api/renders/' + job.id)).json();
          return completed.status;
        },
        { timeout: 60000 },
      )
      .toBe('completed');
    expect(completed.result.coverage.complete).toBe(true);
    expect(completed.result.coverage.overflows).toBe(0);
    expect(completed.result.navigation).toHaveLength(3);
  }
});

test('dense linked indexes fit after final printed destinations are filled', async ({ page, request }) => {
  // @ts-expect-error shared original fixture
  const { richEntries } = await import('../../tools/rich-fixture.mjs');
  // @ts-expect-error shared original fixture
  const { zip, xhtml } = await import('../../tools/fixtures.mjs');
  const fixture = zip({
    ...richEntries,
    'OEBPS/text/two.xhtml': xhtml(
      '<h1 id="chapter2">Chapter 2 Second</h1><ul>' +
        Array.from(
          { length: 700 },
          (_, i) =>
            `<li>Index entry ${i}: instruction-following criteria, <a href="one.xhtml#chapter1">Instruction-following criteria</a> and <a href="one.xhtml#sub">A subsection</a></li>`,
        ).join('') +
        '</ul><p>INDEX-END.</p>',
    ),
  });
  await page.goto('/');
  await page
    .getByLabel('Import book', { exact: true })
    .setInputFiles({ name: 'index.epub', mimeType: 'application/epub+zip', buffer: fixture });
  const render = await ready(page, request);
  expect(render.result.coverage.complete).toBe(true);
  expect(render.result.coverage.overflows).toBe(0);
  expect(render.result.cells.map((c: any) => c.text).join('')).toContain('INDEX-END.');
});
