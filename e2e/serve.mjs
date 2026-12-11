import { Buffer } from 'node:buffer';
import { readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';

import worker from '../worker/index.mjs';

const [dir, port] = process.argv.slice(2);
if (!dir || !port) {
  console.error('usage: node e2e/serve.mjs <folder> <port>');
  process.exit(1);
}
const root = resolve(dir);
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
};

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function fileFor(pathname) {
  const file = join(root, normalize(decodeURIComponent(pathname)), pathname.endsWith('/') ? 'index.html' : '');
  return file.startsWith(root) && isFile(file) ? file : null;
}

const fileResponse = (file) => new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' } });

// As on Cloudflare: a file is served as it is, and `/` and every other path go to the site's Worker. The Worker gets no
// database settings, so it sends the plain app page (worker/index.test.mjs covers page heads).
const env = {
  ASSETS: {
    fetch: async (request) => {
      const file = fileFor(new URL(request.url).pathname);
      return file ? fileResponse(file) : new Response('Not found', { status: 404 });
    },
  },
};

createServer(async (req, res) => {
  let response;
  try {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    const file = url.pathname === '/' ? null : fileFor(url.pathname);
    response = file ? fileResponse(file) : await worker.fetch(new Request(url, { method: req.method }), env);
  } catch {
    res.writeHead(400).end('bad request path');
    return;
  }
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(Number(port), '127.0.0.1', () => console.log(`Serving ${root} on http://127.0.0.1:${port}`));
