import { config, isLocalPreview, music } from './config.js';
import {
  defaultTrackTitle, designs, effects, emptyAlbum, normalizeAlbum,
  playbackModes, playerAlbum, resolveTrackTitle, samplePhotos, trackFileStem, viewerUrl,
} from './album.js';
import { mountPlayer } from './player.js';
import { local } from './local.js';
import { connect, connected, disconnect, drive, prepareGoogle } from './drive.js';
import { r2, connected as r2Connected, disconnect as r2Disconnect } from './r2.js';
import { drafts } from './drafts.js';

const isLocal = isLocalPreview;
const isCloudflare = !isLocal && config.mode === 'cloudflare';
const storage = isLocal ? local : isCloudflare ? r2 : drive;
const isSignedIn = () => isCloudflare ? r2Connected() : connected();
const get = id => document.getElementById(id);
const editor = get('editor'), fields = get('editor-fields');
const controls = editor.elements;
const photoInput = get('photo-files'), audioInput = get('audio-files'), replacement = get('replacement'), musicSelect = get('music-select');
const infoFields = ['brandTitle', 'title', 'event', 'department', 'date', 'note', 'playlistCredit', 'footerNote', 'design', 'playback', 'interval', 'transitionMs', 'effect'];
let identity = {}, draft = emptyAlbum(), published = false, dirty = false, busy = false;
let previewPlayer, replaceId, draftKey;
let draftScope = isLocal ? 'local' : null;
const thumbnails = [];

function status(text, warning = false) {
  get('status').textContent = text;
  get('status').classList.toggle('warning', warning);
}

function setFields() {
  for (const key of infoFields) controls[key].value = draft[key] ?? '';
  controls.customTrackNumbers.checked = Boolean(draft.customTrackNumbers);
}

function renderPublication() {
  get('publication').textContent = published ? '공개 중' : '비공개';
  get('link-row').hidden = !published;
  get('unpublish').hidden = !published;
  get('cleanup').hidden = isLocal || !identity.id;
  if (published) get('open-view').href = get('album-link').value = viewerUrl(identity);
}

async function refreshList() {
  const albums = await storage.list();
  get('albums').replaceChildren(...albums.map(album => {
    const li = document.createElement('li');
    const button = makeButton(album.title || '제목 없는 앨범', () => open(album));
    button.dataset.album = album.id;
    if (album.id === identity.id) button.setAttribute('aria-current', 'true');
    li.append(button);
    return li;
  }));
}

async function refreshDraftList() {
  const list = get('draft-list');
  const saved = draftScope ? await drafts.list(draftScope) : [];
  saved.sort((first, second) => second.savedAt - first.savedAt);
  list.replaceChildren(new Option('초안을 선택하세요', ''), ...saved.map(record => new Option(record.album.title || '제목 없는 초안', record.key)));
  get('draft-choice').hidden = !saved.length;
}

async function run(action) {
  if (busy) return;
  busy = fields.disabled = get('new-album').disabled = get('disconnect').disabled = true;
  get('connect').disabled = true;
  get('albums').inert = true;
  get('draft-list').disabled = true;
  try { await action(); }
  catch (error) { status(error.message || '작업에 실패했습니다.', true); }
  finally {
    busy = fields.disabled = get('disconnect').disabled = get('connect').disabled = false;
    get('cf-connect').disabled = false;
    get('albums').inert = false;
    get('draft-list').disabled = false;
    get('new-album').disabled = !isLocal && (!isSignedIn() || !draftScope);
    get('disconnect').hidden = isLocal || !isSignedIn();
    get('connect').hidden = isLocal || isCloudflare || isSignedIn();
    get('cf-login').hidden = !isCloudflare || isSignedIn();
  }
}

function allowDiscard() { return !dirty || confirm('저장하지 않은 수정 내용을 닫을까요?'); }

function show(nextIdentity, result, key = nextIdentity.id || crypto.randomUUID()) {
  identity = nextIdentity;
  draftKey = key;
  draft = result.album;
  published = result.published;
  dirty = false;
  setFields();
  renderMedia();
  renderPublication();
  get('consent').checked = false;
  get('failure').checked = false;
  editor.hidden = false;
}

