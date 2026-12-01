let opening;

function openDrafts() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('memory-album-drafts-v02', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('drafts', { keyPath: ['scope', 'key'] });
      store.createIndex('scope', 'scope');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { opening = undefined; reject(request.error); };
  });
  return opening;
}

async function transaction(mode, operation) {
  const db = await openDrafts();
  return new Promise((resolve, reject) => {
    const change = db.transaction('drafts', mode);
    const request = operation(change.objectStore('drafts'));
    change.oncomplete = () => resolve(request.result);
    change.onabort = () => reject(change.error || new Error('초안을 저장할 수 없습니다.'));
  });
}

export const drafts = {
  list: scope => transaction('readonly', store => store.index('scope').getAll(scope)),
  read: (scope, key) => transaction('readonly', store => store.get([scope, key])),
  save: record => transaction('readwrite', store => store.put({ ...record, savedAt: Date.now() })),
  remove: (scope, key) => transaction('readwrite', store => store.delete([scope, key])),
};
