import { normalizeAlbum, sampleAlbum } from './album.js';

let opening;
function openDatabase() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('memory-album-v01', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('albums');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function read(key) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const store = db.transaction('albums').objectStore('albums');
    const request = key === undefined ? store.getAll() : store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function demo() {
  return { id: 'demo', album: sampleAlbum(), published: true, blobs: {} };
}

async function record(id) {
  return await read(id) ?? (id === 'demo' ? demo() : null);
}

async function change(id, update) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('albums', 'readwrite');
    const store = transaction.objectStore('albums');
    const request = store.get(id);
    let result, failure;
    request.onsuccess = () => {
      try {
        result = update(request.result ?? (id === 'demo' ? demo() : null));
        store.put(result, id);
      } catch (error) {
        failure = error;
        transaction.abort();
      }
    };
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(failure || transaction.error || new Error('로컬 게시를 저장할 수 없습니다.'));
  });
}

export const local = {
  async list() {
    const records = await read();
    if (!records.some(item => item.id === 'demo')) records.unshift(demo());
    return records.map(({ id, album, published }) => ({ id, title: album.title, published }));
  },
  async open(identity, publicRead = false) {
    const entry = await record(identity.id);
    if (!entry || (publicRead && !entry.published)) throw new Error('공개 앨범을 찾을 수 없습니다.');
    return { album: normalizeAlbum(entry.album), published: entry.published };
  },
  async photo(identity, photo, _signal, publicRead = false) {
    const entry = await record(identity.id);
    const file = entry?.blobs[photo.id];
    if (!file || (publicRead && !entry.published)) throw new Error('사진을 찾을 수 없습니다.');
    return file;
  },
  async publish(identity, draft, { fail } = {}) {
    const id = identity.id ?? crypto.randomUUID();
    const record = await change(id, existing => {
      if ((existing?.album.revision ?? null) !== draft.revision) {
        throw new Error('다른 화면에서 먼저 변경했습니다. 앨범을 다시 열어 주세요.');
      }
      const blobs = {};
      for (const photo of draft.photos) {
        if (photo.sample) continue;
        const blob = photo.file ?? existing?.blobs[photo.id];
        if (!blob) throw new Error('게시할 사진을 찾을 수 없습니다.');
        blobs[photo.id] = blob;
      }
      const album = normalizeAlbum({ ...draft, revision: crypto.randomUUID() });
      if (fail) {
        throw new Error('테스트 게시 실패가 발생했습니다. 마지막 공개본을 유지했습니다.');
      }
      return { id, album, blobs, published: true };
    });
    identity.id = id;
    return { album: record.album, published: true };
  },
  async unpublish(identity, revision) {
    return change(identity.id, entry => {
      if (entry?.album.revision !== revision) throw new Error('앨범을 다시 열어 주세요.');
      return { ...entry, published: false, album: { ...entry.album, revision: crypto.randomUUID() } };
    });
  },
};
