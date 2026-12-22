const MAX_STORAGE_BYTES = 8 * 1024 * 1024 * 1024; // 8 GiB hard cap (inside R2 10 GB free tier)
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const VALID_ID = /^[\w-]{1,128}$/;

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function hexFromBytes(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return hexFromBytes(digest);
}

function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function signPayload(payloadB64, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payloadB64));
  return hexFromBytes(sig);
}

function toBase64Url(str) {
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64) {
  const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
  return atob(norm + '='.repeat((4 - (norm.length % 4)) % 4));
}

async function createSessionToken(secret) {
  const payload = toBase64Url(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS, n: crypto.randomUUID() }));
  const sig = await signPayload(payload, secret);
  return `${payload}.${sig}`;
}

async function verifySession(request, env) {
  const auth = request.headers.get('Authorization') || '';
  if (!auth.startsWith('Bearer ') || !env.SESSION_SECRET) return false;
  const token = auth.slice(7).trim();
  const dot = token.indexOf('.');
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = await signPayload(payload, env.SESSION_SECRET);
  if (!timingSafeEqual(sig, expected)) return false;
  try {
    const parsed = JSON.parse(fromBase64Url(payload));
    return Number.isFinite(parsed.exp) && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

async function readAlbumRecord(bucket, id) {
  const obj = await bucket.get(`albums/${id}.json`);
  if (!obj) return null;
  return obj.json();
}

async function totalBucketBytes(bucket) {
  let total = 0;
  let cursor;
  do {
    const listed = await bucket.list({ cursor });
    for (const obj of listed.objects) total += obj.size || 0;
    cursor = listed.truncated ? listed.cursor : undefined;
  } while (cursor);
  return total;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (!pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request);
    }

    const bucket = env.ALBUMS_R2;
    if (!bucket) return json({ error: 'R2 스토리지가 연결되지 않았습니다.' }, 500);

    try {
      // POST /api/login
      if (pathname === '/api/login' && request.method === 'POST') {
        if (!env.ADMIN_PASSWORD_SHA256 || !env.SESSION_SECRET) {
          return json({ error: '관리자 비밀번호가 아직 설정되지 않았습니다.' }, 503);
        }
        const body = await request.json().catch(() => null);
        const password = typeof body?.password === 'string' ? body.password : '';
        if (!password) return json({ error: '비밀번호를 입력해 주세요.' }, 400);
        const hash = await sha256Hex(password);
        if (!timingSafeEqual(hash, env.ADMIN_PASSWORD_SHA256.trim().toLowerCase())) {
          return json({ error: '관리자 비밀번호가 올바르지 않습니다.' }, 401);
        }
        const token = await createSessionToken(env.SESSION_SECRET);
        return json({ token, expiresIn: Math.floor(SESSION_TTL_MS / 1000) });
      }

      // Public / Admin album read: GET /api/albums/:id
      const albumMatch = /^\/api\/albums\/([\w-]{1,128})$/.exec(pathname);
      if (albumMatch && request.method === 'GET') {
        const id = albumMatch[1];
        const record = await readAlbumRecord(bucket, id);
        if (!record) return json({ error: '공개 앨범 또는 사진을 찾을 수 없습니다.' }, 404);
        const isAdmin = await verifySession(request, env);
        if (!record.published && !isAdmin) {
          return json({ error: '공개 앨범 또는 사진을 찾을 수 없습니다.' }, 404);
        }
        return json({ album: record.album, published: Boolean(record.published) });
      }

      // Public / Admin photo check: GET /api/photos/:albumId/:photoId/check
      const checkMatch = /^\/api\/photos\/([\w-]{1,128})\/([\w-]{1,128})\/check$/.exec(pathname);
      if (checkMatch && (request.method === 'GET' || request.method === 'HEAD')) {
        const [, albumId, photoId] = checkMatch;
        const record = await readAlbumRecord(bucket, albumId);
        const exists = record?.published && record.album?.photos?.some(p => p.id === photoId);
        if (!exists) return json({ error: '사진이 공개되지 않았습니다.' }, 404);
        return json({ ok: true });
      }

      // Public / Admin photo binary: GET /api/photos/:albumId/:photoId
      const photoMatch = /^\/api\/photos\/([\w-]{1,128})\/([\w-]{1,128})$/.exec(pathname);
      if (photoMatch && request.method === 'GET') {
        const [, albumId, photoId] = photoMatch;
        const record = await readAlbumRecord(bucket, albumId);
        if (!record) return json({ error: '사진을 찾을 수 없습니다.' }, 404);
        const isAdmin = await verifySession(request, env);
        const inAlbum = record.album?.photos?.some(p => p.id === photoId);
        if (!isAdmin && (!record.published || !inAlbum)) {
          return json({ error: '사진을 찾을 수 없습니다.' }, 404);
        }
        const obj = await bucket.get(`photos/${albumId}/${photoId}`);
        if (!obj) return json({ error: '사진을 찾을 수 없습니다.' }, 404);
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'image/jpeg');
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(obj.body, { status: 200, headers });
      }

      // Public / Admin audio binary: GET /api/audio/:albumId/:trackId
      const audioMatch = /^\/api\/audio\/([\w-]{1,128})\/([\w-]{1,128})$/.exec(pathname);
      if (audioMatch && request.method === 'GET') {
        const [, albumId, trackId] = audioMatch;
        const record = await readAlbumRecord(bucket, albumId);
        if (!record) return json({ error: '음원을 찾을 수 없습니다.' }, 404);
        const isAdmin = await verifySession(request, env);
        const inAlbum = record.album?.tracks?.some(t => (typeof t === 'string' ? t : t?.id) === trackId);
        if (!isAdmin && (!record.published || !inAlbum)) {
          return json({ error: '음원을 찾을 수 없습니다.' }, 404);
        }
        const obj = await bucket.get(`audio/${albumId}/${trackId}`);
        if (!obj) return json({ error: '음원을 찾을 수 없습니다.' }, 404);
        const headers = new Headers();
        obj.writeHttpMetadata(headers);
        if (!headers.has('Content-Type')) headers.set('Content-Type', 'audio/mpeg');
        headers.set('Cache-Control', 'no-store');
        headers.set('X-Content-Type-Options', 'nosniff');
        return new Response(obj.body, { status: 200, headers });
      }

      // Admin-only routes below
      const isAdmin = await verifySession(request, env);
      if (!isAdmin) return json({ error: '관리자 로그인이 필요합니다.' }, 401);

      // GET /api/admin/albums
      if (pathname === '/api/admin/albums' && request.method === 'GET') {
        const albums = [];
        let cursor;
        do {
          const listed = await bucket.list({ prefix: 'albums/', cursor });
          for (const item of listed.objects) {
            if (!item.key.endsWith('.json')) continue;
            const id = item.key.slice('albums/'.length, -'.json'.length);
            const record = await readAlbumRecord(bucket, id);
            if (record?.album) {
              albums.push({ id, title: record.album.title || '제목 없는 앨범', published: Boolean(record.published) });
            }
          }
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);
        return json({ albums });
      }

      // PUT /api/admin/albums/:albumId/photos/:photoId
      const adminPhotoMatch = /^\/api\/admin\/albums\/([\w-]{1,128})\/photos\/([\w-]{1,128})$/.exec(pathname);
      if (adminPhotoMatch && request.method === 'PUT') {
        const [, albumId, photoId] = adminPhotoMatch;
        const contentType = request.headers.get('Content-Type') || 'image/jpeg';
        if (!contentType.startsWith('image/')) {
          return json({ error: '이미지 파일만 업로드할 수 있습니다.' }, 400);
        }
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) {
          return json({ error: '사진 크기가 올바르지 않습니다.' }, 400);
        }
        const used = await totalBucketBytes(bucket);
        if (used + bytes.byteLength > MAX_STORAGE_BYTES) {
          return json({ error: 'R2 무료 안전 한도(8 GB)에 도달해 업로드를 중단했습니다.' }, 413);
        }
        await bucket.put(`photos/${albumId}/${photoId}`, bytes, {
          httpMetadata: { contentType },
        });
        return json({ id: photoId, size: bytes.byteLength });
      }

      // PUT /api/admin/albums/:albumId/audio/:trackId
      const adminAudioMatch = /^\/api\/admin\/albums\/([\w-]{1,128})\/audio\/([\w-]{1,128})$/.exec(pathname);
      if (adminAudioMatch && request.method === 'PUT') {
        const [, albumId, trackId] = adminAudioMatch;
        const contentType = request.headers.get('Content-Type') || 'audio/mpeg';
        if (!contentType.startsWith('audio/') && contentType !== 'application/octet-stream') {
          return json({ error: '음원 파일만 업로드할 수 있습니다.' }, 400);
        }
        const bytes = await request.arrayBuffer();
        if (bytes.byteLength === 0 || bytes.byteLength > 25 * 1024 * 1024) {
          return json({ error: '음원 파일은 곡당 25MB 이하여야 합니다.' }, 400);
        }
        const used = await totalBucketBytes(bucket);
        if (used + bytes.byteLength > MAX_STORAGE_BYTES) {
          return json({ error: 'R2 무료 안전 한도(8 GB)에 도달해 업로드를 중단했습니다.' }, 413);
        }
        await bucket.put(`audio/${albumId}/${trackId}`, bytes, {
          httpMetadata: { contentType },
        });
        return json({ id: trackId, size: bytes.byteLength });
      }

      // PUT /api/admin/albums/:id (create or update)
      const adminAlbumMatch = /^\/api\/admin\/albums\/([\w-]{1,128})$/.exec(pathname);
      if (adminAlbumMatch && request.method === 'PUT') {
        const id = adminAlbumMatch[1];
        const body = await request.json().catch(() => null);
        if (!body?.album) return json({ error: '앨범 정보가 올바르지 않습니다.' }, 400);
        const existing = await readAlbumRecord(bucket, id);
        const expectedRevision = body.expectedRevision ?? null;
        if ((existing?.album?.revision ?? null) !== expectedRevision) {
          return json({ error: '다른 화면에서 먼저 변경했습니다. 앨범을 다시 열어 주세요.' }, 409);
        }
        const record = { album: body.album, published: body.published !== false, updatedAt: Date.now() };
        await bucket.put(`albums/${id}.json`, JSON.stringify(record), {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        });
        return json({ album: record.album, published: record.published });
      }

      // POST /api/admin/albums/:id/unpublish
      const unpublishMatch = /^\/api\/admin\/albums\/([\w-]{1,128})\/unpublish$/.exec(pathname);
      if (unpublishMatch && request.method === 'POST') {
        const id = unpublishMatch[1];
        const body = await request.json().catch(() => null);
        const existing = await readAlbumRecord(bucket, id);
        if (!existing || existing.album?.revision !== body?.revision) {
          return json({ error: '앨범을 다시 열어 주세요.' }, 409);
        }
        const nextAlbum = { ...existing.album, revision: crypto.randomUUID() };
        const record = { album: nextAlbum, published: false, updatedAt: Date.now() };
        await bucket.put(`albums/${id}.json`, JSON.stringify(record), {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        });
        return json({ album: nextAlbum, published: false });
      }

      // POST /api/admin/albums/:id/cleanup
      const cleanupMatch = /^\/api\/admin\/albums\/([\w-]{1,128})\/cleanup$/.exec(pathname);
      if (cleanupMatch && request.method === 'POST') {
        const id = cleanupMatch[1];
        const existing = await readAlbumRecord(bucket, id);
        if (!existing) return json({ error: '앨범을 찾을 수 없습니다.' }, 404);
        const keep = new Set(existing.published ? (existing.album?.photos || []).map(p => p.id) : []);
        const toDelete = [];
        let cursor;
        do {
          const listed = await bucket.list({ prefix: `photos/${id}/`, cursor });
          for (const obj of listed.objects) {
            const photoId = obj.key.slice(`photos/${id}/`.length);
            if (!keep.has(photoId)) toDelete.push(obj.key);
          }
          cursor = listed.truncated ? listed.cursor : undefined;
        } while (cursor);
        if (toDelete.length) await bucket.delete(toDelete);
        return json({ deleted: toDelete.length });
      }

      return json({ error: '지원하지 않는 요청입니다.' }, 404);
    } catch (error) {
      return json({ error: error.message || '서버 요청을 처리하지 못했습니다.' }, 500);
    }
  },
};
