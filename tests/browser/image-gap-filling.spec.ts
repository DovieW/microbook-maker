import { expect, test, type APIRequestContext } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { defaultSettings, newRichFeatures } from '@microbook/core';
// @ts-expect-error fixture writer
import { syntheticEntries, zip, xhtml } from '../../tools/fixtures.mjs';

test('full-cell charts keep plain source credits and fill preceding space with prose', async ({
  request,
}) => {
  const fixture = zip({
    ...syntheticEntries,
    'OEBPS/text/one.xhtml': xhtml(
      '<p>Opening paragraph.</p><img src="../images/landscape.svg"/><p>Principal sources: Example research institute</p><p>Literacy Rates by Country[56]</p><img src="../images/landscape.svg"/><p>Source: Example census</p>',
    ),
    'OEBPS/text/two.xhtml': xhtml(
      '<p>' +
        'Following prose remains readable and complete. '.repeat(120) +
        '</p><h1>Next chapter</h1><p>Ending.</p>',
    ),
  });
  const uploaded = await request.post('/api/documents', {
    multipart: { file: { name: 'chart-credits.epub', mimeType: 'application/epub+zip', buffer: fixture } },
  });
  expect(uploaded.ok()).toBe(true);
  const doc = await uploaded.json();
  const detail = await (await request.get(`/api/documents/${doc.id}`)).json();
  const images = detail.blocks.filter((b: any) => b.kind === 'image');
  const credits = detail.blocks.filter((b: any) =>
    b.inlines.some((i: any) => /Principal sources:|Literacy Rates|Source: Example/.test(i.text)),
  );
  const prose = detail.blocks.find((b: any) =>
    b.inlines.some((i: any) => i.text.startsWith('Following prose')),
  );
  const settings = {
    ...defaultSettings(),
    imageLayout: 'cell',
    rich: { ...newRichFeatures(), contents: 'none', openingImageOrder: 'text-first' },
  };
  const render = async (order: string, fillImageSpace?: boolean) => {
    const response = await request.post(`/api/documents/${doc.id}/renders`, {
      data: {
        settings: { ...settings, fillImageSpace, rich: { ...settings.rich, openingImageOrder: order } },
      },
    });
    expect(response.ok()).toBe(true);
    let job = await response.json();
    await expect
      .poll(
        async () => {
          job = await (await request.get(`/api/renders/${job.id}`)).json();
          return job.status;
        },
        { timeout: 60000 },
      )
      .toBe('completed');
    return job;
  };
  const first = await render('text-first');
  const owner = (job: any, id: string) => job.result.cells.find((c: any) => c.blockIds.includes(id));
  expect(owner(first, prose.id).index).toBeLessThan(owner(first, images[0].id).index);
  for (let i = 0; i < credits.length; i++)
    expect(owner(first, credits[i].id).index).toBe(owner(first, images[i < 2 ? 0 : 1].id).index);
  expect(first.result.coverage.complete).toBe(true);
  expect(first.result.coverage.overflows).toBe(0);
  const heading = detail.blocks.find((b: any) => b.kind === 'heading');
  // Text can use the tail of a chart cell. Its heading must still follow
  // both figures and every credit, even when they share a cell.
  const sequence = [...new Set(first.result.cells.flatMap((c: any) => c.blockIds))];
  expect(sequence.filter((id) => [...images, ...credits, heading].some((b) => b.id === id))).toEqual([
    images[0].id,
    credits[0].id,
    credits[1].id,
    images[1].id,
    credits[2].id,
    heading.id,
  ]);
  expect(owner(first, images[1].id).index).toBe(owner(first, images[0].id).index + 1);
  expect(owner(first, images[0].id).blockIds).toContain(prose.id);
  const source = await render('source');
  expect(owner(source, prose.id).index).toBeGreaterThan(owner(source, images[0].id).index);
  expect(source.result.coverage.complete).toBe(true);
  expect(owner(source, prose.id).index).toBe(owner(source, images[1].id).index);
  expect(source.result.coverage.overflows).toBe(0);
  const unfilled = await render('source', false);
  expect(owner(unfilled, prose.id).index).toBeGreaterThan(owner(unfilled, images[1].id).index);
  expect(unfilled.result.coverage.complete).toBe(true);
});

