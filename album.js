import { music } from './config.js';

export const designs = {
  future: 'Future Archive',
  cinematic: 'Cinematic Memory',
  hifi: 'Digital Hi-Fi',
  aurora: '오로라 글래스 (Aurora Glass)',
  livinglab: '창경&AI융합',
  jinan1: '진안1 (치유음로)',
};
export const effects = {
  crossfade: '크로스페이드', 'soft-fade': '소프트 페이드',
  'slide-left': '왼쪽으로 슬라이드', 'slide-right': '오른쪽으로 슬라이드',
  'slide-up': '위로 슬라이드', 'slide-down': '아래로 슬라이드',
  'zoom-in': '줌 인', 'zoom-out': '줌 아웃', kenburns: 'Ken Burns',
  layers: '입체 레이어', random: '랜덤 전환', none: '효과 없음',
};
export const playbackModes = { sequential: '순서', shuffle: '랜덤' };
const legacyThemes = { forest: 'cinematic', sunset: 'cinematic', navy: 'future' };
const legacyEffects = { fade: 'soft-fade', slide: 'slide-left' };
export const validId = id => typeof id === 'string' && /^[\w-]{1,128}$/.test(id);
const tracks = new Map(music.map(track => [track.id, track]));

export const samplePhotos = {
  cover: './assets/cover.jpg', nature: './assets/nature.webp', sentimental: './assets/sentimental.webp',
};

export function emptyAlbum() {
  return {
    version: 1, revision: null, title: '', event: '', department: '', date: '', note: '', playlistCredit: '', footerNote: '',
    theme: 'forest', design: 'cinematic', interval: 5, transitionMs: 600, effect: 'crossfade',
    playback: 'sequential', customTrackNumbers: false, trackNumbers: {}, trackTitles: {}, tracks: [], photos: [],
  };
}

export function sampleAlbum() {
  return {
    ...emptyAlbum(), revision: 'sample-v1', design: 'livinglab', title: '음악을 따라 걷는 마음 치유의 길', event: '제5회 리빙랩데이',
    department: '제4회 졸업식', note: '한자리에 모여 나눈 이야기와 음악을 담았습니다.', playlistCredit: 'COMPOSED BY JYB', footerNote: '전주대 리빙랩',
    tracks: music.map(track => track.id),
    photos: Object.keys(samplePhotos).map(id => ({ id, name: `샘플 사진 ${id}`, sample: true })),
  };
}

