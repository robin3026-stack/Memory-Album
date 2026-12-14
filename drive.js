// NFC-Album drive.js의 drive.file OAuth, 리소스 키 헤더, multipart/PATCH와 링크 공유를 사용한다.
import { config } from './config.js';
import { emptyAlbum, normalizeAlbum, validId } from './album.js';

const api = 'https://www.googleapis.com/drive/v3';
const uploads = 'https://www.googleapis.com/upload/drive/v3';
const scope = 'https://www.googleapis.com/auth/drive.file';
const albumMarker = { memoryAlbum: 'v01' };
const folderMarker = { memoryAlbumFolder: 'v02' };
const folderType = 'application/vnd.google-apps.folder';
let session, identityScript;

export function connected() {
  return Boolean(session && session.expires > Date.now());
}

export function prepareGoogle() {
  if (globalThis.google?.accounts?.oauth2) return Promise.resolve();
  identityScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.onload = resolve;
    script.onerror = () => { identityScript = undefined; script.remove(); reject(new Error('Google 인증을 불러오지 못했습니다.')); };
    document.head.append(script);
  });
  return identityScript;
}

export function connect() {
  if (!config.clientId) throw new Error('공개 OAuth 클라이언트 ID를 설정해 주세요.');
  return new Promise((resolve, reject) => {
    const oauth = globalThis.google?.accounts?.oauth2;
    if (!oauth) { reject(new Error('Google 인증을 불러온 뒤 다시 눌러 주세요.')); return; }
    const client = oauth.initTokenClient({
      client_id: config.clientId, scope,
      callback(response) {
        if (!response.access_token || !oauth.hasGrantedAllScopes(response, scope)) {
          reject(new Error('Drive 접근을 승인해야 합니다.')); return;
        }
        session = { token: response.access_token, expires: Date.now() + Math.max(0, Number(response.expires_in) - 30) * 1000 };
        resolve();
      },
      error_callback: () => reject(new Error('Google 연결을 완료하지 못했습니다.')),
    });
    client.requestAccessToken({ prompt: 'select_account' });
  });
}

export function disconnect() { session = undefined; }

function filePath(file) {
  if (!validId(file.id)) throw new Error('Drive 파일 ID가 올바르지 않습니다.');
  return `files/${file.id}`;
}

function fileHeaders(file) {
  return validId(file.resourceKey) ? { 'X-Goog-Drive-Resource-Keys': `${file.id}/${file.resourceKey}` } : {};
}

