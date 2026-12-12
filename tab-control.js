// Duplicate-tab coordination is optional and never blocks the album viewer.
export function coordinateAlbumTabs(albumId) {
  if (!/^[A-Za-z0-9_-]{1,160}$/.test(albumId) || !('BroadcastChannel' in window)) return;
  try {
    const channel = new BroadcastChannel('nfc-album-viewer-v1:' + location.pathname.replace(/(?:index\.html)?$/, '') + ':' + albumId);
    const id = crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
    const started = Date.now();
    let probing = true;
    let probeTimer;
    let retryA;
    let retryB;
    let fallbackTimer;
    let closed = false;

    const cleanup = () => {
      if (closed) return;
      closed = true;
      probing = false;
      clearTimeout(probeTimer);
      clearTimeout(retryA);
      clearTimeout(retryB);
      clearTimeout(fallbackTimer);
      try { channel.close(); } catch { /* ignore */ }
    };

    const pauseOwnAudio = () => {
      document.querySelectorAll('audio').forEach(el => {
        try { el.pause(); } catch { /* ignore */ }
      });
    };

    channel.onmessage = ({ data }) => {
      if (closed || !data || data.id === id) return;
      if (data.type === 'probe') {
        channel.postMessage({ type: 'ack', id, started, target: data.id });
        return;
      }
      if (data.type === 'supersede' && data.target === id) {
        pauseOwnAudio();
        cleanup();
        window.close();
        return;
      }
      if (probing && data.type === 'ack' && data.target === id &&
        (data.started < started || (data.started === started && data.id < id))) {
        probing = false;
        clearTimeout(probeTimer);
        clearTimeout(retryA);
        clearTimeout(retryB);
        const existingId = data.id;
        window.close();
        fallbackTimer = setTimeout(() => {
          if (!window.closed && !closed) {
            try { channel.postMessage({ type: 'supersede', id, target: existingId }); } catch { /* ignore */ }
          }
        }, 250);
      }
    };

    const sendProbe = () => {
      if (probing && !closed) {
        try { channel.postMessage({ type: 'probe', id }); } catch { /* ignore */ }
      }
    };
    sendProbe();
    retryA = setTimeout(sendProbe, 350);
    retryB = setTimeout(sendProbe, 900);
    probeTimer = setTimeout(() => { probing = false; }, 1800);

    window.addEventListener('pagehide', cleanup, { once: true });
    window.addEventListener('pageshow', event => {
      if (event.persisted) coordinateAlbumTabs(albumId);
    }, { once: true });
  } catch {
    // The viewer continues independently if tab coordination is unavailable.
  }
}
