/** Native bitmap alpha effects round premultiplied byte channels before scaling. */
export function multiplyPremultipliedAlpha(data: Uint8ClampedArray, opacity: number): boolean {
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1 || data.length % 4) return false;
  if (opacity === 1) return true;
  for (let i = 0; i < data.length; i += 4) {
    const original = data[i + 3];
    const alpha = Math.round(original * opacity);
    for (let channel = 0; channel < 3; channel++) {
      const premultiplied = Math.round((data[i + channel] * original) / 255);
      data[i + channel] = alpha
        ? Math.round((Math.round(premultiplied * opacity) * 255) / alpha)
        : 0;
    }
    data[i + 3] = alpha;
  }
  return true;
}

const pending = new WeakMap<Map<string, string>, Map<string, Promise<Blob | undefined>>>();
const MAX_PIXELS = 16 * 1024 * 1024;

function isStaticBytePng(data: Uint8Array): boolean {
  if (data.length < 33 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => data[i] === v))
    return false;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const width = view.getUint32(16),
    height = view.getUint32(20);
  if (
    !width ||
    !height ||
    width > 16384 ||
    height > 16384 ||
    width * height > MAX_PIXELS ||
    data[24] !== 8
  )
    return false;
  for (let at = 8; at + 12 <= data.length; ) {
    const length = view.getUint32(at);
    if (length > data.length - at - 12) return false;
    if (data[at + 4] === 97 && data[at + 5] === 99 && data[at + 6] === 84 && data[at + 7] === 76)
      return false; // acTL: keep animated sources on their original rendering path.
    at += length + 12;
  }
  return true;
}

async function processPng(url: string, opacity: number): Promise<Blob | undefined> {
  try {
    const response = await fetch(url);
    if (!response.ok) return;
    const blob = await response.blob();
    if (blob.size > 32 * 1024 * 1024 || !isStaticBytePng(new Uint8Array(await blob.arrayBuffer())))
      return;
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    if (!canvas.width || !canvas.height || canvas.width * canvas.height > MAX_PIXELS) return;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    multiplyPremultipliedAlpha(pixels.data, opacity);
    ctx.putImageData(pixels, 0, 0);
    return await new Promise<Blob | undefined>((resolve) =>
      canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/png'),
    );
  } catch {
    return undefined;
  }
}

/** Reuse owned URLs, share concurrent decoding, and leave unsupported inputs intact. */
export async function preparePngOpacity(
  url: string,
  opacity: number,
  cache: Map<string, string>,
  signal?: AbortSignal,
): Promise<string | undefined> {
  if (
    signal?.aborted ||
    !(opacity > 0 && opacity < 1) ||
    typeof Image === 'undefined' ||
    typeof Image.prototype.decode !== 'function' ||
    !/^(blob:|data:image\/png[;,])/i.test(url)
  )
    return;
  const key = `png-opacity:${opacity}:${url}`;
  const cached = cache.get(key);
  if (cached) return cached;
  let jobs = pending.get(cache);
  if (!jobs) pending.set(cache, (jobs = new Map()));
  let job = jobs.get(key);
  if (!job) {
    job = processPng(url, opacity);
    jobs.set(key, job);
    void job.finally(() => {
      if (jobs.get(key) === job) jobs.delete(key);
    });
  }
  const blob = await job;
  if (!blob || signal?.aborted) return;
  const shared = cache.get(key);
  if (shared) return shared;
  const prepared = URL.createObjectURL(blob);
  cache.set(key, prepared);
  return prepared;
}
