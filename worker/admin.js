import { getConfig, saveConfig } from './config.js';
import * as db from './storage.js';

const attempts = new Map();
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
});
const unauthorized = (message = 'Sign in required') => json({ error: message }, 401);

function secret(env) {
  return env.ADMIN_SECRET || env.ADMIN_PASSWORD || '';
}

function sameText(left, right) {
  const a = new TextEncoder().encode(String(left));
  const b = new TextEncoder().encode(String(right));
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= a[index] ^ b[index];
  return difference === 0;
}

async function sign(value, env) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value)));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function createSession(env) {
  const value = `${Date.now() + 8 * 3600000}.${crypto.randomUUID()}`;
  return `${value}.${await sign(value, env)}`;
}

async function authenticated(request, env) {
  if (!secret(env)) return false;
  const token = request.headers.get('cookie')?.match(/(?:^|;\s*)print_admin=([^;]+)/)?.[1];
  if (!token) return false;
  const [expires, nonce, signature] = token.split('.');
  if (!expires || !nonce || !signature || Number(expires) <= Date.now()) return false;
  return sameText(signature, await sign(`${expires}.${nonce}`, env));
}

function requireConfiguration(env) {
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 8) {
    throw Object.assign(new Error('Set ADMIN_PASSWORD to at least 8 characters before using the admin area.'), { status: 503 });
  }
}

function checkAttempts(request) {
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
  const current = attempts.get(ip) || { count: 0, reset: Date.now() + 900000 };
  if (current.reset <= Date.now()) {
    current.count = 0;
    current.reset = Date.now() + 900000;
  }
  attempts.set(ip, current);
  return current.count < 10;
}

export async function handleAdminRequest(request, env, url) {
  const path = url.pathname;
  if (!path.startsWith('/api/admin/')) return null;

  if (path === '/api/admin/login' && request.method === 'POST') {
    requireConfiguration(env);
    if (!checkAttempts(request)) return json({ error: 'Too many sign-in attempts. Try again in 15 minutes.' }, 429);
    const { password } = await request.json();
    if (!sameText(password, env.ADMIN_PASSWORD)) return unauthorized('Incorrect password');
    const token = await createSession(env);
    return json({ ok: true }, 200, {
      'set-cookie': `print_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`,
    });
  }
  if (path === '/api/admin/logout' && request.method === 'POST') {
    return json({ ok: true }, 200, { 'set-cookie': 'print_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0' });
  }
  if (!await authenticated(request, env)) return unauthorized();

  if (path === '/api/admin/session' && request.method === 'GET') return json({ authenticated: true });
  if (path === '/api/admin/config' && request.method === 'GET') return json(await getConfig(env));
  if (path === '/api/admin/config' && request.method === 'PUT') return json(await saveConfig(env, await request.json()));
  if (path === '/api/admin/orders' && request.method === 'GET') {
    const orders = await db.listOrders(env, 'order=created_at.desc&limit=100');
    return json(orders);
  }

  const filesMatch = path.match(/^\/api\/admin\/orders\/([0-9a-f-]+)\/files$/i);
  if (filesMatch && request.method === 'GET') {
    const order = await db.getOrder(env, filesMatch[1]);
    if (!order) return json({ error: 'Order not found' }, 404);
    const files = [];
    for (const file of order.files) {
      files.push({
        id: file.id,
        name: file.name,
        size: file.size,
        url: file.storagePath ? await db.createSignedDownload(env, file.storagePath) : null,
      });
    }
    return json(files);
  }
  return json({ error: 'Not found' }, 404);
}
