// Serves one app's test build on this machine, with the same fallback to
// index.html as Cloudflare Pages (public/_redirects).
//
//   node e2e/serve.mjs patient

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { host, ports } from './env.ts';

const app = process.argv[2];
if (!Object.hasOwn(ports, app)) throw new Error(`Unknown app '${app}' (expected one of: ${Object.keys(ports).join(', ')})`);

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '.build', app);
if (!existsSync(path.join(dir, 'index.html'))) throw new Error(`No test build of ${app}. Run: npm run test:e2e:build`);

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', `http://${host}`);
  const file = path.join(dir, path.normalize(decodeURIComponent(pathname)));
  const found = file.startsWith(dir + path.sep) && existsSync(file) && statSync(file).isFile();
  const serve = found ? file : path.join(dir, 'index.html');
  res.writeHead(200, { 'content-type': types[path.extname(serve)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(serve).pipe(res);
}).listen(ports[app], host, () => console.log(`${app}: http://${host}:${ports[app]}`));