function waitForRetry(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const onAbort = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function request(path, options = {}) {
  const { publicRead = false, upload = false, verifyAccount = false, file, ...init } = options;
  const url = new URL(`${upload ? uploads : api}/${path}`);
  const headers = new Headers({ ...fileHeaders(file ?? {}), ...init.headers });
  if (publicRead) {
    if (!config.browserKey) throw new Error('감상용 Drive 브라우저 키를 설정해 주세요.');
    url.searchParams.set('key', config.browserKey);
  } else {
    if (!connected()) throw new Error('Google 계정을 다시 연결해 주세요.');
    if (!verifyAccount && !session.accountKey) throw new Error('승인된 Memory-Album 운영자 계정으로 연결해 주세요.');
    headers.set('Authorization', `Bearer ${session.token}`);
  }
  const canRetry = publicRead || !init.method || init.method === 'GET' || init.method === 'HEAD';
  const delays = canRetry ? [400, 1000] : [];
  let response;
  for (let attempt = 0; ; attempt += 1) {
    try {
      response = await fetch(url, { ...init, headers, cache: 'no-store', referrerPolicy: 'strict-origin' });
      break;
    } catch (error) {
      if (error.name === 'AbortError' || init.signal?.aborted) throw error;
      if (attempt >= delays.length) {
        throw new Error('네트워크 연결이 불안정합니다. 잠시 후 다시 열어 주세요.');
      }
      await waitForRetry(delays[attempt], init.signal);
    }
  }
  if (response.ok) return response;
  if (!publicRead && response.status === 401) disconnect();
  const message = response.status === 404 && publicRead ? '공개 앨범 또는 사진을 찾을 수 없습니다.'
    : `Google Drive 요청이 실패했습니다 (${response.status}). 연결과 공유 권한을 확인해 주세요.`;
  throw Object.assign(new Error(message), { status: response.status });
}

async function json(path, options) { return (await request(path, options)).json(); }

async function listFiles(q, fields) {
  const files = [];
  let pageToken;
  do {
    const query = new URLSearchParams({ q: `trashed = false and ${q}`, fields: `nextPageToken,files(${fields})`, pageSize: '100' });
    if (pageToken) query.set('pageToken', pageToken);
    const data = await json(`files?${query}`);
    files.push(...data.files);
    pageToken = data.nextPageToken;
  } while (pageToken);
  return files;
}

async function permissions(file) {
  const everyone = [];
  let pageToken;
  do {
    const query = new URLSearchParams({ fields: 'nextPageToken,permissions(id,type,role,allowFileDiscovery)', pageSize: '100' });
    if (pageToken) query.set('pageToken', pageToken);
    const data = await json(`${filePath(file)}/permissions?${query}`, { file });
    everyone.push(...data.permissions.filter(permission => permission.type === 'anyone'));
    pageToken = data.nextPageToken;
  } while (pageToken);
  return everyone;
}

async function share(file) {
  if ((await permissions(file)).length) return false;
  await json(`${filePath(file)}/permissions?fields=id`, { file, method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'anyone', role: 'reader', allowFileDiscovery: false }),
  });
  return true;
}

async function revoke(file) {
  for (const permission of await permissions(file)) {
    try { await request(`${filePath(file)}/permissions/${encodeURIComponent(permission.id)}`, { file, method: 'DELETE' }); }
    catch (error) { if (error.status !== 404) throw error; }
  }
}

async function metadata(file) {
  return json(`${filePath(file)}?fields=id,resourceKey,name`, { file });
}

async function requireEditor(file) {
  const fields = new URLSearchParams({ fields: 'capabilities(canEdit)' });
  const result = await json(`${filePath(file)}?${fields}`, { file });
  if (result.capabilities?.canEdit !== true) throw new Error('이 앨범을 수정하거나 게시할 수 있는 권한이 없습니다.');
}

