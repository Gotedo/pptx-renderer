import { describe, expect, it } from 'vitest';
import { tinyTransformEmf } from '../../fixtures/emfTinyTransform';
import { renderVectorEmfSvg } from '../../../src/utils/vectorEmfRenderer';
import { createRequire } from 'node:module';

describe('EMF+ transform serialization', () => {
  it('retains the same tiny transform through the CommonJS decoder entry', async () => {
    const { convertMetafileToSvg } = createRequire(import.meta.url)('emf-converter');
    const svg = await convertMetafileToSvg(tinyTransformEmf(0.0001), { gdiAntialias: true });
    const document = new DOMParser().parseFromString(svg, 'image/svg+xml');
    const matrix = document
      .querySelector('path[stroke]')!
      .getAttribute('transform')!
      .match(/matrix\(([^)]+)\)/)![1]
      .split(/[ ,]+/)
      .map(Number);
    expect(matrix[0] * 800000).toBeCloseTo(80, 3);
    expect(matrix[3] * 400000).toBeCloseTo(40, 3);
  });
  it.each([0.0001, 0.00025, 0.01, 1])('retains device geometry at scale %s', async (scale) => {
    const svg = await renderVectorEmfSvg(tinyTransformEmf(scale), { textMetrics: 'gdi' });
    expect(svg).not.toBeNull();
    const document = new DOMParser().parseFromString(svg!, 'image/svg+xml');
    const path = document.querySelector('path[stroke]');
    expect(path).not.toBeNull();
    const matrix = path!
      .getAttribute('transform')!
      .match(/matrix\(([^)]+)\)/)![1]
      .split(/[ ,]+/)
      .map(Number);
    expect(matrix[0] * (80 / scale)).toBeCloseTo(80, 3);
    expect(matrix[3] * (40 / scale)).toBeCloseTo(40, 3);
    expect(matrix[0] * matrix[3] - matrix[1] * matrix[2]).toBeGreaterThan(0);
  });
  it('preserves a reflected, rotated tiny transform', async () => {
    const angle = Math.PI / 12,
      scale = 0.0001;
    const svg = await renderVectorEmfSvg(tinyTransformEmf(scale, angle, true), {});
    const document = new DOMParser().parseFromString(svg!, 'image/svg+xml');
    const matrix = document
      .querySelector('path[stroke]')!
      .getAttribute('transform')!
      .match(/matrix\(([^)]+)\)/)![1]
      .split(/[ ,]+/)
      .map(Number);
    expect(matrix[0] * (80 / scale)).toBeCloseTo(-80 * Math.cos(angle), 3);
    expect(matrix[1] * (80 / scale)).toBeCloseTo(-80 * Math.sin(angle), 3);
    expect(matrix[0] * matrix[3] - matrix[1] * matrix[2]).toBeLessThan(0);
  });
});