async function proof(request: APIRequestContext, body: string, urls = 'hidden') {
  const file = zip({
    ...syntheticEntries,
    'OEBPS/text/one.xhtml': xhtml(body),
    'OEBPS/text/two.xhtml': xhtml('<h1>New chapter</h1><p>New paragraph.</p>'),
  });
  const doc = await (
    await request.post('/api/v1/books', {
      multipart: { file: { name: 'chapter-tail.epub', mimeType: 'application/epub+zip', buffer: file } },
    })
  ).json();
  const submitted = await request.post(doc.inspect + '/renders', {
    data: {
      settings: {
        imageLayout: 'two-cells',
        rich: {
          contents: 'none',
          sheetHeaders: 'off',
          openingImageOrder: 'text-first',
          clickableLinks: true,
          urls,
        },
      },
    },
  });
  const id = (await submitted.json()).id;
  await expect
    .poll(async () => (await (await request.get('/api/v1/renders/' + id)).json()).status)
    .toBe('completed');
  const result = (await (await request.get('/api/renders/' + id)).json()).result;
  return { id, result };
}
test('a short chapter tail uses the open cell before a full spread without pulling in the next chapter', async ({
  request,
}) => {
  const { result } = await proof(
    request,
    '<img src="../images/landscape.svg"/><p>First sentence.</p><img src="../images/landscape.svg"/><p>Closing passage of the first section.</p>',
  );
  expect(result.cells.filter((c: { blank?: boolean }) => c.blank)).toEqual([]);
  expect(result.cells[0].span).toBe(2);
  expect(result.cells[2].text).toContain('First sentence');
  expect(result.cells[3].text).toContain('Closing passage');
  expect(result.cells[4].span).toBe(2);
  expect(result.cells[6].text).toContain('New chapter');
  expect(result.coverage).toMatchObject({ complete: true, overflows: 0 });
});

test('linked pictures are clickable without link labels and keep requested URLs on the spread', async ({
  request,
}) => {
  const url = 'https://example.org/chart';
  const picture = '<a href="' + url + '"><img src="../images/landscape.svg" alt="Study graph"/></a>';
  const body = picture + '<p>Before.</p>' + picture + '<p>End of chapter.</p>';
  const { id, result } = await proof(request, body);
  const pdf = await (await request.get('/api/renders/' + id + '/pdf')).body();
  const visible = execFileSync('pdftotext', ['-raw', '-', '-'], { input: pdf, encoding: 'utf8' });
  expect(visible).not.toMatch(/Study graph|Image link|example\.org/);
  expect(execFileSync('pdfinfo', ['-url', '-'], { input: pdf, encoding: 'utf8' })).toContain(url);
  expect(result.cells[3].text).toContain('End of chapter');
  const printed = (await proof(request, body, 'inline')).result;
  for (const index of [0, 4]) {
    const owner = printed.cells[index];
    expect(owner.span).toBe(2);
    expect(owner.blockIds).toContain('generated-image-link-' + owner.blockIds[0]);
    expect(owner.printedText).toContain(url);
  }
  expect(printed.cells[6].text).toContain('New chapter');
});

test('a single paragraph shared before a spread has exact source ranges and no duplicate words', async ({
  request,
}) => {
  const image = '<img src="../images/landscape.svg"/>';
  const words = Array.from({ length: 80 }, (_, i) => 'word' + i).join(' ');
  const { id, result } = await proof(request, image + '<p>' + words + '</p>' + image);
  const [a, b] = result.cells.slice(2, 4);
  expect([a.text, b.text].every((t) => t.length > 40)).toBe(true);
  expect(a.text + b.text).toBe(words);
  expect(a.ranges[0].end).toBe(b.ranges[0].start);
  expect(b.ranges[0].end).toBe(words.length);
  const input = await (await request.get('/api/renders/' + id + '/pdf')).body();
  expect(
    execFileSync('pdftotext', ['-raw', '-', '-'], { input, encoding: 'utf8' }).match(/word\d+/g),
  ).toEqual(words.split(' '));
});
