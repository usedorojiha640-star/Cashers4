import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { api } from './server/api.mjs';

const root = fileURLToPath(new URL('./src/', import.meta.url));
const dataDirectory = new URL('./.local/', import.meta.url);
await mkdir(dataDirectory, { recursive: true });
const database = new DatabaseSync(fileURLToPath(new URL('cashers.sqlite', dataDirectory)));
database.exec(await readFile(new URL('./schema.sql', import.meta.url), 'utf8'));

const DB = {
  prepare(statement) {
    const query = database.prepare(statement);
    return {
      bind(...values) {
        return {
          all: () => ({ results: query.all(...values) }),
          first: () => query.get(...values),
          run: () => ({ meta: query.run(...values) }),
        };
      },
    };
  },
};
const ADMIN_KEY = process.env.CASHERS_DEV_KEY || randomBytes(18).toString('hex');
const port = Number(process.env.CASHERS_PORT || 5173);
const origin = 'http://127.0.0.1:' + port;
const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png',
};

async function handle(request, response) {
  const url = new URL(request.url, origin);
  if (url.pathname.startsWith('/api/')) {
    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const result = await api(new Request(url, {
      method: request.method,
      headers: request.headers,
      ...(hasBody ? { body: Readable.toWeb(request), duplex: 'half' } : {}),
    }), { DB, ADMIN_KEY });
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(await result.text());
    return;
  }

  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405).end();
    return;
  }
  const requestedPath = url.pathname === '/' ? '/index.html' : url.pathname;
  const file = path.resolve(root, '.' + decodeURIComponent(requestedPath));
  const relative = path.relative(root, file);
  const type = mime[path.extname(file)];
  if (relative.startsWith('..') || path.isAbsolute(relative) || !type) {
    response.writeHead(404).end();
    return;
  }
  const body = await readFile(file);
  response.writeHead(200, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(request.method === 'HEAD' ? undefined : body);
}

http.createServer((request, response) => {
  handle(request, response).catch(() => {
    if (!response.headersSent) response.writeHead(404);
    response.end();
  });
}).listen(port, '127.0.0.1', () => {
  console.log('Сайт CASHERS Atlas: ' + origin);
  console.log('Кабинет оператора: ' + origin + '/operator.html');
  console.log('Ключ локального оператора: ' + ADMIN_KEY);
});
