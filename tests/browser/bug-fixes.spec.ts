import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import fs from 'node:fs/promises';
import { ready, upload, tab, applied, preview, jump } from './helpers';

async function pdfSample(pages = 32) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('History download sample');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let n = 1; n <= pages; n++)
    pdf.addPage([240, 360]).drawText(`SOURCE PAGE ${n}`, { x: 20, y: 200, font, size: 16 });
  return { name: 'history.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

test('numeric settings accept normal keyboard entry and revert incomplete invalid input on blur', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await upload(page);
  await ready(page);
  await page.getByRole('button', { name: 'Rich', exact: true }).click();
  await ready(page);
  const line = page.getByLabel('Line height', { exact: true });
  await line.click();
  await line.press('Control+A');
  await line.pressSequentially('0.5', { delay: 50 });
  await expect(line).toHaveValue('0.5');
  const size = page.getByLabel('Text size in CSS pixels', { exact: true });
  await size.click();
  await size.press('Control+A');
  await size.pressSequentially('10', { delay: 50 });
  await expect(size).toHaveValue('10');
  await applied(page);
  const result = await ready(page, request);
  expect(result.settings).toMatchObject({ lineHeight: 0.5, fontSizePx: 10 });
  await line.fill('0');
  await expect(line).toHaveValue('0');
  await line.blur();
  await expect(line).toHaveValue('0.5');
  await expect(page.getByRole('button', { name: 'Apply', exact: true })).toBeDisabled();
});

test('changing preview loading preserves manual scroll without replaying an old jump', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles(await pdfSample());
  const id = await ready(page);
  await page.locator('.pdf-viewport:visible').evaluate((node) => {
    const second = node.querySelector<HTMLElement>('.page[data-page-number="2"]')!;
    node.scrollTop = second.offsetTop + 20;
  });
  await expect(page.getByLabel('Printed side', { exact: true })).toHaveValue('2');
  await page.getByText('Advanced', { exact: true }).click();
  for (const mode of ['Load everything', 'Preload ahead', 'As you scroll']) {
    await page.getByRole('combobox', { name: 'Preview loading', exact: true }).click();
    // Labels are deliberately selected by prefix for the preload option's explanatory suffix.
    await page.getByRole('option', { name: new RegExp(`^${mode}`) }).click();
    await ready(page);
    await expect(preview(page)).toHaveAttribute('data-render-id', id);
    await expect(page.getByLabel('Printed side', { exact: true })).toHaveValue('2');
  }
});

test('failed PDF imports preserve a kept view; History downloads current and kept PDFs without opening or rendering', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles(await pdfSample());
  const first = await ready(page, request);
  await request.patch(`/api/renders/${first.id}`, { data: { saved: true, label: 'Original PDF' } });
  await page.getByRole('combobox', { name: 'Size per PDF page', exact: true }).click();
  await page.getByRole('option', { name: '4 cells (2 × 2)', exact: true }).click();
  await applied(page);
  const current = await ready(page, request);
  await tab(page, 'History');
  const row = page.locator('.book-row.current');
  await row.getByText('Kept versions', { exact: true }).click();
  await row.getByRole('button', { name: 'Original PDF', exact: true }).click();
  await ready(page);
  await page.getByLabel('Import book', { exact: true }).setInputFiles({
    name: 'broken.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-invalid'),
  });
  await expect(page.getByRole('alert').filter({ hasText: 'Could not read this PDF' })).toBeVisible();
  await expect(preview(page)).toHaveAttribute('data-render-id', first.id);
  await expect(page.getByRole('button', { name: 'Return to current', exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Size per PDF page', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Return to current', exact: true }).click();
  await expect(preview(page)).toHaveAttribute('data-render-id', current.id);
  await page.getByLabel('PDF page padding', { exact: true }).fill('3');
  await tab(page, 'History');
  await row.getByText('Kept versions', { exact: true }).click();
  let renders = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/renders')) renders++;
  });
  for (const [label, id] of [
    ['Download History download sample', current.id],
    ['Download version Original PDF', first.id],
  ]) {
    const event = page.waitForEvent('download');
    await row.getByRole('button', { name: label, exact: true }).click();
    const download = await event;
    expect(download.suggestedFilename()).toBe('History download sample.pdf');
    expect(
      (await fs.readFile((await download.path())!)).equals(
        await (await request.get(`/api/renders/${id}/pdf`)).body(),
      ),
    ).toBe(true);
    await expect(page.getByLabel('Find book')).toBeVisible();
    await expect(preview(page)).toHaveAttribute('data-render-id', current.id);
  }
  expect(renders).toBe(0);
  await tab(page, 'Layout');
  await expect(page.getByLabel('PDF page padding', { exact: true })).toHaveValue('3');
  await expect(page.getByRole('button', { name: /^(Apply|Retry)$/ })).toBeEnabled();
});

test('History offers a download on every book and disables it until a PDF exists', async ({
  page,
  request,
}) => {
  const documents = await (await request.get('/api/documents')).json();
  const empty = {
    id: 'no-completed-pdf',
    metadata: { title: 'Waiting for first PDF', author: '' },
    originalName: 'waiting.pdf',
    format: 'pdf',
    createdAt: new Date().toISOString(),
    renders: [],
  };
  await page.route('**/api/documents', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ json: [...documents, empty] }) : route.continue(),
  );
  await page.goto('/');
  const book = page
    .locator('.book-row')
    .filter({ has: page.locator('.book-open').filter({ hasText: 'Waiting for first PDF' }) });
  await expect(
    book.getByRole('button', { name: 'Download Waiting for first PDF', exact: true }),
  ).toBeDisabled();
  await expect(page.locator('.book-row-main .history-download')).toHaveCount(documents.length + 1);
  await page.getByLabel('Find book').fill('History download sample');
  await page.screenshot({ path: '.artifacts/bug-fixes-history-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole('button', { name: 'Open tools', exact: true }).click();
  await page.screenshot({ path: '.artifacts/bug-fixes-history-mobile.png' });
});

test('preloading follows a distant jump without drawing every skipped side', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles(await pdfSample(32 * 16));
  await ready(page);
  const view = preview(page);
  const drawn = (n: number) => view.locator(`.page[data-page-number="${n}"] canvas`);
  await expect(drawn(10)).toHaveCount(1);
  await expect(drawn(11)).toHaveCount(0);
  await jump(page, 7);
  await expect(drawn(13)).toHaveCount(1);
  const seen = await view.evaluateHandle((holder) => {
    const sides = new Set<number>();
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (!(record.target instanceof HTMLElement)) continue;
        const page = record.target.closest<HTMLElement>('.page');
        if (
          page &&
          Array.from(record.addedNodes).some(
            (node) => node instanceof Element && node.matches('.canvasWrapper,canvas'),
          )
        )
          sides.add(Number(page.dataset.pageNumber));
      }
    });
    observer.observe(holder, { childList: true, subtree: true });
    return { sides, observer };
  });
  await jump(page, 25);
  await expect(drawn(31)).toHaveCount(1);
  const requested = await seen.evaluate(({ sides, observer }) => {
    observer.disconnect();
    return [...sides];
  });
  expect(requested).toContain(31);
  expect(requested.filter((n) => n >= 15 && n < 22)).toEqual([]);
  await jump(page, 1);
  await expect(drawn(1)).toHaveCount(1);
  await expect(view.locator('.page[data-page-number="1"] .textLayer span').first()).toBeVisible();
});
