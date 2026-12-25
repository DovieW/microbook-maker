import { test, expect } from '@playwright/test';

const library = [
  {
    id: 'sample',
    metadata: { title: 'Sample book', author: 'Reader' },
    createdAt: '2026-01-01T00:00:00Z',
    originalName: 'sample.txt',
    format: 'txt',
    renders: [],
  },
];

for (const failure of ['stall', 'truncated JSON', 'gateway']) {
  test(`History recovers from ${failure} without a reload`, async ({ page }) => {
    let calls = 0;
    await page.route('**/api/documents', async (route) => {
      if (++calls > 1) return route.fulfill({ json: library });
      if (failure === 'stall') return;
      if (failure === 'gateway') return route.fulfill({ status: 503 });
      await route.fulfill({ contentType: 'application/json', body: '[{"id":' });
    });
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('article.book-row')).toContainText('Sample book', { timeout: 10000 });
    expect(calls).toBe(2);
    await expect(page.getByText('Loading books…')).toHaveCount(0);
  });
}

test('History stops retrying while offline and reloads on reconnect', async ({ page }) => {
  let calls = 0;
  await page.route('**/api/documents', (route) =>
    ++calls <= 2 ? route.abort('internetdisconnected') : route.fulfill({ json: library }),
  );
  await page.goto('/');
  const history = page.getByRole('tabpanel', { name: 'History' });
  await expect(history.getByRole('button', { name: 'Retry' })).toBeVisible();
  expect(calls).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(history.locator('article.book-row')).toContainText('Sample book');
  expect(calls).toBe(3);
});
