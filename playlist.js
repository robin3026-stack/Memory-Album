// JINAN1의 미재생 곡 풀과 재생 이력을 단일 오디오의 선택 상태에 적용한다.
export function playlistOrder(length, initialMode) {
  const indexes = Array.from({ length }, (_, index) => index);
  let mode = initialMode;
  let current = mode === 'shuffle' && length > 1 ? Math.floor(Math.random() * length) : 0;
  let remaining = new Set(indexes.filter(index => index !== current));
  let history = [current];

  return {
    get mode() { return mode; },
    get current() { return current; },
    toggle() {
      mode = mode === 'shuffle' ? 'sequential' : 'shuffle';
    },
    select(index) {
      if (!Number.isInteger(index) || index < 0 || index >= length || current === index) return current;
      current = index;
      remaining.delete(index);
      history.push(index);
      if (history.length > 2 * length) history.shift();
      return current;
    },
    next(automatic = false) {
      if (!length || (automatic && length === 1)) return null;
      if (mode === 'sequential') {
        if (automatic && current === length - 1) return null;
        return this.select((current + 1) % length);
      }
      if (!remaining.size) remaining = new Set(indexes);
      const choices = [...remaining].filter(index => index !== current);
      return choices.length ? this.select(choices[Math.floor(Math.random() * choices.length)]) : null;
    },
    previous() {
      if (length < 2) return null;
      if (mode === 'sequential') return this.select((current - 1 + length) % length);
      if (history.length < 2) return null;
      history.pop();
      current = history.at(-1);
      remaining.delete(current);
      return current;
    },
  };
}
