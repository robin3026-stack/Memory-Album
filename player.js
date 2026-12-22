// NFC-Album의 공통 플레이어와 JINAN1의 단일 audio 재생 흐름을 사용한다.
import { designs, playbackModes } from './album.js';
import { audioCache } from './audio-cache.js';
import { mountSlideshow } from './slideshow.js';
import { playlistOrder } from './playlist.js';

const clock = seconds => Number.isFinite(seconds)
  ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '0:00';

const photoLayer = '<div class="photo-layer" hidden><div class="photo-fill" aria-hidden="true"></div><img alt=""></div>';

export function mountPlayer(root, album, options = {}) {
  root.classList.add('album-player');
  root.innerHTML = `<div class="album-shell">
    <header class="album-heading"><div class="album-brand"><i aria-hidden="true"></i> <span class="brand-text"></span></div>
      <div class="event-meta"><span class="event"></span><span class="department"></span><time></time></div>
      <h1></h1><p class="note"></p><div class="department-bridge" hidden><a class="bridge-chip remember" href="https://blog.naver.com/2022startup" target="_blank" rel="noopener noreferrer" title="창업경영금융학과 블로그 바로가기"><span class="bridge-kicker">REMEMBER</span><span class="bridge-name">창업경영금융학과</span><span class="bridge-arrow" aria-hidden="true">↗</span></a><a class="bridge-chip welcome" href="https://blog.naver.com/2026startup" target="_blank" rel="noopener noreferrer" title="AI융합비즈니스학과 블로그 바로가기"><span class="bridge-kicker">WELCOME</span><span class="bridge-name">AI융합비즈니스학과</span><span class="bridge-arrow" aria-hidden="true">↗</span></a></div></header>
    <section class="gallery" aria-label="행사 사진"><figure class="frame" data-effect="none">
      <p class="placeholder">등록된 사진이 없습니다.</p>${photoLayer}${photoLayer}</figure>
      <div class="photo-controls">
        <button type="button" aria-label="이전 사진"><span class="chevron left" aria-hidden="true"></span></button>
        <span class="photo-count"></span>
        <button type="button" aria-label="다음 사진"><span class="chevron right" aria-hidden="true"></span></button>
        <button type="button" class="slideshow"><span class="slide-state" aria-hidden="true"></span><span class="control-text"></span></button>
        <button type="button" class="fullscreen-audio" aria-label="음악 재생" hidden><span class="mini-play-icon" aria-hidden="true"></span><span class="mini-track-title"></span></button>
        <button type="button" class="fullscreen-toggle" aria-label="사진 전체 화면" aria-pressed="false"><span class="fullscreen-icon" aria-hidden="true"></span><span class="fullscreen-text">전체 화면</span></button>
      </div><p class="photo-status" role="status" hidden></p>
    </section>
    <section class="music-card" aria-label="음악 플레이어">
      <div class="deck"><div class="current-track"><div class="music-icon" aria-hidden="true"><i></i><i></i><i></i></div>
        <div class="now-playing"><span class="track-label">현재 곡</span><h2></h2></div>
        <button type="button" class="shuffle repeat" aria-label="한 곡 반복" aria-pressed="false" title="한 곡 반복"><svg class="repeat-orbit" viewBox="0 0 44 28" aria-hidden="true"><path d="M2.5 12 A9.5 9.5 0 0 1 12 2.5 H32 A9.5 9.5 0 0 1 41 10.5"/><polyline points="37.8,8.3 41.2,11 43,7"/><path d="M41.5 16 A9.5 9.5 0 0 1 32 25.5 H12 A9.5 9.5 0 0 1 3 17.5"/><polyline points="6.2,19.7 2.8,17 1,21"/></svg><span class="repeat-text">1곡</span></button>
        <button type="button" class="shuffle mode-switch" aria-label="순서/랜덤 전환" aria-pressed="false" title="순서/랜덤 전환"><span class="mode-option" data-mode="sequential">순서</span><span class="mode-divider" aria-hidden="true"></span><span class="mode-option" data-mode="shuffle">랜덤</span></button></div>
      <div class="transport">
        <button type="button" aria-label="이전 곡"><span class="skip-icon" aria-hidden="true"></span></button>
        <button type="button" class="play-button" aria-label="재생"><span class="play-icon" aria-hidden="true"></span></button>
        <button type="button" aria-label="다음 곡"><span class="skip-icon" aria-hidden="true"></span></button>
      </div><div class="timeline"><input class="seek" aria-label="재생 위치" type="range" min="0" max="1" step=".1" value="0" disabled>
        <div class="time"><span>0:00</span><span>0:00</span></div></div>
      <p class="player-error" role="status" hidden></p></div>
      <div class="list-block"><div class="list-header"><h3>PlayList</h3><span class="playlist-credit"></span></div><ol class="playlist"></ol></div>
      <audio preload="metadata"></audio>
    </section></div>`;

  const find = selector => root.querySelector(selector);
  const setDesign = design => {
    const resolved = Object.hasOwn(designs, design) ? design : 'cinematic';
    root.dataset.design = resolved;
    find('.department-bridge').hidden = resolved !== 'livinglab';
  };
  setDesign(album.design);
  find('.brand-text').textContent = album.brandTitle || '진안 치유음로(音路)';
  find('.event').textContent = album.event;
  find('.department').textContent = album.department;
  find('h1').textContent = album.title || '행사 앨범';
  find('time').dateTime = album.date;
  find('time').textContent = album.date.replaceAll('-', '.');
  find('.note').textContent = album.note;
  find('.playlist-credit').textContent = album.playlistCredit || '';

  const [previous, toggle, next] = root.querySelectorAll('.transport button');
  const [elapsed, duration] = root.querySelectorAll('.time span');
  const audio = find('audio'), seek = find('.seek'), shuffle = find('.shuffle:not(.repeat)'), repeat = find('.repeat');
  const error = find('.player-error'), list = find('.playlist');
  const gallery = find('.gallery');
  const fullscreenButton = find('.fullscreen-toggle');
  const fullscreenAudio = find('.fullscreen-audio');
  const miniTrackTitle = find('.mini-track-title');
  const order = playlistOrder(album.tracks.length, album.playback);
  const tracksCache = audioCache();
  const session = options.mediaSession ? navigator.mediaSession : undefined;
  let playRequest = 0;
  let loadController = null;
  let loadingForPlay = false;
  let currentObjectUrl = null;
  let photoFullscreen = false;

  function notice(message) {
    error.textContent = message;
    error.hidden = !message;
  }

  function releaseObjectUrl() {
    if (currentObjectUrl) {
      URL.revokeObjectURL(currentObjectUrl);
      currentObjectUrl = null;
    }
  }

  function clearAudio() {
    delete audio.dataset.track;
    audio.removeAttribute('src');
    releaseObjectUrl();
    audio.load();
    syncTime();
  }

  function attachTrack(song, blob) {
    releaseObjectUrl();
    audio.dataset.track = song.id;
    if (blob) {
      currentObjectUrl = URL.createObjectURL(blob);
      audio.src = currentObjectUrl;
    } else {
      audio.src = song.src;
    }
    audio.load();
    syncTime();
  }

  async function play() {
    if (!album.tracks.length) return;
    const song = album.tracks[order.current];
    if (!song) return;
    const request = ++playRequest;
    loadController?.abort();
    loadController = null;
    notice('');
    if (audio.dataset.track !== song.id) {
      const controller = new AbortController();
      loadController = controller;
      loadingForPlay = true;
      const loadingTimer = setTimeout(() => {
        if (request === playRequest && !controller.signal.aborted) notice('음원을 불러오는 중입니다...');
      }, 250);
      try {
        const blob = await tracksCache.load(song.src, controller.signal);
        if (request !== playRequest || controller.signal.aborted) return;
        attachTrack(song, blob);
      } catch (failure) {
        if (request === playRequest && failure.name !== 'AbortError') {
          notice('음원 파일을 불러올 수 없습니다.');
        }
        return;
      } finally {
        clearTimeout(loadingTimer);
        if (loadController === controller) {
          loadController = null;
          loadingForPlay = false;
        }
      }
      if (request !== playRequest) return;
      notice('');
    }
    try { await audio.play(); }
    catch (failure) {
      if (request === playRequest && failure.name !== 'AbortError') {
        notice('재생할 수 없습니다. 다시 재생을 누르거나 다른 곡을 선택하세요.');
      }
    }
  }

  function pause() {
    playRequest += 1;
    loadController?.abort();
    loadController = null;
    loadingForPlay = false;
    if (error.textContent === '음원을 불러오는 중입니다...') notice('');
    audio.pause();
  }

  function showTrack({ deferPeek = false } = {}) {
    const song = album.tracks[order.current];
    const title = song?.title || '등록된 음악이 없습니다';
    find('h2').textContent = title;
    miniTrackTitle.textContent = title;
    if (!song) return;
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    list.children[order.current]?.firstElementChild.setAttribute('aria-current', 'true');
    if (audio.dataset.track !== song.id) {
      const request = ++playRequest;
      loadController?.abort();
      loadController = null;
      audio.pause();
      clearAudio();
      if (!deferPeek) {
        const controller = new AbortController();
        loadController = controller;
        void tracksCache.peek(song.src, controller.signal).then(blob => {
          if (request !== playRequest || controller.signal.aborted || !blob) return;
          attachTrack(song, blob);
        }).catch(() => {}).finally(() => {
          if (loadController === controller) loadController = null;
        });
      }
    }
    if (session && !audio.paused && typeof MediaMetadata === 'function') {
      session.metadata = new MediaMetadata({ title: song.title, album: album.title || album.event });
    }
  }

  function select(index, autoplay) {
    if (index === null || !album.tracks.length) return;
    order.select(index);
    notice('');
    showTrack({ deferPeek: autoplay });
    if (autoplay) void play();
  }

  function updateMode() {
    shuffle.setAttribute('aria-pressed', String(order.mode === 'shuffle'));
    shuffle.dataset.mode = order.mode;
    shuffle.setAttribute('aria-label', `재생 방식 전환 (현재 ${playbackModes[order.mode]})`);
  }

  list.replaceChildren(...album.tracks.map((song, index) => {
    const row = document.createElement('li'), button = document.createElement('button');
    const number = document.createElement('span'), title = document.createElement('span');
    number.className = 'track-number';
    number.setAttribute('aria-hidden', 'true');
    number.textContent = album.customTrackNumbers && song.displayNumber
      ? String(song.displayNumber) : String(index + 1).padStart(2, '0');
    title.textContent = song.title;
    button.type = 'button';
    button.append(number, title);
    button.addEventListener('click', () => select(index, true));
    row.append(button);
    return row;
  }));
  find('.list-block').hidden = !album.tracks.length;
  toggle.disabled = !album.tracks.length;
  repeat.disabled = !album.tracks.length;
  fullscreenAudio.hidden = !album.tracks.length;
  fullscreenButton.disabled = !album.photos.length;
  previous.disabled = next.disabled = shuffle.disabled = album.tracks.length < 2;
  previous.onclick = () => select(order.previous(), !audio.paused || loadingForPlay);
  next.onclick = () => select(order.next(), !audio.paused || loadingForPlay);
  toggle.onclick = fullscreenAudio.onclick = () => (audio.paused && !loadingForPlay) ? void play() : pause();

  function syncFullscreen(active) {
    photoFullscreen = active;
    gallery.classList.toggle('is-fullscreen', active);
    root.dataset.photoFullscreen = String(active);
    fullscreenButton.setAttribute('aria-pressed', String(active));
    fullscreenButton.setAttribute('aria-label', active ? '전체 화면 닫기' : '사진 전체 화면');
    fullscreenButton.querySelector('.fullscreen-text').textContent = active ? '화면 축소' : '전체 화면';
  }

  async function setPhotoFullscreen(active) {
    if (active && !album.photos.length) return;
    syncFullscreen(active);
    if (active) {
      if (document.fullscreenElement !== gallery && typeof gallery.requestFullscreen === 'function') {
        try { await gallery.requestFullscreen(); } catch { /* CSS 전체 화면 유지 */ }
      }
    } else if (document.fullscreenElement === gallery && typeof document.exitFullscreen === 'function') {
      try { await document.exitFullscreen(); } catch { /* 이미 종료됨 */ }
    }
  }

  const onKeyDown = event => {
    if (event.key === 'Escape' && photoFullscreen && document.fullscreenElement !== gallery) {
      void setPhotoFullscreen(false);
    }
  };
  const onFullscreenChange = () => {
    if (photoFullscreen && document.fullscreenElement !== gallery) {
      syncFullscreen(false);
    }
  };
  fullscreenButton.onclick = () => void setPhotoFullscreen(!photoFullscreen);
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('fullscreenchange', onFullscreenChange);
  shuffle.onclick = () => { order.toggle(); updateMode(); };
  repeat.onclick = () => {
    audio.loop = !audio.loop;
    repeat.setAttribute('aria-pressed', String(audio.loop));
  };
  const handlers = {
    play, pause,
    previoustrack: () => select(order.previous(), true), nexttrack: () => select(order.next(), true),
    seekto: ({ seekTime }) => { if (Number.isFinite(seekTime) && !seek.disabled) audio.currentTime = seekTime; },
  };
  for (const event of ['play', 'pause', 'ended', 'emptied']) {
    audio.addEventListener(event, () => {
      const playing = !audio.paused && !audio.ended;
      root.dataset.playing = String(playing);
      toggle.setAttribute('aria-label', playing ? '일시정지' : '재생');
      fullscreenAudio.setAttribute('aria-label', playing ? '음악 일시정지' : '음악 재생');
      if (event === 'play' && session) {
        showTrack();
        for (const [action, handler] of Object.entries(handlers)) {
          try { session.setActionHandler(action, handler); } catch { /* OS가 지원하는 동작만 등록 */ }
        }
      }
    });
  }
  audio.onended = () => select(order.next(true), true);
  audio.onerror = () => { if (audio.hasAttribute('src')) notice('음원 파일을 불러올 수 없습니다.'); };
  function syncTime() {
    seek.disabled = !Number.isFinite(audio.duration) || audio.duration <= 0;
    seek.max = seek.disabled ? 1 : audio.duration;
    seek.value = audio.currentTime || 0;
    seek.style.setProperty('--progress', seek.disabled ? '0%' : `${audio.currentTime / audio.duration * 100}%`);
    elapsed.textContent = clock(audio.currentTime);
    duration.textContent = clock(audio.duration);
  }
  audio.ontimeupdate = audio.ondurationchange = audio.onemptied = syncTime;
  seek.oninput = () => { if (!seek.disabled) audio.currentTime = Number(seek.value); };
  showTrack();
  updateMode();
  const stopSlides = mountSlideshow(root, album, options.validatePhoto);

  return {
    setDesign,
    dispose() {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      if (photoFullscreen) void setPhotoFullscreen(false);
      stopSlides();
      pause();
      clearAudio();
      if (session) {
        session.metadata = null;
        for (const action of Object.keys(handlers)) {
          try { session.setActionHandler(action, null); } catch { /* 미지원 동작 */ }
        }
      }
      root.replaceChildren();
    },
  };
}
