import { describe, expect, it, vi } from 'vitest';
import { evaluateWithProgress } from '../../pages/evaluationProgress';

const response = (data: unknown, ok = true) => ({ ok, json: async () => data }) as Response;

describe('request-scoped comparison progress', () => {
  it('publishes the first slide before the final POST and pins the request/source', async () => {
    let finish!: (r: Response) => void;
    const final = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    let count = 0;
    const snapshots: unknown[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST') return final;
      const perSlide = count++ ? [{ slideIdx: 0, ssim: 0.9912 }] : [];
      return response({
        evaluationId: 'run-1',
        status: 'running',
        slideCount: 2,
        completedSlideCount: perSlide.length,
        perSlide,
      });
    });
    const result = await evaluateWithProgress(
      'sample',
      'windows',
      (snapshot) => {
        snapshots.push(snapshot);
        if (snapshot.perSlide.length)
          finish(response({ perSlide: snapshot.perSlide, avgSsim: 0.9912 }));
      },
      () => true,
      { fetchImpl: fetchMock as typeof fetch, intervalMs: 1, evaluationId: 'run-1' },
    );
    expect(snapshots).toHaveLength(2);
    expect(result?.avgSsim).toBe(0.9912);
    for (const [input] of fetchMock.mock.calls) {
      const url = new URL(String(input), 'http://localhost');
      expect(url.searchParams.get('evaluation_id')).toBe('run-1');
      expect(url.searchParams.get('source')).toBe('windows');
    }
    const requests = fetchMock.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(fetchMock.mock.calls.length).toBe(requests);
  });

  it('keeps the final response working when progress is unavailable', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST' ? response({ avgSsim: 0.98 }) : response({}, false),
    );
    const progress = vi.fn();
    expect(
      await evaluateWithProgress('sample', '', progress, () => true, {
        fetchImpl: fetchMock as typeof fetch,
        intervalMs: 1,
        evaluationId: 'run-2',
      }),
    ).toEqual({ avgSsim: 0.98 });
    expect(progress).not.toHaveBeenCalled();
  });

  it('ignores another request and a stale page evaluation', async () => {
    const progress = vi.fn();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === 'POST'
        ? response({ avgSsim: 0.98 })
        : response({ evaluationId: 'other', perSlide: [] }),
    );
    await evaluateWithProgress('sample', '', progress, () => true, {
      fetchImpl: fetchMock as typeof fetch,
      evaluationId: 'run-3',
    });
    expect(progress).not.toHaveBeenCalled();
    expect(
      await evaluateWithProgress('sample', '', progress, () => false, {
        fetchImpl: fetchMock as typeof fetch,
        evaluationId: 'run-4',
      }),
    ).toBeNull();
    expect(progress).not.toHaveBeenCalled();
  });
});