async function saveBlob(blob, metadata, file) {
  const boundary = `memory_album_${crypto.randomUUID()}`;
  const body = new Blob([`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
    JSON.stringify(metadata), `\r\n--${boundary}\r\nContent-Type: ${blob.type}\r\n\r\n`, blob, `\r\n--${boundary}--`]);
  return json(`${file ? filePath(file) : 'files'}?uploadType=multipart&fields=id,resourceKey`, {
    upload: true, file, method: file ? 'PATCH' : 'POST', body,
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
  });
}

const manifest = album => new Blob([JSON.stringify(album)], { type: 'application/json' });
const mediaTag = id => `appProperties has { key='memoryAlbumParent' and value='${id}' }`;

async function readAlbum(file, publicRead, signal) {
  return normalizeAlbum(await json(`${filePath(file)}?alt=media`, { file, publicRead, signal }));
}

async function inLock(identity, task) {
  const key = `memory-album:${identity.id ?? 'new'}`;
  return navigator.locks ? navigator.locks.request(key, task) : task();
}

async function projectFolder() {
  return inLock({ id: 'project-folder' }, async () => {
    const current = session;
    if (!connected() || !current.accountKey) throw new Error('승인된 Memory-Album 운영자 계정으로 연결해 주세요.');
    const q = `mimeType = '${folderType}' and 'root' in parents and appProperties has { key='memoryAlbumFolder' and value='v02' }`;
    const matches = await listFiles(q, 'id');
    if (matches.length > 1) throw new Error('Memory-Album 전용 폴더가 중복되어 있습니다.');
    const folder = matches[0] ?? await json('files?fields=id', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Memory-Album', mimeType: folderType, appProperties: folderMarker }),
    });
    if ((await permissions(folder)).length) throw new Error('Memory-Album 폴더의 링크 공유를 해제해 주세요. 앨범과 사진만 개별 공개합니다.');
    return folder.id;
  });
}

async function releaseFiles(files) {
  let failures = 0;
  for (const file of files) {
    try { await revoke(file); } catch { failures += 1; }
  }
  return failures;
}

export const drive = {
  async accountKey() {
    const current = session;
    const { user } = await json(`about?${new URLSearchParams({ fields: 'user(permissionId,emailAddress)' })}`, { verifyAccount: true });
    if (!validId(user?.permissionId) || !user.emailAddress || current !== session) {
      throw new Error('Google Drive 운영자 계정을 확인하지 못했습니다.');
    }
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(user.emailAddress.trim().toLowerCase()));
    const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    if (fingerprint !== config.operatorFingerprint || current !== session) {
      throw new Error('승인된 Memory-Album 운영자 계정으로 연결해 주세요.');
    }
    current.accountKey = `drive:${user.permissionId}`;
    return current.accountKey;
  },
  prepareFolder: projectFolder,
  async list() {
    const files = await listFiles("appProperties has { key='memoryAlbum' and value='v01' }", 'id,name,resourceKey,capabilities(canEdit)');
    return files.filter(file => file.capabilities?.canEdit === true)
      .map(file => ({ ...file, title: file.name.replace(/\.album\.json$/, '') }));
  },
  async open(identity, publicRead = false, signal) {
    if (!publicRead) await requireEditor(identity);
    const album = await readAlbum(identity, publicRead, signal);
    return { album, published: publicRead || (await permissions(identity)).length > 0 };
  },
  async photo(_identity, file, signal, publicRead = false) {
    return (await request(`${filePath(file)}?alt=media`, { file, publicRead, signal })).blob();
  },
  async checkPhoto(file, signal) {
    const result = await json(`${filePath(file)}?fields=trashed,capabilities(canDownload)`, { file, signal, publicRead: true });
    if (result.trashed || result.capabilities?.canDownload === false) {
      throw Object.assign(new Error('사진이 공개되지 않았습니다.'), { status: 404 });
    }
  },
  async publish(identity, draft, { progress = () => {} } = {}) {
    return inLock(identity, async () => {
      if (!connected() || !session.accountKey) throw new Error('승인된 Memory-Album 운영자 계정으로 연결해 주세요.');
      if (identity.id) await requireEditor(identity);
      const folderId = await projectFolder();
      if (!identity.id) {
        Object.assign(identity, await saveBlob(manifest(emptyAlbum()),
          { name: `${draft.title}.album.json`, mimeType: 'application/json', appProperties: albumMarker, parents: [folderId] }));
      }
      const previous = await readAlbum(identity, false);
      if (previous.revision !== draft.revision) throw new Error('다른 화면에서 먼저 변경했습니다. 앨범을 다시 열어 주세요.');
      const wasPublic = (await permissions(identity)).length > 0;
      const shared = [];
      let album, updated = false, mayHaveUpdated = false;
      try {
        const photos = [];
        for (const [index, photo] of draft.photos.entries()) {
          if (photo.sample) { photos.push(photo); continue; }
          progress(`사진 ${index + 1} / ${draft.photos.length} 확인 중`);
          let file = photo;
          if (photo.file) {
            const q = `${mediaTag(identity.id)} and appProperties has { key='memoryAlbumPhoto' and value='${photo.id}' }`;
            const [existing] = await listFiles(q, 'id,resourceKey');
            file = existing ?? await saveBlob(photo.file, { name: photo.name, mimeType: photo.file.type, parents: [folderId],
              appProperties: { memoryAlbumParent: identity.id, memoryAlbumPhoto: photo.id },
            });
          }
          if (await share(file)) shared.push(file);
          const { id, resourceKey } = await metadata(file);
          photos.push({ id, resourceKey: resourceKey ?? file.resourceKey, name: photo.name });
        }
        album = normalizeAlbum({ ...draft, photos, revision: crypto.randomUUID() });
        progress('앨범 공개본 갱신 중');
        if ((await readAlbum(identity, false)).revision !== draft.revision) {
          throw new Error('다른 화면에서 먼저 변경했습니다. 앨범을 다시 열어 주세요.');
        }
        mayHaveUpdated = true;
        await saveBlob(manifest(album), { name: `${album.title}.album.json` }, identity);
        updated = true;
        if (!wasPublic) await share(identity);
      } catch (error) {
        if (mayHaveUpdated) {
          const observed = await readAlbum(identity, false).catch(() => null);
          if (!observed) throw new Error('게시 결과를 확인하지 못했습니다. 앨범을 다시 열어 공개 상태를 확인해 주세요.');
          updated = observed.revision === album.revision;
          if (updated && !wasPublic) {
            const publicState = await permissions(identity).catch(() => null);
            if (!publicState) throw new Error('공개 상태를 확인하지 못했습니다. 앨범을 다시 열어 확인해 주세요.');
            if (!publicState.length) {
              draft.revision = album.revision;
              await releaseFiles(shared);
              throw new Error('Drive에 저장했지만 공유에 실패했습니다. 공개 설정을 확인하고 다시 게시해 주세요.');
            }
          }
          if (!updated && observed.revision !== previous.revision) throw error;
        }
        if (!updated) {
          const failures = await releaseFiles(shared);
          if (failures) throw new Error(`${error.message} 일부 신규 사진의 공유 해제는 정리 메뉴에서 다시 시도해 주세요.`);
          throw error;
        }
      }
      // 기존 URL에 쓰인 키를 유지한다. 새 공개 링크에만 Drive가 제공한 키를 채운다.
      if (!identity.resourceKey) {
        const details = await metadata(identity).catch(() => null);
        if (details?.resourceKey) identity.resourceKey = details.resourceKey;
        if (!details) return { album, published: true, warning: '공개 주소 정보를 다시 확인하려면 앨범을 다시 열어 주세요.' };
      }
      const keep = new Set(album.photos.map(photo => photo.id));
      const failures = await releaseFiles(previous.photos.filter(photo => !photo.sample && !keep.has(photo.id)));
      return { album, published: true,
        warning: failures ? `제외 사진 ${failures}장의 링크 공유 해제를 정리 메뉴에서 다시 시도해 주세요.` : '' };
    });
  },
  async cleanup(identity) {
    return inLock(identity, async () => {
      await requireEditor(identity);
      const current = await readAlbum(identity, false);
      const isPublic = (await permissions(identity)).length > 0;
      const keep = new Set(isPublic ? current.photos.map(photo => photo.id) : []);
      const files = await listFiles(mediaTag(identity.id), 'id,resourceKey');
      return releaseFiles(files.filter(file => !keep.has(file.id)));
    });
  },
  async unpublish(identity, revision) {
    return inLock(identity, async () => {
      await requireEditor(identity);
      const album = await readAlbum(identity, false);
      if (album.revision !== revision) throw new Error('앨범을 다시 열어 주세요.');
      await revoke(identity);
      try {
        const files = await listFiles(mediaTag(identity.id), 'id,resourceKey');
        const failures = await releaseFiles(files);
        return { album, published: false, warning: failures ? '일부 사진의 공유 해제를 정리 메뉴에서 다시 시도해 주세요.' : '' };
      } catch {
        return { album, published: false, warning: '사진 공유 상태를 확인하지 못했습니다. 정리 메뉴에서 다시 시도해 주세요.' };
      }
    });
  },
};
