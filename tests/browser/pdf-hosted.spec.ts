import { test, expect } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { tab } from './helpers';
import type { Page, APIRequestContext } from '@playwright/test';
async function ready(page: Page, request?: APIRequestContext) {
  const preview = page.locator(
    '[aria-label="Print preview"]:visible, [aria-label="Reading preview"]:visible',
  );
  await expect(page.locator('.print-action')).toBeEnabled({ timeout: 90000 });
  await expect(preview).toHaveAttribute('aria-busy', 'false');
  const id = (await preview.getAttribute('data-render-id'))!;
  return request ? (await request.get(`/api/renders/${id}`)).json() : id;
}
test('hosted PDF import and booklet generation stay in-browser', async ({ page }) => {
  test.skip(!process.env.MB_HOSTED_TEST, 'Run against the built hosted frontend harness');
  const pdf = await PDFDocument.create();
  pdf.setTitle('Hosted PDF sample');
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 5; i++)
    pdf.addPage([240, 360]).drawText(`PDF SOURCE ${i}`, { x: 20, y: 160, font, size: 20 });
  let cloudRequests = 0;
  page.on('request', (request) => {
    if (request.url().includes('/_cloud/print')) cloudRequests++;
  });
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles({
    name: 'sample.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await pdf.save()),
  });
  await ready(page);
  await expect(page.getByRole('button', { name: 'Basic', exact: true })).toBeDisabled();
  await page.getByRole('combobox', { name: 'Print format', exact: true }).click();
  await page.getByRole('option', { name: 'Bound booklet', exact: true }).click();
  await page.getByRole('button', { name: 'Apply', exact: true }).click();
  const id = await ready(page);
  const job = await page.evaluate(async (id) => (await fetch(`/api/renders/${id}`)).json(), id);
  expect(job.result.booklet).toMatchObject({ contentPages: 5, pageCount: 8 });
  await expect(page.getByRole('button', { name: 'Reading', exact: true })).toBeVisible();
  await tab(page, 'Pages');
  await page.getByRole('button', { name: /^Page 3 / }).click();
  await expect(page.locator('.section-mini-preview canvas')).toBeVisible();
  const bytes = await page.evaluate(
    async (id) => Array.from(new Uint8Array(await (await fetch(`/api/renders/${id}/pdf`)).arrayBuffer())),
    id,
  );
  expect((await PDFDocument.load(new Uint8Array(bytes))).getPageCount()).toBe(2);
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download PDF', exact: true }).click();
  expect((await downloadEvent).suggestedFilename()).toMatch(/\.pdf$/);
  await page.screenshot({ path: '.artifacts/pdf-hosted-ui.png' });
  await page.reload();
  await ready(page);
  await tab(page, 'Layout');
  await expect(page.getByRole('button', { name: 'Rich', exact: true })).toBeDisabled();
  expect(cloudRequests).toBe(0);
  expect(errors).toEqual([]);
});

test('hosted history backfills older jobs without losing a book or resending print data', async ({
  page,
}) => {
  test.skip(!process.env.MB_HOSTED_TEST, 'Run against the built hosted frontend harness');
  let requests = 0;
  page.on('request', (req) => {
    if (req.url().includes('/_cloud/print')) requests++;
  });
  await page.goto('/');
  await page.getByLabel('Import book', { exact: true }).setInputFiles({
    name: 'talk.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# Talk notes\n\n' + 'Pair each example with a concrete result. '.repeat(76)),
  });
  await ready(page);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await button('Layouts').click();
  await page.getByRole('button', { name: /Talk notes/ }).click();
  await button('Apply').click();
  const id = await ready(page);
  await button('Print check').click();
  await expect(page.getByRole('dialog')).toContainText('Target of 1 sheet met');
  await button('Close print check').click();
  const issued = requests;
  const n = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('microbook-temporary-v1');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const n = await new Promise<number>((resolve, reject) => {
      const tx = db.transaction('records', 'readwrite'),
        records = tx.objectStore('records');
      const keys = records.getAllKeys(IDBKeyRange.bound('summary:', 'summary:\uffff'));
      keys.onsuccess = () => keys.result.forEach((key) => records.delete(key));
      tx.oncomplete = () => resolve(keys.result.length);
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return n;
  });
  expect(n).toBeGreaterThanOrEqual(2);
  await page.reload();
  expect(await ready(page)).toBe(id);
  const rows = await page.evaluate(async () => (await fetch('/api/documents')).json());
  const entry = rows
    .flatMap((row: { renders: unknown[] }) => row.renders)
    .find((r: { id: string }) => r.id === id);
  expect(entry.result.sheets).toBe(1);
  expect(entry.result.cells).toBeUndefined();
  expect(rows[0].blocks).toBeUndefined();
  expect(requests).toBe(issued);
});