export function normalizeAlbum(input) {
  if (input?.version !== 1 || !Array.isArray(input.photos) || !Array.isArray(input.tracks)) {
    throw new Error('앨범 정보 형식이 올바르지 않습니다.');
  }
  const string = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const photos = new Map();
  for (const item of input.photos) {
    if (!validId(item?.id) || photos.has(item.id)) continue;
    const photo = { id: item.id, name: string(item.name, 160) || '앨범 사진' };
    if (item.sample === true && Object.hasOwn(samplePhotos, item.id)) photo.sample = true;
    if (validId(item.resourceKey)) photo.resourceKey = item.resourceKey;
    photos.set(photo.id, photo);
  }
  const interval = Number(input.interval);
  const transitionMs = Number(input.transitionMs);
  const theme = Object.hasOwn(legacyThemes, input.theme) ? input.theme : 'forest';
  const normalizedTracks = [];
  const seenTrackIds = new Set();
  for (const item of input.tracks) {
    if (typeof item === 'string' && tracks.has(item) && !seenTrackIds.has(item)) {
      seenTrackIds.add(item);
      normalizedTracks.push(item);
    } else if (item && typeof item === 'object' && item.custom && validId(item.id) && !seenTrackIds.has(item.id)) {
      seenTrackIds.add(item.id);
      normalizedTracks.push({ id: item.id, title: string(item.title, 100) || '제목 없는 곡', custom: true });
    }
  }
  const trackNumbers = {};
  if (input.trackNumbers && typeof input.trackNumbers === 'object') {
    for (const id of Object.keys(input.trackNumbers)) {
      if (!seenTrackIds.has(id)) continue;
      const raw = input.trackNumbers[id];
      const label = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : string(raw, 12);
      if (label) trackNumbers[id] = label;
    }
  }
  const trackTitles = {};
  if (input.trackTitles && typeof input.trackTitles === 'object') {
    for (const id of Object.keys(input.trackTitles)) {
      if (!seenTrackIds.has(id)) continue;
      const label = string(input.trackTitles[id], 100);
      if (label) trackTitles[id] = label;
    }
  }
  return {
    version: 1, revision: validId(input.revision) ? input.revision : null,
    brandTitle: string(input.brandTitle, 60),
    title: string(input.title, 100), event: string(input.event, 100), department: string(input.department, 100),
    date: /^\d{4}-\d{2}-\d{2}$/.test(input.date) ? input.date : '', note: string(input.note, 500),
    playlistCredit: string(input.playlistCredit, 60), footerNote: string(input.footerNote, 30),
    theme, design: Object.hasOwn(designs, input.design) ? input.design : legacyThemes[theme],
    interval: Number.isInteger(interval) && interval >= 2 && interval <= 30 ? interval : 5,
    transitionMs: Number.isInteger(transitionMs) && transitionMs >= 200 && transitionMs <= 1800 ? transitionMs : 600,
    effect: Object.hasOwn(effects, input.effect) ? input.effect
      : Object.hasOwn(legacyEffects, input.effect) ? legacyEffects[input.effect] : 'crossfade',
    playback: Object.hasOwn(playbackModes, input.playback) ? input.playback : 'sequential',
    customTrackNumbers: input.customTrackNumbers === true, trackNumbers, trackTitles,
    tracks: normalizedTracks, photos: [...photos.values()],
  };
}

export function viewerUrl(identity) {
  const url = new URL('./index.html', import.meta.url);
  if (identity) url.searchParams.set('album', identity.id);
  if (identity?.resourceKey) url.searchParams.set('rk', identity.resourceKey);
  return url.href;
}

/** Return filename without extension for a catalog track. */
export function trackFileStem(track) {
  const filename = typeof track?.path === 'string' ? track.path.split('/').pop() ?? '' : '';
  return filename.replace(/\.[^.]+$/, '').trim();
}

/** Return the fallback display title for a catalog track. */
export function defaultTrackTitle(track) {
  const title = typeof track?.title === 'string' ? track.title.trim() : '';
  return title || trackFileStem(track) || track?.id || '제목 없는 곡';
}

/** Resolve the effective display title using custom album overrides when set. */
export function resolveTrackTitle(track, trackTitles) {
  const custom = typeof trackTitles?.[track?.id] === 'string' ? trackTitles[track.id].trim() : '';
  if (custom && custom !== track?.id) return custom;
  return defaultTrackTitle(track);
}

export function playerAlbum(album, loadPhoto, albumId = '') {
  return {
    ...album,
    tracks: album.tracks.map(item => {
      if (typeof item === 'string') {
        const track = tracks.get(item);
        if (!track) return null;
        return {
          ...track,
          title: resolveTrackTitle(track, album.trackTitles),
          displayNumber: album.customTrackNumbers ? album.trackNumbers?.[track.id] : undefined,
          src: new URL(track.path, import.meta.url).href,
        };
      }
      if (item && typeof item === 'object' && item.custom) {
        return {
          id: item.id,
          title: resolveTrackTitle(item, album.trackTitles),
          displayNumber: album.customTrackNumbers ? album.trackNumbers?.[item.id] : undefined,
          custom: true,
          src: item.file ? URL.createObjectURL(item.file) : (albumId ? `./api/audio/${encodeURIComponent(albumId)}/${encodeURIComponent(item.id)}` : ''),
        };
      }
      return null;
    }).filter(Boolean),
    photos: album.photos.map(photo => {
      if (photo.file) return { ...photo, load: () => photo.file };
      if (photo.sample) return { ...photo, src: new URL(samplePhotos[photo.id], import.meta.url).href };
      return { ...photo, load: signal => loadPhoto(photo, signal) };
    }),
  };
}
