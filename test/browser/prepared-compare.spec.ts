import { expect, test } from '@playwright/test';
import { comparisonFixture } from './e2eCompareFixture';

for (const width of [1600, 900])
  test(`prepared review skips parsing and rendering until diagnostics are requested at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const fixture = await comparisonFixture();
    let pptxRequests = 0,
      pdfRequests = 0,
      fontRequests = 0,
      writes = 0;
    const versions = ['a'.repeat(64), 'b'.repeat(64)];
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.route('https://fonts.googleapis.com/**', (r) =>
      r.fulfill({ contentType: 'text/css', body: '' }),
    );
    await page.route('**/testdata/cases/ready-fixture/**', (r) => {
      if (r.request().url().endsWith('.pptx')) {
        pptxRequests++;
        return r.fulfill({ body: fixture.pptx });
      }
      pdfRequests++;
      return r.fulfill({ contentType: 'application/pdf', body: fixture.pdf });
    });
    await page.route('**/api/**', (r) => {
      const u = new URL(r.request().url());
      const json = (data: unknown, status = 200) =>
        r.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
      if (u.pathname === '/api/testdata-files') return json(['ready-fixture']);
      if (u.pathname === '/api/test-files') return json({ files: ['ready-fixture'] });
      if (u.pathname.startsWith('/api/render-profile/')) {
        fontRequests++;
        return json({ fontProfile: null });
      }
      if (u.pathname === '/api/manual-review' && r.request().method() === 'POST') {
        writes++;
        return json({});
      }
      if (u.pathname.startsWith('/api/manual-review/'))
        return json({
          entries: [
            { test_file: 'ready-fixture', slide_idx: 0, note: 'Existing note', verdict: 'unsure' },
          ],
        });
      if (u.pathname.startsWith('/api/evaluate/'))
        return json({
          slideCount: 2,
          avgSsim: 0.99,
          avgColorHistCorr: 1,
          cache: { hit: true },
          perSlide: versions.map((v, i) => ({
            slideIdx: i,
            ssim: 0.99,
            colorHistCorr: 1,
            needsReview: false,
            diffVersion: v,
            captureSize: { width: 400, height: 240 },
          })),
        });
      if (u.pathname.startsWith('/api/screenshot/') || u.pathname.startsWith('/api/diff/'))
        return r.fulfill({ contentType: 'image/png', body: fixture.png });
      return json({}, 404);
    });
    await page.goto('/test/pages/e2e-compare.html?file=ready-fixture&view=triple');
    const cards = page.locator('.slide-card');
    await expect(cards).toHaveCount(2);
    await expect(cards.first().locator('.slide-ssim')).toContainText('0.9900');
    await expect(cards.first().locator('img[alt="PPTX rendered slide 1"]')).toHaveAttribute(
      'src',
      `/api/screenshot/html/ready-fixture/0?v=${versions[0]}`,
    );
    await expect(page.locator('#__pptx-render-temp')).toHaveCount(0);
    expect([pptxRequests, pdfRequests, fontRequests]).toEqual([0, 0, 0]);
    const note = cards.first().locator('.manual-review input');
    await expect(note).toHaveValue('Existing note');
    await note.fill('Unsaved feedback');
    await page.selectOption('#view-mode', 'diff-first');
    await page.selectOption('#view-mode', 'triple');
    await expect(note).toHaveValue('Unsaved feedback');
    expect([pptxRequests, pdfRequests]).toEqual([0, 0]);
    await cards.first().locator('.slide-diagnostics > summary').click();
    await expect(page.locator('#sum-shape-count')).toHaveText('2');
    expect([pptxRequests, pdfRequests, fontRequests]).toEqual([1, 1, 0]);
    await expect(note).toHaveValue('Unsaved feedback');
    await cards.first().locator('.slide-diagnostics > summary').click();
    await cards.first().locator('.slide-diagnostics > summary').click();
    expect([pptxRequests, pdfRequests]).toEqual([1, 1]);
    expect(writes).toBe(0);
    expect(errors).toEqual([]);
  });
