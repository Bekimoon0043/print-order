import { afterEach, describe, expect, it } from 'vitest';
import worker from '../worker/index.js';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import payments from '../config/payments.json';

const fs = process.getBuiltinModule('node:fs/promises');
const directory = `.test-data/admin-${process.pid}`;
const env = {
  ADMIN_PASSWORD: 'test-password',
  ADMIN_SECRET: 'test-session-secret',
  CONFIG_FROM_DB: 'false',
  STORAGE_MODE: 'filesystem',
  FILE_STORAGE_DIR: directory,
};

async function call(path, { cookie, ...options } = {}) {
  return worker.fetch(new Request(`http://local${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...options.headers },
  }), env);
}

afterEach(async () => {
  await fs.rm(directory, { recursive: true, force: true });
});

describe('admin API', () => {
  it('requires authentication, creates a secure session, and validates changes', async () => {
    expect((await call('/api/admin/session')).status).toBe(401);
    expect((await call('/api/admin/config')).status).toBe(401);

    const wrong = await call('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: 'incorrect' }) });
    expect(wrong.status).toBe(401);

    const login = await call('/api/admin/login', { method: 'POST', body: JSON.stringify({ password: 'test-password' }) });
    expect(login.status).toBe(200);
    const setCookie = login.headers.get('set-cookie');
    expect(setCookie).toMatch(/HttpOnly; Secure; SameSite=Strict/);
    const cookie = setCookie.split(';')[0];

    const session = await call('/api/admin/session', { cookie });
    expect(session.status).toBe(200);

    const configResponse = await call('/api/admin/config', { cookie });
    const config = await configResponse.json();
    expect(config.shop.pickupAddress.en).toBe('BEKOJI');
    expect(config.payments.cbe.receiverName).toBe('Abreham Amara Terefe');
    expect(config.payments.telebirr.receiverName).toBe('Abreham');

    const invalid = await call('/api/admin/config', {
      method: 'PUT', cookie, body: JSON.stringify({ shop: { ...shop, name: '' }, pricing, payments }),
    });
    expect(invalid.status).toBe(400);

    const orders = await call('/api/admin/orders', { cookie });
    expect(orders.status).toBe(200);
    expect(await orders.json()).toEqual([]);

    const logout = await call('/api/admin/logout', { method: 'POST', cookie });
    expect(logout.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });
});
