import { expect, test } from '@playwright/test';
import { PNG } from 'pngjs';

const png = new PNG({ width: 4, height: 4 });
png.data.fill(200);
const bytes = [...PNG.sync.write(png)];

test('PNG opacity shares work, honors cancellation, and leaves unsupported sources intact', async ({
  page,
}) => {
  await page.goto('/test/browser/blank.html');
  const result = await page.evaluate(async (bytes) => {
    const { preparePngOpacity } = await import('/src/utils/pngOpacity.ts');
    const raw = new Uint8Array(bytes);
    const cache = new Map<string, string>();
    const source = URL.createObjectURL(new Blob([raw], { type: 'image/png' }));
    let decodes = 0;
    const original = Image.prototype.decode;
    Image.prototype.decode = function () {
      decodes++;
      return original.call(this);
    };
    const first = new AbortController();
    const a = preparePngOpacity(source, 0.02, cache, first.signal);
    const b = preparePngOpacity(source, 0.02, cache);
    first.abort();
    const [aborted, prepared] = await Promise.all([a, b]);
    const again = await preparePngOpacity(source, 0.02, cache);
    const afterSuccess = decodes;
    const unsupported: (string | undefined)[] = [];
    for (const amount of [0, 1, NaN])
      unsupported.push(await preparePngOpacity(source, amount, cache));
    unsupported.push(await preparePngOpacity('https://example.test/image.png', 0.02, cache));
    const large = raw.slice();
    new DataView(large.buffer).setUint32(16, 0x7fffffff);
    const deep = raw.slice();
    deep[24] = 16;
    const animation = new Uint8Array(raw.length + 20);
    animation.set(raw.subarray(0, 33));
    new DataView(animation.buffer).setUint32(33, 8);
    animation.set([97, 99, 84, 76], 37);
    animation.set(raw.subarray(33), 53);
    for (const data of [large, deep, animation, new Uint8Array([1, 2, 3])]) {
      const url = URL.createObjectURL(new Blob([data], { type: 'image/png' }));
      unsupported.push(await preparePngOpacity(url, 0.02, cache));
      URL.revokeObjectURL(url);
    }
    const afterUnsupported = decodes;
    const canceled = new AbortController();
    canceled.abort();
    unsupported.push(await preparePngOpacity(source, 0.3, cache, canceled.signal));
    const final = decodes;
    Image.prototype.decode = original;
    const cacheSize = cache.size;
    for (const url of cache.values()) URL.revokeObjectURL(url);
    URL.revokeObjectURL(source);
    return {
      aborted,
      prepared,
      again,
      afterSuccess,
      afterUnsupported,
      final,
      unsupported,
      cacheSize,
    };
  }, bytes);
  expect(result.aborted).toBeUndefined();
  expect(result.prepared).toMatch(/^blob:/);
  expect(result.again).toBe(result.prepared);
  expect(result.afterSuccess).toBe(1);
  expect(result.afterUnsupported).toBe(1);
  expect(result.final).toBe(1);
  expect(result.unsupported.every((value) => value === undefined)).toBe(true);
  expect(result.cacheSize).toBe(1);
});
