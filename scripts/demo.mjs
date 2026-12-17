import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import worker from '../worker/index.js';
import { getDemoState } from '../worker/demo-store.js';

const root = process.cwd();
const dist = path.join(root, 'dist');
const output = path.join(root, '.demo', 'telegram');
const env = { DEMO_MODE: 'true', PAYMENT_PROVIDER: 'cheki', CHEKI_API_URL: 'http://127.0.0.1:3000' };
await mkdir(output, { recursive: true });

const build = spawnSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], {
  cwd: root,
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status || 1);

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
    'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  });
  if (req.method === 'HEAD') res.end();
  else res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:8787');
    if (url.pathname.startsWith('/api/')) await apiRequest(req, res, url);
    else if (['GET', 'HEAD'].includes(req.method)) await staticRequest(req, res, url);
    else res.writeHead(405).end('Method not allowed');
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Local demo error');
  }
});

let lastEvent = 0;
let saving = false;

function plainText(message) {
  return message.replace(/<[^>]*>/g, '')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"');
}

async function saveTelegramEvents() {
  if (saving) return;
  saving = true;
  try {
    const events = getDemoState().events.filter((event) => event.id > lastEvent);
    for (const event of events) {
      await writeFile(path.join(output, `${event.id}-${event.orderId}.txt`), plainText(event.message));
      for (const file of event.files) {
        const name = file.name.replace(/[\\/:*?"<>|]/g, '-');
        await writeFile(path.join(output, `${event.id}-${name}`), Buffer.from(file.data, 'base64'));
      }
      lastEvent = Math.max(lastEvent, event.id);
      console.log(`Telegram demo: order ${event.orderId} saved to .demo/telegram/`);
    }
  } finally {
    saving = false;
  }
}

const interval = setInterval(saveTelegramEvents, 500);
server.listen(8787, '127.0.0.1', () => {
  console.log('\nPrint-order demo ready at http://localhost:8787');
  console.log('Telegram messages and attachments: .demo/telegram/');
  console.log('Press Ctrl+C to stop. Orders are forgotten on restart.\n');
});

function stop() {
  clearInterval(interval);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
