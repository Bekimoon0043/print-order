import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index.js';
import { updateOrder, createSignedDownload } from '../worker/storage.js';

const fs = process.getBuiltinModule('node:fs/promises');
const path = process.getBuiltinModule('node:path');
const bytes = new TextEncoder().encode('DWG-FILE-STORAGE-TEST');
let directory;
let env;

async function call(pathname, options = {}) {
  const response = await worker.fetch(new Request(`http://local${pathname}`, options), env);
  const data = await response.json();
  return { response, data };
}

beforeEach(() => {
  directory = path.join(process.cwd(), '.test-data', `storage-${Date.now()}-${Math.random().toString(16).slice(2)}`);
  env = {
    DEMO_MODE: 'false',
    STORAGE_MODE: 'filesystem',
    FILE_STORAGE_DIR: directory,
    PAYMENT_PROVIDER: 'mock',
    PUBLIC_URL: 'http://local',
    TELEGRAM_BOT_TOKEN: 'test-token',
    TELEGRAM_CHAT_ID: '123',
  };
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: true, result: {} }), { status: 200 })));
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await fs.rm(directory, { recursive: true, force: true });
});

describe('persistent file storage', () => {
  it('stores orders and files, serves authorized downloads, and cleans up expired data', async () => {
    const input = {
      files: [{ id: 'cad', name: 'plan.dwg', size: bytes.length, type: 'application/acad', pages: 2, copies: 1, paperId: 'a1-plot', colorMode: 'bw', duplex: false, extras: [] }],
      customer: { name: 'File Storage', phone: '+251911111111', email: '' },
      deliveryId: 'pickup', address: '', notes: '',
    };
    const created = await call('/api/orders', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
    });
    expect(created.response.status).toBe(201);
    const upload = created.data.uploads[0];
    expect(upload.url).toMatch(/^\/api\/storage\/upload\//);
    const uploaded = await call(upload.url, { method: 'PUT', headers: upload.headers, body: bytes });
    expect(uploaded.response.status).toBe(200);

    await call(`/api/orders/${created.data.order.id}/ready`, { method: 'POST' });
    const paid = await call('/api/payments/mock/complete', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ orderId: created.data.order.id }),
    });
    expect(paid.data.status).toBe('notified');

    const stored = JSON.parse(await fs.readFile(path.join(directory, 'orders.json'), 'utf8'));
    const order = stored.orders[created.data.order.id];
    expect(order.payment_ref).toBe(`mock_${created.data.order.id}`);
    expect(order.files[0].name).toBe('plan.dwg');

    const downloadUrl = new URL(await createSignedDownload(env, order.files[0].storagePath));
    const download = await worker.fetch(new Request(downloadUrl, { method: 'GET' }), env);
    expect(download.status).toBe(200);
    expect(new TextDecoder().decode(await download.arrayBuffer())).toBe(new TextDecoder().decode(bytes));

    const rejected = await worker.fetch(new Request(`${downloadUrl.origin}${downloadUrl.pathname}?token=invalid`), env);
    expect(rejected.status).toBe(403);

    await updateOrder(env, order.id, { expires_at: new Date(Date.now() - 1000).toISOString() });
    let scheduledWork;
    await worker.scheduled({}, env, { waitUntil(promise) { scheduledWork = promise; } });
    await scheduledWork;
    const afterCleanup = JSON.parse(await fs.readFile(path.join(directory, 'orders.json'), 'utf8'));
    expect(afterCleanup.orders[order.id].status).toBe('completed');
    await expect(fs.access(path.join(directory, 'files', order.files[0].storagePath))).rejects.toThrow();
  });
});
