import { normalizeAlbum, validId } from './album.js';

let session;

export function connected() {
  return Boolean(session && session.expires > Date.now());
}

export function disconnect() {
  session = undefined;
}

async function apiFetch(path, { method = 'GET', body, headers = {}, publicRead = false, signal } = {}) {
  const reqHeaders = new Headers(headers);
  if (!publicRead) {
    if (!connected()) throw new Error('관리자 로그인을 다시 해 주세요.');
    reqHeaders.set('Authorization', `Bearer ${session.token}`);
  }
  const response = await fetch(path, { method, body, headers: reqHeaders, cache: 'no-store', signal });
  if (response.ok) return response;
  if (!publicRead && response.status === 401) disconnect();
  let message = `요청에 실패했습니다 (${response.status}).`;
  try {
    const err = await response.json();
    if (err?.error) message = err.error;
  } catch { /* ignore */ }
  throw Object.assign(new Error(message), { status: response.status });
}

export const r2 = {
  async connect(password) {
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '관리자 로그인에 실패했습니다.');
    session = { token: data.token, expires: Date.now() + Math.max(60, Number(data.expiresIn || 43200) - 30) * 1000 };
    return 'cloudflare-admin';
  },
  async list() {
    const data = await (await apiFetch('/api/admin/albums')).json();
    return data.albums || [];
  },
  async open(identity, publicRead = false, signal) {
    if (!validId(identity?.id)) throw new Error('앨범 ID가 올바르지 않습니다.');
    const data = await (await apiFetch(`/api/albums/${encodeURIComponent(identity.id)}`, { publicRead, signal })).json();
    return { album: normalizeAlbum(data.album), published: Boolean(data.published) };
  },
  async photo(identity, photo, signal, publicRead = false) {
    if (!validId(identity?.id) || !validId(photo?.id)) throw new Error('사진 ID가 올바르지 않습니다.');
    const res = await apiFetch(`/api/photos/${encodeURIComponent(identity.id)}/${encodeURIComponent(photo.id)}`, { publicRead, signal });
    return res.blob();
  },
  async checkPhoto(identity, photo, signal) {
    if (!validId(identity?.id) || !validId(photo?.id)) throw Object.assign(new Error('사진 ID가 올바르지 않습니다.'), { status: 404 });
    await apiFetch(`/api/photos/${encodeURIComponent(identity.id)}/${encodeURIComponent(photo.id)}/check`, { publicRead: true, signal });
  },
  async publish(identity, draft, { progress = () => {} } = {}) {
    if (!identity.id) identity.id = crypto.randomUUID();
    const expectedRevision = draft.revision ?? null;
    const photos = [];
    for (const [index, photo] of draft.photos.entries()) {
      if (photo.sample) { photos.push(photo); continue; }
      if (photo.file) {
        progress(`사진 ${index + 1} / ${draft.photos.length} 업로드 중`);
        await apiFetch(`/api/admin/albums/${encodeURIComponent(identity.id)}/photos/${encodeURIComponent(photo.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': photo.file.type || 'image/jpeg' },
          body: photo.file,
        });
      }
      photos.push({ id: photo.id, name: photo.name });
    }
    const uploadedTracks = [];
    for (const [index, item] of draft.tracks.entries()) {
      if (typeof item === 'string') { uploadedTracks.push(item); continue; }
      if (item?.custom && item.file) {
        progress(`음원 ${index + 1} / ${draft.tracks.length} 업로드 중`);
        await apiFetch(`/api/admin/albums/${encodeURIComponent(identity.id)}/audio/${encodeURIComponent(item.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': item.file.type || 'audio/mpeg' },
          body: item.file,
        });
      }
      if (item?.custom) uploadedTracks.push({ id: item.id, title: item.title, custom: true });
    }
    progress('앨범 공개본 저장 중');
    const album = normalizeAlbum({ ...draft, photos, tracks: uploadedTracks, revision: crypto.randomUUID() });
    const data = await (await apiFetch(`/api/admin/albums/${encodeURIComponent(identity.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ album, published: true, expectedRevision }),
    })).json();
    return { album: normalizeAlbum(data.album), published: Boolean(data.published), warning: '' };
  },
  async unpublish(identity, revision) {
    const data = await (await apiFetch(`/api/admin/albums/${encodeURIComponent(identity.id)}/unpublish`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision }),
    })).json();
    return { album: normalizeAlbum(data.album), published: false, warning: '' };
  },
  async cleanup(identity) {
    await apiFetch(`/api/admin/albums/${encodeURIComponent(identity.id)}/cleanup`, { method: 'POST' });
    return 0;
  },
};