function open(album) {
  if (!allowDiscard()) return;
  void run(async () => {
    const nextIdentity = { id: album.id, resourceKey: album.resourceKey };
    show(nextIdentity, await storage.open(nextIdentity));
    for (const button of get('albums').querySelectorAll('button')) {
      if (button.dataset.album === album.id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    status('');
  });
}

function makeButton(text, action) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.addEventListener('click', action);
  return button;
}

function mediaRow(label, actions, leading, titleControl) {
  const li = document.createElement('li');
  const buttons = document.createElement('div');
  const textLabel = typeof label === 'string' ? label : '';
  buttons.className = 'row-actions';
  for (const [text, callback, disabled] of actions) {
    const button = makeButton(text, callback);
    button.setAttribute('aria-label', `${textLabel} ${text}`);
    button.disabled = Boolean(disabled);
    buttons.append(button);
  }
  if (leading) li.append(leading);
  if (titleControl) {
    li.append(titleControl, buttons);
  } else {
    const name = document.createElement('span');
    name.textContent = textLabel;
    li.append(name, buttons);
  }
  return li;
}

function move(kind, index, step) {
  const items = draft[kind];
  const next = index + step;
  if (next < 0 || next >= items.length) return;
  [items[index], items[next]] = [items[next], items[index]];
  changed();
  const list = get(kind);
  const buttons = list.children[next].querySelectorAll('button');
  const button = buttons[step < 0 ? 0 : 1];
  (button.disabled ? buttons[step < 0 ? 1 : 0] : button).focus();
}

function remove(kind, index) {
  const [removed] = draft[kind].splice(index, 1);
  if (kind === 'tracks' && removed) {
    delete draft.trackNumbers?.[removed];
    delete draft.trackTitles?.[removed];
  }
  changed();
}

function clearThumbnails() {
  for (const dispose of thumbnails.splice(0)) dispose();
}

function thumbnail(photo) {
  const image = document.createElement('img');
  image.alt = '';
  if (photo.sample) { image.src = samplePhotos[photo.id]; return image; }
  const controller = new AbortController();
  let url;
  thumbnails.push(() => { controller.abort(); if (url) URL.revokeObjectURL(url); });
  const load = () => {
    if (controller.signal.aborted) return;
    const blob = photo.file ? Promise.resolve(photo.file) : storage.photo(identity, photo, controller.signal);
    void blob.then(file => {
      if (!controller.signal.aborted) image.src = url = URL.createObjectURL(file);
    }).catch(() => { if (!controller.signal.aborted) image.classList.add('unavailable'); });
  };
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    load();
  });
  observer.observe(image);
  thumbnails.push(() => observer.disconnect());
  return image;
}

function trackOrderControl(id, title, index) {
  if (!draft.customTrackNumbers) {
    const badge = document.createElement('span');
    badge.className = 'track-order-badge';
    badge.textContent = String(index + 1).padStart(2, '0');
    return badge;
  }
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 12;
  input.className = 'track-order-input';
  const fallback = String(index + 1).padStart(2, '0');
  input.placeholder = fallback;
  input.value = draft.trackNumbers?.[id] ?? fallback;
  input.setAttribute('aria-label', `${title} 표시 순서`);
  input.addEventListener('input', () => {
    draft.trackNumbers ??= {};
    const value = input.value.trim().slice(0, 12);
    if (value) draft.trackNumbers[id] = value;
    else delete draft.trackNumbers[id];
    dirty = true;
  });
  return input;
}

function trackTitleControl(song) {
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 100;
  input.className = 'track-title-input';
  const fallback = defaultTrackTitle(song);
  input.placeholder = fallback;
  input.value = resolveTrackTitle(song, draft.trackTitles);
  input.setAttribute('aria-label', `${fallback} 표시 제목`);
  input.addEventListener('input', () => {
    draft.trackTitles ??= {};
    const value = input.value.trim().slice(0, 100);
    if (value) draft.trackTitles[song.id] = value;
    else delete draft.trackTitles[song.id];
    dirty = true;
  });
  return input;
}

