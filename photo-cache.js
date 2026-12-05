const lifetime = 60_000;
const retention = 7 * 24 * 60 * 60_000;
const memoryLimit = 12 * 1024 * 1024;
const diskLimit = 48 * 1024 * 1024;
let writes = Promise.resolve();

export function photoCache(identity, album, drive) {
  const signature = photo => JSON.stringify([photo.id, photo.resourceKey ?? '']);
  const memory = new Map();
  let allowed = new Set(album.photos.map(signature));
  let checked = Date.now();
  const disk = Promise.resolve().then(() => globalThis.caches?.open('memory-album-photos-v1')).catch(() => null);
  const prefix = new URL('./.photo-cache/', import.meta.url).href;
  const scope = prefix + identity.id + '/';
  const keyFor = photo => scope + encodeURIComponent(signature(photo));

  function save(key, blob) {
    if (blob.size > memoryLimit) return;
    memory.set(key, { blob, checked: Date.now() });
    let bytes = [...memory.values()].reduce((sum, entry) => sum + entry.blob.size, 0);
    while (bytes > memoryLimit) {
      const oldest = memory.keys().next().value;
      bytes -= memory.get(oldest).blob.size;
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
      if (Date.now() - time > retention ||
          (request.url.startsWith(scope) && !allowed.has(decodeURIComponent(request.url.slice(scope.length))))) {
        await cache.delete(request);
      } else entries.push({ request, time, size: Number(response.headers.get('x-photo-size')) });
    }
    entries.sort((a, b) => a.time - b.time);
    let size = entries.reduce((sum, entry) => sum + entry.size, 0);
    while (size > diskLimit && entries.length) {
      const oldest = entries.shift();
      await cache.delete(oldest.request);
      size -= oldest.size;
    }
  }

  function maintain(operation) {
    writes = writes.then(async () => {
      const cache = await disk;
      if (cache) await operation(cache);
    }).catch(() => {});
  }
  maintain(prune);

  async function validate(photo, signal) {
    const key = signature(photo);
    try {
      if (Date.now() - checked >= lifetime) {
        const latest = await drive.open(identity, true, signal);
        allowed = new Set(latest.album.photos.map(signature));
        checked = Date.now();
        maintain(prune);
      }
      if (!allowed.has(key)) throw Object.assign(new Error('사진이 앨범에서 제외되었습니다.'), { status: 404 });
      await drive.checkPhoto(photo, signal);
      const resident = memory.get(key);
      if (resident) resident.checked = Date.now();
    } catch (error) {
      if ([403, 404, 410].includes(error.status)) {
        memory.delete(key);
        maintain(cache => cache.delete(keyFor(photo)));
      }
      throw error;
    }
  }

  return {
    validate,
    async load(photo, signal) {
      const key = signature(photo);
      const resident = memory.get(key);
      if (resident && allowed.has(key) && Date.now() - resident.checked < lifetime && Date.now() - checked < lifetime) {
        memory.delete(key);
        memory.set(key, resident);
        return resident.blob;
      }
      const stored = await (async () => {
        try { return await (await disk)?.match(keyFor(photo)); } catch { return undefined; }
      })();
      signal?.throwIfAborted();
      if (resident || (stored && Date.now() - Number(stored.headers.get('x-cached-at')) <= retention)) {
        await validate(photo, signal);
        const blob = resident?.blob ?? await stored.blob();
        save(key, blob);
        return blob;
      }
      if (Date.now() - checked >= lifetime || !allowed.has(key)) await validate(photo, signal);
      const blob = await drive.photo(identity, photo, signal, true);
      save(key, blob);
      if (blob.size <= diskLimit) maintain(async cache => {
        await cache.put(keyFor(photo), new Response(blob, { headers: {
          'Content-Type': blob.type, 'x-photo-size': String(blob.size), 'x-cached-at': String(Date.now()),
        } }));
        await prune(cache);
      });
      return blob;
    },
  };
}
