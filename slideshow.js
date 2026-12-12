const from = properties => [properties, { opacity: 1, transform: 'none', filter: 'none' }];
const transitions = {
  crossfade: from({ opacity: 0 }),
  'soft-fade': from({ opacity: 0, filter: 'blur(5px)' }),
  'slide-left': from({ opacity: .2, transform: 'translateX(16%)' }),
  'slide-right': from({ opacity: .2, transform: 'translateX(-16%)' }),
  'slide-up': from({ opacity: .2, transform: 'translateY(16%)' }),
  'slide-down': from({ opacity: .2, transform: 'translateY(-16%)' }),
  'zoom-in': from({ opacity: 0, transform: 'scale(.94)' }),
  'zoom-out': from({ opacity: 0, transform: 'scale(1.07)' }),
  kenburns: from({ opacity: .12, transform: 'translate(-2%, 1%) scale(1.07)' }),
  layers: from({ opacity: .1, transform: 'perspective(900px) translate3d(5%, 2%, -115px) rotateY(-9deg) rotateX(4deg)' }),
};
const available = Object.keys(transitions);

export function mountSlideshow(root, album, validatePhoto) {
  const frame = root.querySelector('.frame');
  const photoLayers = [...frame.querySelectorAll('.photo-layer')];
  const placeholder = frame.querySelector('.placeholder');
  const [previous, next, slideshow] = root.querySelectorAll('.photo-controls button');
  const indicator = root.querySelector('.photo-count');
  const status = root.querySelector('.photo-status');
  const count = album.photos.length;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let active, animation, pending, timer, lastEffect;
  let displayed, permissionCheck, preloadState;
  let requested = 0, sliding = true, initialPending = count > 0;

  function abortPreload() {
    preloadState?.controller.abort();
    preloadState = undefined;
  }

  function preloadAhead(currentIndex) {
    abortPreload();
    if (count < 2 || document.hidden) return;
    const targets = [...new Set([1, 2].map(offset => (currentIndex + offset) % count))]
      .filter(index => index !== currentIndex);
    if (!targets.length) return;
    const controller = new AbortController();
    const state = { controller, currentTarget: null, promise: null };
    preloadState = state;
    void (async () => {
      for (const index of targets) {
        if (controller.signal.aborted || document.hidden || preloadState !== state) return;
        const item = album.photos[index];
        if (!item) continue;
        state.currentTarget = index;
        try {
          if (item.load) {
            const task = item.load(controller.signal);
            state.promise = task;
            await task;
          } else if (item.src) {
            const img = new Image();
            img.src = item.src;
            state.promise = img.decode().catch(() => {});
            await state.promise;
          }
        } catch {
          // 백그라운드 프리로드 실패는 현재 감상 화면에 오류를 띄우지 않는다.
        } finally {
          if (state.currentTarget === index) {
            state.currentTarget = null;
            state.promise = null;
          }
        }
      }
      if (preloadState === state) preloadState = undefined;
    })();
  }

  function resetLayer(layer) {
    if (!layer) return;
    layer.hidden = true;
    layer.classList.remove('arriving');
    layer.querySelector('img').removeAttribute('src');
    layer.style.removeProperty('--photo');
    if (layer.objectUrl) URL.revokeObjectURL(layer.objectUrl);
    layer.objectUrl = undefined;
  }

  function settle() {
    animation?.cancel();
    animation = undefined;
    active?.classList.remove('arriving');
    for (const layer of photoLayers) if (layer !== active) resetLayer(layer);
    frame.removeAttribute('data-transitioning');
  }

  function schedule() {
    clearTimeout(timer);
    if (sliding && !pending && !animation && count > 1 && !document.hidden) {
      timer = setTimeout(() => void show(requested + 1), album.interval * 1000);
    }
  }

  function updateControls() {
    slideshow.setAttribute('aria-pressed', String(!sliding));
    slideshow.setAttribute('aria-label', sliding ? '슬라이드 일시정지' : '슬라이드 시작');
    slideshow.querySelector('.control-text').textContent = sliding ? '자동 전환' : '일시정지됨';
  }

  function reveal(layer) {
    const hadPhoto = Boolean(active);
    active?.setAttribute('aria-hidden', 'true');
    active = layer;
    layer.removeAttribute('aria-hidden');
    frame.removeAttribute('data-loading');
    initialPending = false;
    placeholder.hidden = true;
    layer.hidden = false;
    layer.classList.add('arriving');
    if (reducedMotion.matches || album.effect === 'none' || typeof layer.animate !== 'function') {
      frame.dataset.effect = 'none';
      settle();
      return;
    }
    if (!hadPhoto) {
      frame.dataset.effect = 'soft-fade';
      frame.dataset.transitioning = '';
      const running = layer.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 320, easing: 'ease-out',
      });
      animation = running;
      void running.finished.then(() => {
        if (animation === running) {
          settle();
          schedule();
        }
      }).catch(() => {});
      return;
    }
    const choices = album.effect === 'random' ? available.filter(effect => effect !== lastEffect) : [album.effect];
    const effect = choices[Math.floor(Math.random() * choices.length)];
    lastEffect = effect;
    frame.dataset.effect = effect;
    frame.dataset.transitioning = '';
    const running = layer.animate(transitions[effect], {
      duration: album.transitionMs, easing: 'cubic-bezier(.22,.65,.28,1)',
    });
    animation = running;
    void running.finished.then(() => {
      if (animation === running) {
        settle();
        schedule();
      }
    }).catch(() => {});
  }

  async function show(index) {
    if (document.hidden) return;
    clearTimeout(timer);
    pending?.abort();
    settle();
    requested = (index + count) % count;
    const item = album.photos[requested];
    const layer = photoLayers.find(candidate => candidate !== active);
    const picture = layer.querySelector('img');
    const reusedPreload = preloadState?.currentTarget === requested && item.load ? preloadState.promise : null;
    if (!reusedPreload) abortPreload();
    const controller = new AbortController();
    pending = controller;
    let deadline;
    if (!active && initialPending) {
      placeholder.hidden = true;
      frame.dataset.loading = 'true';
    }
    status.hidden = true;
    try {
      const load = async () => {
        const blob = item.load ? await (reusedPreload ?? item.load(controller.signal)) : null;
        if (controller.signal.aborted) return;
        if (blob) layer.objectUrl = URL.createObjectURL(blob);
        picture.src = layer.objectUrl ?? item.src;
        picture.alt = `행사 사진 ${requested + 1}`;
        await picture.decode();
      };
      const timeout = new Promise((_, reject) => {
        deadline = setTimeout(() => reject(new Error('사진 읽기 시간 초과')), 12000);
      });
      await Promise.race([load(), timeout]);
      if (pending !== controller) return;
      layer.style.setProperty('--photo', `url("${picture.src}")`);
      reveal(layer);
      displayed = item;
      indicator.textContent = `${requested + 1} / ${count}`;
      preloadAhead(requested);
    } catch {
      if (pending !== controller) return;
      controller.abort();
      resetLayer(layer);
      frame.removeAttribute('data-loading');
      initialPending = false;
      if (active) {
        status.textContent = '다음 사진을 불러올 수 없습니다.';
        status.hidden = false;
      } else {
        placeholder.textContent = '사진을 불러올 수 없습니다.';
        placeholder.hidden = false;
      }
    } finally {
      clearTimeout(deadline);
      if (pending === controller) {
        pending = undefined;
        schedule();
      }
    }
  }

  previous.disabled = next.disabled = count < 2;
  slideshow.hidden = count < 2;
  indicator.textContent = count ? `1 / ${count}` : '사진 없음';
  previous.onclick = () => void show(requested - 1);
  next.onclick = () => void show(requested + 1);
  slideshow.onclick = () => { sliding = !sliding; updateControls(); schedule(); };
  async function checkVisiblePhoto() {
    if (!validatePhoto || !displayed || document.hidden || permissionCheck) return;
    const photo = displayed;
    const controller = new AbortController();
    permissionCheck = controller;
    try {
      await validatePhoto(photo, controller.signal);
    } catch (error) {
      if (displayed === photo && !controller.signal.aborted && [403, 404, 410].includes(error.status)) {
        resetLayer(active);
        active = displayed = undefined;
        placeholder.textContent = '사진이 더 이상 공개되지 않습니다.';
        placeholder.hidden = false;
      }
    } finally {
      if (permissionCheck === controller) permissionCheck = undefined;
    }
  }
  function visibilityChanged() {
    if (document.hidden) {
      clearTimeout(timer);
      pending?.abort();
      pending = undefined;
      abortPreload();
      permissionCheck?.abort();
      permissionCheck = undefined;
      settle();
    } else {
      if (!active && count) void show(requested);
      else {
        void checkVisiblePhoto();
        preloadAhead(requested);
      }
      schedule();
    }
  }
  const permissionTimer = validatePhoto ? setInterval(checkVisiblePhoto, 60_000) : undefined;
  document.addEventListener('visibilitychange', visibilityChanged);
  updateControls();
  if (count) void show(0);

  return () => {
    clearTimeout(timer);
    clearInterval(permissionTimer);
    permissionCheck?.abort();
    document.removeEventListener('visibilitychange', visibilityChanged);
    pending?.abort();
    pending = undefined;
    abortPreload();
    frame.removeAttribute('data-loading');
    settle();
    resetLayer(active);
  };
}