function renderMedia() {
  clearThumbnails();
  const actions = (kind, index) => [
    ['위로', () => move(kind, index, -1), index === 0],
    ['아래로', () => move(kind, index, 1), index === draft[kind].length - 1],
  ];
  const photoList = get('photos'), trackList = get('tracks');
  photoList.replaceChildren(...draft.photos.map((photo, index) => mediaRow(photo.name, [
    ...actions('photos', index), ['교체', () => { replaceId = photo.id; replacement.click(); }],
    ['삭제', () => remove('photos', index)],
  ], thumbnail(photo))));
  trackList.replaceChildren(...draft.tracks.map((item, index) => {
    const isCustom = item && typeof item === 'object' && item.custom;
    const id = isCustom ? item.id : item;
    const song = isCustom ? item : music.find(track => track.id === id);
    if (!song) return null;
    const title = resolveTrackTitle(song, draft.trackTitles);
    return mediaRow(title, [...actions('tracks', index), ['삭제', () => remove('tracks', index)]], trackOrderControl(id, title, index), trackTitleControl(song));
  }).filter(Boolean));
  const usedTrackIds = new Set(draft.tracks.map(item => (typeof item === 'string' ? item : item?.id)));
  musicSelect.replaceChildren(...music.filter(track => !usedTrackIds.has(track.id)).map(track => new Option(defaultTrackTitle(track), track.id)));
  if (!musicSelect.length) musicSelect.add(new Option('추가할 곡이 없습니다.', ''));
  const unavailable = !musicSelect.value;
  musicSelect.disabled = get('add-track').disabled = unavailable;
}

function changed() { dirty = true; renderMedia(); }

async function preparePhoto(file) {
  if (file.size === 0 || file.size > 25 * 1024 * 1024) throw new Error('사진은 장당 25MB 이하여야 합니다.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('읽을 수 없는 사진입니다. JPEG 또는 PNG로 변환해 주세요.'); });
  try {
    const ratio = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
    const context = canvas.getContext('2d', { alpha: false });
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('사진을 최적화할 수 없습니다.');
    return { id: crypto.randomUUID(), name: `${file.name.replace(/\.[^.]+$/, '').slice(0, 150)}.jpg`, file: blob };
  } finally { bitmap.close(); }
}

function addPhotos(input, replacing) {
  const files = [...input.files];
  input.value = '';
  if (!files.length) return;
  void run(async () => {
    const errors = [];
    let added = 0;
    for (const file of files) {
      status(`사진 처리 중 (${added + errors.length + 1} / ${files.length})`);
      try {
        const photo = await preparePhoto(file);
        if (replacing) {
          const index = draft.photos.findIndex(item => item.id === replacing);
          if (index < 0) throw new Error('교체할 사진이 없습니다.');
          draft.photos[index] = photo;
        } else draft.photos.push(photo);
        added += 1;
      } catch (error) { errors.push(`${file.name} · ${error.message}`); }
    }
    if (added) changed();
    status(errors.length ? errors.join(' / ') : `${added}장 ${replacing ? '교체' : '추가'}했습니다.`, errors.length > 0);
  });
}

if (audioInput) {
  audioInput.addEventListener('change', () => {
    const files = [...audioInput.files];
    audioInput.value = '';
    if (!files.length) return;
    let added = 0;
    const errors = [];
    for (const file of files) {
      if (file.size === 0 || file.size > 25 * 1024 * 1024) {
        errors.push(`${file.name} · 음원은 파일당 25MB 이하여야 합니다.`);
        continue;
      }
      const title = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 100) || '제목 없는 곡';
      draft.tracks.push({ id: crypto.randomUUID(), title, custom: true, file });
      added += 1;
    }
    if (added) changed();
    status(errors.length ? errors.join(' / ') : `${added}곡 추가했습니다.`, errors.length > 0);
  });
}

function draftForPreview() {
  return { ...normalizeAlbum(draft), photos: draft.photos };
}

