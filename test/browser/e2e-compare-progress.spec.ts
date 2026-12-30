import { expect, test } from '@playwright/test';
import { comparisonFixture } from './e2eCompareFixture';

for (const width of [1600, 900])
  test(`triple view and per-slide progress preserve feedback at width ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 1000 });
    const fixture = await comparisonFixture();
    let phase = 0;
    const versions = ['a'.repeat(64), 'b'.repeat(64)];
    let reviewWrites = 0;
    let serverChecked = false;
    let sourceRequestedBeforeCheck = false;
    let finish!: () => void;
    const finalReady = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const metric = (slideIdx: number, ssim: number) => ({
      slideIdx,
      ssim,
      diffVersion: versions[slideIdx],
      colorHistCorr: 1,
      needsReview: ssim < 0.99,
    });
    await page.route('https://fonts.googleapis.com/**', (route) =>
      route.fulfill({ contentType: 'text/css', body: '' }),
    );
    await page.route('**/testdata/cases/progress-fixture/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('.pptx') && !serverChecked) sourceRequestedBeforeCheck = true;
      return route.fulfill({
        contentType: path.endsWith('.pptx')
          ? 'application/octet-stream'
          : path.endsWith('.pdf')
            ? 'application/pdf'
            : 'image/png',
        body: path.endsWith('.pptx')
          ? fixture.pptx
          : path.endsWith('.pdf')
            ? fixture.pdf
            : fixture.png,
      });
    });
    await page.route('**/api/**', async (route) => {
      const request = route.request(),
        url = new URL(request.url());
      const json = (value: unknown, status = 200) =>
        route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
      if (url.pathname === '/api/testdata-files') return json(['progress-fixture']);
      if (url.pathname === '/api/test-files') {
        if (width === 900) await new Promise((resolve) => setTimeout(resolve, 250));
        serverChecked = true;
        return json({ files: ['progress-fixture'] });
      }
      if (url.pathname.startsWith('/api/render-profile/')) return json({ fontProfile: null });
      if (url.pathname === '/api/manual-review' && request.method() === 'POST') {
        reviewWrites++;
        return json({});
      }
      if (url.pathname.startsWith('/api/manual-review/'))
        return json({
          entries: [
            {
              test_file: 'progress-fixture',
              slide_idx: 0,
              note: 'Existing review',
              verdict: 'unsure',
            },
          ],
        });
      if (url.pathname.startsWith('/api/evaluation-progress/'))
        return json({
          evaluationId: url.searchParams.get('evaluation_id'),
          status: 'running',
          slideCount: 2,
          completedSlideCount: phase,
          perSlide: phase ? [metric(0, 0.9912)] : [],
        });
      if (url.pathname.startsWith('/api/evaluate/')) {
        if (url.searchParams.get('prepared_only') === 'true')
          return route.fulfill({ status: 204, body: '' });
        await finalReady;
        return json({
          slideCount: 2,
          avgSsim: 0.9856,
          avgColorHistCorr: 1,
          perSlide: [metric(0, 0.9912), metric(1, 0.98)],
        });
      }
      if (url.pathname.startsWith('/api/diff/'))
        return route.fulfill({ contentType: 'image/png', body: fixture.png });
      return json({}, 404);
    });
    try {
      await page.goto('/test/pages/e2e-compare.html?file=progress-fixture&view=triple');
      const cards = page.locator('.slide-card');
      await expect(cards).toHaveCount(2);
      for (const card of await cards.all()) {
        await expect(card.locator('.slide-panels')).toHaveClass('slide-panels three');
        const panels = await card.locator('.slide-panels > .panel').evaluateAll((es) =>
          es.map((e) => ({
            display: getComputedStyle(e).display,
            rect: e.getBoundingClientRect().toJSON(),
          })),
        );
        expect(panels.every((p) => p.display !== 'none' && p.rect.width > 100)).toBe(true);
        expect(
          Math.max(...panels.map((p) => p.rect.y)) - Math.min(...panels.map((p) => p.rect.y)),
        ).toBeLessThan(1);
      }
      const first = cards.nth(0),
        second = cards.nth(1);
      await expect(first.locator('.slide-ssim')).toContainText('Comparing');
      const note = first.locator('.manual-review input');
      await expect(note).toHaveValue('Existing review');
      await note.fill('Draft feedback');
      phase = 1;
      await expect(first.locator('.slide-ssim')).toContainText('0.9912');
      await expect(second.locator('.slide-ssim')).toContainText('Comparing');
      await expect(first.locator('img[alt="Diff slide 1"]')).toBeVisible();
      await expect(first.locator('img[alt="Diff slide 1"]')).toHaveAttribute(
        'src',
        `/api/diff/progress-fixture/0?v=${versions[0]}`,
      );
      await expect(note).toHaveValue('Draft feedback');
      await page.selectOption('#view-mode', 'side-by-side');
      await expect(first.locator('.slide-panels')).toHaveClass('slide-panels two');
      await page.selectOption('#view-mode', 'triple');
      await expect(first.locator('.slide-panels')).toHaveClass('slide-panels three');
      finish();
      await expect(second.locator('.slide-ssim')).toContainText('0.9800');
      await expect(second.locator('img[alt="Diff slide 2"]')).toHaveAttribute(
        'src',
        `/api/diff/progress-fixture/1?v=${versions[1]}`,
      );
      await expect(page.locator('#evaluation-progress')).toContainText('Compared 2 / 2');
      await expect(note).toHaveValue('Draft feedback');
      expect(reviewWrites).toBe(0);
      expect(sourceRequestedBeforeCheck).toBe(false);
      expect(errors).toEqual([]);
    } finally {
      finish();
    }
  });
