import './build.mjs';
import { createServer } from 'node:http';
import { createReadStream, existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { Readable } from 'node:stream';
import { api } from '../server/api.mjs';
import { initial } from '../server/model.mjs';

const file = process.env.PROGRESS_DATA || '.progress-local.json';
const port = Number(process.env.PORT || 8888);
const origin = 'http://127.0.0.1:' + port;
const handle = api((write, operate) => {
  const state = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : initial();
  const result = operate(state);
  if (write) {
    writeFileSync(file + '.tmp', JSON.stringify(state), { mode: 0o600 });
    renameSync(file + '.tmp', file);
  }
  return result;
}, { secure: false });
const types = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    if (url.pathname === '/api') {
      const body = req.method === 'POST' ? { body: Readable.toWeb(req), duplex: 'half' } : {};
      const result = await handle(new Request(url, { method: req.method, headers: req.headers, ...body }));
      res.writeHead(result.status, Object.fromEntries(result.headers));
      return res.end(await result.text());
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    const target = 'dist' + path;
    if (!/^\/[a-z-]+\.(html|js|css)$/.test(path) || !existsSync(target)) return res.writeHead(404).end();
    res.setHeader('Content-Type', types[path.split('.').at(-1)]);
    createReadStream(target).pipe(res);
  } catch {
    res.writeHead(500).end();
  }
});
server.listen(port, '127.0.0.1', () => console.log('Progress running at http://127.0.0.1:' + server.address().port));