for (const [id, label] of Object.entries(designs)) {
  controls.design.add(new Option(label, id));
  const button = makeButton(label, () => {
    if (draft.design === id) return;
    draft.design = controls.design.value = id;
    dirty = true;
    previewPlayer?.setDesign(id);
    updatePreviewDesigns();
  });
  button.dataset.design = id;
  get('preview-designs').append(button);
}
for (const [id, label] of Object.entries(playbackModes)) controls.playback.add(new Option(label, id));
for (const [id, label] of Object.entries(effects)) controls.effect.add(new Option(label, id));
get('failure-row').hidden = !isLocal;
get('consent-row').hidden = isLocal;
editor.addEventListener('input', event => {
  const key = event.target.name;
  if (!infoFields.includes(key)) return;
  draft[key] = ['interval', 'transitionMs'].includes(key) ? event.target.valueAsNumber : event.target.value;
  dirty = true;
});
photoInput.addEventListener('change', () => addPhotos(photoInput));
replacement.addEventListener('change', () => addPhotos(replacement, replaceId));
get('add-track').onclick = () => {
  const song = music.find(track => track.id === musicSelect.value);
  if (!song) return;
  draft.tracks.push(song.id);
  draft.trackTitles ??= {};
  if (!draft.trackTitles[song.id]) {
    draft.trackTitles[song.id] = trackFileStem(song) || defaultTrackTitle(song);
  }
  changed();
};
get('custom-track-numbers').addEventListener('change', event => {
  draft.customTrackNumbers = event.target.checked;
  changed();
});
get('new-album').onclick = () => {
  if (!allowDiscard()) return;
  for (const button of get('albums').querySelectorAll('button')) button.removeAttribute('aria-current');
  show({}, { album: emptyAlbum(), published: false });
  status('');
  controls.title.focus();
};
get('save-draft').onclick = () => void run(async () => {
  if (!draftScope || (!isLocal && !isSignedIn())) throw new Error('관리자 연결을 다시 해 주세요.');
  await drafts.save({ scope: draftScope, key: draftKey, identity, album: draft });
  dirty = false;
  await refreshDraftList();
  status('이 브라우저에 초안을 저장했습니다.');
});
get('draft-list').onchange = event => {
  const key = event.target.value;
  event.target.value = '';
  if (!key || !allowDiscard()) return;
  void run(async () => {
    if (!draftScope || (!isLocal && !isSignedIn())) throw new Error('관리자 연결을 다시 해 주세요.');
    const saved = await drafts.read(draftScope, key);
    if (!saved) throw new Error('저장된 초안을 찾을 수 없습니다.');
    const current = saved.identity.id ? await storage.open(saved.identity) : null;
    show(saved.identity, { album: saved.album, published: current?.published ?? false }, key);
    const changedSinceSave = current && current.album.revision !== saved.album.revision;
    status(changedSinceSave ? '초안 저장 이후 공개본이 변경됐습니다. 게시 전 현재 앨범을 확인해 주세요.' : '저장한 초안을 열었습니다.', Boolean(changedSinceSave));
  });
};
function updatePreviewDesigns() {
  for (const button of get('preview-designs').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.design === draft.design));
  }
}
get('preview').onclick = () => {
  if (!editor.reportValidity()) return;
  const dialog = get('preview-dialog');
  dialog.showModal();
  previewPlayer = mountPlayer(get('preview-player'), playerAlbum(draftForPreview(), (photo, signal) => storage.photo(identity, photo, signal), identity?.id));
  updatePreviewDesigns();
};
get('preview-dialog').addEventListener('close', () => { previewPlayer?.dispose(); previewPlayer = undefined; });
editor.addEventListener('submit', event => {
  event.preventDefault();
  if (!isLocal && !get('consent').checked) { status('사진과 앨범 링크 공개에 동의해 주세요.', true); return; }
  if (!draft.title.trim() || !draft.event.trim()) { status('앨범 제목과 행사명을 입력해 주세요.', true); return; }
  void run(async () => {
    if (!draftScope || (!isLocal && !isSignedIn())) throw new Error('관리자 연결을 다시 해 주세요.');
    status('게시 중입니다.');
    const savedKey = draftKey;
    try {
      const result = await storage.publish(identity, draft, { fail: isLocal && get('failure').checked, progress: status });
      show(identity, result);
      status(result.warning || '게시했습니다. 같은 감상 주소에서 확인할 수 있습니다.', Boolean(result.warning));
    } catch (error) {
      renderPublication();
      throw error;
    }
    try {
      await drafts.remove(draftScope, savedKey);
      await refreshList();
      await refreshDraftList();
    } catch { status('게시했습니다. 저장된 초안 또는 앨범 목록을 다시 확인해 주세요.', true); }
  });
});
get('unpublish').onclick = () => {
  if (!confirm('앨범 링크와 행사 사진의 공개 공유를 해제할까요?')) return;
  void run(async () => {
    const result = await storage.unpublish(identity, draft.revision);
    draft.revision = result.album.revision;
    published = false;
    renderPublication();
    status(result.warning || '앨범 공개를 해제했습니다.', Boolean(result.warning));
  });
};
get('cleanup').onclick = () => {
  if (!confirm('현재 공개 앨범에 포함되지 않은 사진의 링크 공유를 해제할까요?')) return;
  void run(async () => {
    const failures = await storage.cleanup(identity);
    status(failures ? `사진 ${failures}장의 공유 해제를 완료하지 못했습니다.` : '사진 공유를 정리했습니다.', Boolean(failures));
  });
};
get('copy').onclick = async () => {
  try { await navigator.clipboard.writeText(get('album-link').value); status('감상 주소를 복사했습니다.'); }
  catch { get('album-link').select(); status('선택된 감상 주소를 복사해 주세요.'); }
};
window.addEventListener('beforeunload', event => { if (dirty) event.preventDefault(); });

