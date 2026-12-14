// 파일 미리보기 전용. Google Drive 중계나 게시 기능을 제공하지 않는다.
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';

const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4' };
const port = Number(process.argv[2] ?? 8765);
createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!/^(?:[\w-]+\.(html|js|css)|assets\/[\p{L}\p{N}_ .()-]+\.(jpg|png|webp|wav|mp3|m4a))$/iu.test(name)) {
      return response.writeHead(404).end();
    }
    if (!['GET', 'HEAD'].includes(request.method)) return response.writeHead(405).end();
    const file = new URL(encodeURI(name), import.meta.url);
    const { size } = await stat(file);
    const headers = { 'Content-Type': types[name.split('.').at(-1).toLowerCase()], 'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes' };
    let start = 0, end = size - 1;
    if (request.headers.range) {
      const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range);
      if (!range || (!range[1] && !range[2])) return response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
      if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
      if (start > end) return response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
    }
    headers['Content-Length'] = end - start + 1;
    response.writeHead(request.headers.range ? 206 : 200, headers);
    if (request.method === 'HEAD') return response.end();
    const stream = createReadStream(file, { start, end });
    response.once('close', () => stream.destroy());
    stream.on('error', () => response.destroy());
    stream.pipe(response);
  } catch (error) { response.writeHead(error.code === 'ENOENT' ? 404 : 500).end(); }
}).listen(port, '127.0.0.1', () => console.log(`Local http://127.0.0.1:${port}/`));
