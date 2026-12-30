import type { ServerPerSlideMetrics } from '../../src/utils/e2eCompare';

export interface EvaluationProgress {
  evaluationId: string;
  status: 'running' | 'complete';
  slideCount: number;
  completedSlideCount: number;
  perSlide: ServerPerSlideMetrics[];
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener('abort', finish, { once: true });
    if (signal.aborted) finish();
  });
}

/** Poll only this request; the final POST remains compatible with existing API clients. */
export async function evaluateWithProgress(
  testFile: string,
  source: string,
  onProgress: (snapshot: EvaluationProgress) => void,
  isCurrent: () => boolean,
  options: { fetchImpl?: typeof fetch; intervalMs?: number; evaluationId?: string } = {},
): Promise<Record<string, any> | null> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const id = options.evaluationId ?? crypto.randomUUID();
  const query = new URLSearchParams({ evaluation_id: id });
  if (source) query.set('source', source);
  const suffix = `${encodeURIComponent(testFile)}?${query}`;
  const controller = new AbortController();
  let finished = false;
  const polling = (async () => {
    while (!finished && isCurrent()) {
      try {
        const response = await fetchImpl(`/api/evaluation-progress/${suffix}`, {
          signal: controller.signal,
        });
        if (response.ok) {
          const data = (await response.json()) as EvaluationProgress;
          if (!finished && isCurrent() && data.evaluationId === id) onProgress(data);
        }
      } catch {
        // A missing/older progress endpoint does not disable the final evaluation.
      }
      if (!finished && isCurrent()) await pause(options.intervalMs ?? 800, controller.signal);
    }
  })();
  try {
    const response = await fetchImpl(`/api/evaluate/${suffix}`, { method: 'POST' });
    return response.ok && isCurrent() ? await response.json() : null;
  } finally {
    finished = true;
    controller.abort();
    await polling;
  }
}