if (isLocal) {
  get('storage-state').textContent = '로컬 테스트 · 게시 데이터는 이 브라우저에 저장됩니다.';
  void run(async () => {
    await refreshList();
    show({ id: 'demo' }, await storage.open({ id: 'demo' }));
    get('albums').querySelector('[data-album="demo"]').setAttribute('aria-current', 'true');
    await refreshDraftList();
  });
} else if (isCloudflare) {
  get('storage-state').textContent = 'Cloudflare R2 저장소로 행사 앨범을 관리합니다.';
  get('cf-login').hidden = false;
  get('cf-login').addEventListener('submit', event => {
    event.preventDefault();
    const password = get('cf-password').value;
    void run(async () => {
      const nextScope = await r2.connect(password);
      get('cf-password').value = '';
      draftScope = nextScope;
      await refreshList();
      await refreshDraftList();
      status('Cloudflare R2에 연결했습니다.');
    });
  });
  get('disconnect').onclick = () => {
    if (!allowDiscard()) return;
    r2Disconnect();
    draftScope = null;
    clearThumbnails();
    dirty = false;
    identity = {};
    draft = emptyAlbum();
    published = false;
    get('albums').replaceChildren();
    get('draft-choice').hidden = true;
    editor.hidden = get('disconnect').hidden = get('new-album').disabled = true;
    get('cf-login').hidden = false;
    status('연결을 해제했습니다.');
  };
} else if (config.mode === 'drive') {
  get('storage-state').textContent = '운영자 Google 계정으로 연결해 행사 앨범을 관리합니다.';
  get('connect').hidden = false;
  get('connect').disabled = !config.clientId || !config.browserKey || !config.operatorFingerprint;
  if (get('connect').disabled) status('운영자 Google Drive 연결을 준비하고 있습니다.', true);
  else {
    get('connect').disabled = true;
    void prepareGoogle().then(() => { get('connect').disabled = false; }).catch(error => {
      status(error.message, true);
      get('connect').disabled = false;
    });
  }
  get('connect').onclick = () => void run(async () => {
    if (!globalThis.google?.accounts?.oauth2) {
      await prepareGoogle();
      status('Google Drive 연결을 한 번 더 눌러 주세요.');
      return;
    }
    await connect();
    let nextScope;
    try {
      nextScope = await drive.accountKey();
      await drive.prepareFolder();
    }
    catch (error) { disconnect(); throw error; }
    if (draftScope !== nextScope) {
      clearThumbnails();
      editor.hidden = true;
      dirty = false;
      identity = {};
      draft = emptyAlbum();
      published = false;
      get('albums').replaceChildren();
      get('draft-choice').hidden = true;
    }
    draftScope = nextScope;
    await refreshList();
    await refreshDraftList();
    status('Google Drive에 연결했습니다.');
  });
  get('disconnect').onclick = () => {
    if (!allowDiscard()) return;
    disconnect();
    draftScope = null;
    clearThumbnails();
    dirty = false;
    identity = {};
    draft = emptyAlbum();
    published = false;
    get('albums').replaceChildren();
    get('draft-choice').hidden = true;
    editor.hidden = get('disconnect').hidden = get('new-album').disabled = true;
    get('connect').hidden = false;
    status('Google Drive 연결을 해제했습니다.');
  };
} else {
  status('외부 주소에서는 운영자 Google Drive 설정이 필요합니다.', true);
}
