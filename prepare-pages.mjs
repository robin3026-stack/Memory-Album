import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { productionMusic } from './music-catalog.js';

const directory = new URL('./_site/', import.meta.url);
const files = ['.nojekyll', 'index.html', 'admin.html', 'privacy.html', 'terms.html', 'style.css', 'player.css', 'admin.js', 'viewer.js',
  'album.js', 'audio-cache.js', 'config.js', 'drafts.js', 'drive.js', 'local.js', 'music-catalog.js', 'player.js', 'playlist.js', 'r2.js', 'slideshow.js', 'photo-cache.js', 'tab-control.js',
  'assets/livinglab-twilight.png'];
const deployMode = process.env.MEMORY_ALBUM_MODE?.trim() || 'drive';
const clientId = process.env.MEMORY_ALBUM_OAUTH_CLIENT_ID?.trim() ?? '';
const browserKey = process.env.MEMORY_ALBUM_BROWSER_KEY?.trim() ?? '';
const operatorFingerprint = process.env.MEMORY_ALBUM_OPERATOR_SHA256?.trim() ?? '';
if (deployMode === 'drive') {
  if (Boolean(clientId) !== Boolean(browserKey)) throw new Error('Set both Google browser settings before deployment.');
  if (clientId && !/^[a-f\d]{64}$/.test(operatorFingerprint)) throw new Error('Set the operator fingerprint before connecting Drive.');
}

await mkdir(new URL('assets/', directory), { recursive: true });
const ids = new Set();
for (const track of productionMusic) {
  if (!/^[\w-]+$/.test(track.id) || ids.has(track.id) || !track.title?.trim() ||
    !/^\.\/assets\/[\p{L}\p{N}_ .()-]+\.(mp3|m4a|wav)$/iu.test(track.path)) {
    throw new Error('Invalid entry in the public music catalog.');
  }
  ids.add(track.id);
  files.push(track.path.slice(2));
}
await Promise.all(files.map(file => copyFile(new URL(encodeURI(file), import.meta.url), new URL(encodeURI(file), directory))));
await writeFile(new URL('deployment.js', directory),
  `export const deployment = ${JSON.stringify({ mode: deployMode, clientId, browserKey, operatorFingerprint })};\n`);
