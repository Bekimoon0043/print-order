import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker/index.js';

const root = process.cwd();
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT || 8787);
const env = {
  ...process.env,
  PAYMENT_PROVIDER: process.env.PAYMENT_PROVIDER || 'cheki',
  DEMO_MODE: process.env.DEMO_MODE || 'false',
  STORAGE_MODE: process.env.STORAGE_MODE || 'filesystem',
  FILE_STORAGE_DIR: process.env.FILE_STORAGE_DIR || (process.env.RENDER ? '/var/data/print-order' : path.join(root, '.data')),
};

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

async function apiRequest(req, res, url) {
  const chunks = [];
  if (!['GET', 'HEAD'].includes(req.method)) {
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 50 * 1024 * 1024) {
        res.writeHead(413, { 'content-type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Request body is too large' }));
        return;
      }
      chunks.push(chunk);
    }
  }
  const request = new Request(url, {
    method: req.method,
    headers: req.headers,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  if (req.method === 'HEAD') res.end();
  else res.end(Buffer.from(await response.arrayBuffer()));
}

async function staticRequest(req, res, url) {
  const pathname = decodeURIComponent(url.pathname);
  const relative = pathname.replace(/^\/+/, '') || 'index.html';
  let filePath = path.resolve(dist, relative);
  if (!filePath.startsWith(`${path.resolve(dist)}${path.sep}`) && filePath !== path.resolve(dist, 'index.html')) {
    res.writeHead(403).end('Forbidden');
    return;
  }
  let body;
  try {
    body = await readFile(filePath);
  } catch {
    filePath = path.join(dist, 'index.html');
    body = await readFile(filePath);
  }
  res.writeHead(200, {
    'content-type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
    'cache-control': filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; connect-src 'self' https://*.supabase.co; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    const forwardedProtocol = String(req.headers['x-forwarded-proto'] || '').split(',')[0];
    const protocol = forwardedProtocol || 'http';
    const host = req.headers.host || `127.0.0.1:${port}`;
    const origin = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || `${protocol}://${host}`;
    const url = new URL(req.url, origin);
    if (url.pathname.startsWith('/api/')) await apiRequest(req, res, url);
    else if (['GET', 'HEAD'].includes(req.method)) await staticRequest(req, res, url);
    else res.writeHead(405).end('Method not allowed');
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Application error');
  }
});

async function runCleanup() {
  let scheduledWork;
  await worker.scheduled({}, env, { waitUntil(promise) { scheduledWork = promise; } });
  await scheduledWork?.catch((error) => console.error('Scheduled cleanup failed', error));
}

server.listen(port, '0.0.0.0', () => {
  console.log(`Print-order server listening on port ${port}`);
  runCleanup();
});

const cleanupInterval = setInterval(runCleanup, 10 * 60 * 1000);

function stop() {
  clearInterval(cleanupInterval);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
