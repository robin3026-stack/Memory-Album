import { deployment } from './deployment.js';
import { productionMusic } from './music-catalog.js';

// OAuth 토큰, 클라이언트 시크릿, GitHub 토큰은 정적 파일에 넣지 않는다.
export const config = {
  mode: 'local',
  clientId: '',
  browserKey: '',
  operatorFingerprint: '',
  ...deployment,
};

export const isLocalPreview = config.mode === 'local' && (['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)
  || /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(location.hostname));

// 배포할 수 있는 음원만 등록한다. 앨범은 파일 주소 대신 이 목록의 ID를 저장한다.
const sampleMusic = [
  { id: 'sample', title: '리빙랩 테마 · 샘플', path: './assets/sample.wav' },
  { id: 'evening', title: '저녁의 선율 · 샘플', path: './assets/evening.wav' },
];

export const music = productionMusic.length ? productionMusic : sampleMusic;
