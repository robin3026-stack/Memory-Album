import { config, isLocalPreview } from './config.js';
import { local } from './local.js';
import { drive } from './drive.js';
import { r2 } from './r2.js';
import { designs, playerAlbum, validId } from './album.js';
import { mountPlayer } from './player.js';
import { photoCache } from './photo-cache.js';
import { coordinateAlbumTabs } from './tab-control.js?v=tab1';

const demo = isLocalPreview;
const isCloudflare = !demo && config.mode === 'cloudflare';
const storage = demo ? local : isCloudflare ? r2 : drive;
const params = new URL(location.href).searchParams;
const id = params.get('album') ?? (demo ? 'demo' : null);
const resourceKey = params.get('rk');
const message = document.querySelector('#message');
const root = document.querySelector('#album');
try {
  if (!demo && config.mode !== 'drive' && !isCloudflare) throw new Error('공개 감상 앨범이 설정되지 않았습니다.');
  if (!id) throw new Error('행사 운영자가 공유한 감상 주소를 열어 주세요.');
  if (!validId(id) || (resourceKey && !validId(resourceKey))) throw new Error('유효한 감상 주소를 열어 주세요.');
  coordinateAlbumTabs(id);
  const identity = { id, resourceKey };
  const { album } = await storage.open(identity, true);
  const design = params.get('design');
  if (demo && Object.hasOwn(designs, design)) album.design = design;
  root.hidden = false;
  message.hidden = true;
  document.title = `${album.title || '행사 앨범'} · Memory Album`;
  const footerNote = document.querySelector('#footer-note');
  if (footerNote) footerNote.textContent = album.footerNote || '';
  const photoBackend = isCloudflare
    ? { ...r2, checkPhoto: (photo, signal) => r2.checkPhoto(identity, photo, signal) }
    : drive;
  const photos = demo ? null : photoCache(identity, album, photoBackend);
  mountPlayer(root, playerAlbum(album, (photo, signal) => photos
    ? photos.load(photo, signal) : storage.photo(identity, photo, signal, true), identity.id), {
    mediaSession: true, validatePhoto: photos?.validate,
  });
} catch (error) {
  message.hidden = false;
  message.textContent = error.message || '앨범을 열 수 없습니다.';
}
