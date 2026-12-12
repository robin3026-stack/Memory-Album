const retention = 30 * 24 * 60 * 60_000;
const memoryLimit = 16 * 1024 * 1024;
const diskLimit = 80 * 1024 * 1024;
let writes = Promise.resolve();

export function audioCache() {
  const memory = new Map();
  const disk = Promise.resolve().then(() => globalThis.caches?.open('memory-album-audio-v1')).catch(() => null);
  const keyFor = src => new URL(src, location.href).href;

  function saveMemory(key, blob) {
    if (!blob || blob.size > memoryLimit) return;
    memory.delete(key);
    memory.set(key, blob);
    let bytes = [...memory.values()].reduce((sum, entry) => sum + entry.size, 0);
    while (bytes > memoryLimit) {
      const oldest = memory.keys().next().value;
      bytes -= memory.get(oldest).size;
      memory.delete(oldest);
    }
  }

  async function prune(cache) {
    if (!cache) return;
    const entries = [];
    for (const request of await cache.keys()) {
      const response = await cache.match(request);
      if (!response) continue;
      const time = Number(response.headers.get('x-cached-at'));
      const size = Number(response.headers.get('x-audio-size'));
      if (!Number.isFinite(time) || Date.now() - time > retention) {
        await cache.delete(request);
      } else {
        entries.push({ request, time, size: Number.isFinite(size) ? size : 0 });
      }
    }
    entries.sort((a, b) => a.time - b.time);
    let total = entries.reduce((sum, entry) => sum + entry.size, 0);
    while (total > diskLimit && entries.length) {
      const oldest = entries.shift();
      await cache.delete(oldest.request);
      total -= oldest.size;
    }
  }

  function maintain(operation) {
    writes = writes.then(async () => {
      const cache = await disk;
      if (cache) await operation(cache);
    }).catch(() => {});
  }
  maintain(prune);

  async function peek(src, signal) {
    const key = keyFor(src);
    const resident = memory.get(key);
    if (resident) {
      saveMemory(key, resident);
      return resident;
    }
    const stored = await (async () => {
      try { return await (await disk)?.match(key); } catch { return undefined; }
    })();
    signal?.throwIfAborted();
    if (!stored) return null;
    const time = Number(stored.headers.get('x-cached-at'));
    if (!Number.isFinite(time) || Date.now() - time > retention) {
      maintain(cache => cache.delete(key));
      return null;
    }
    const blob = await stored.blob();
    signal?.throwIfAborted();
    saveMemory(key, blob);
    return blob;
  }

  async function load(src, signal) {
    const cached = await peek(src, signal);
    if (cached) return cached;
    const key = keyFor(src);
    const response = await fetch(key, { signal });
    if (!response.ok) {
      throw Object.assign(new Error('음원 파일을 불러올 수 없습니다.'), { status: response.status });
    }
    const contentType = response.headers.get('Content-Type') || 'audio/mpeg';
    const blob = await response.blob();
    signal?.throwIfAborted();
    saveMemory(key, blob);
    if (blob.size <= diskLimit) {
      maintain(async cache => {
        await cache.put(key, new Response(blob, {
          headers: {
            'Content-Type': blob.type || contentType,
            'x-audio-size': String(blob.size),
            'x-cached-at': String(Date.now()),
          },
        }));
        await prune(cache);
      });
    }
    return blob;
  }

  return { peek, load };
}
