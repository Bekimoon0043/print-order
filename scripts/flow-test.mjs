import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { getDemoState } from '../worker/demo-store.js';

const env = { DEMO_MODE: 'true', PAYMENT_PROVIDER: 'mock' };
const origin = 'http://localhost:8787';

async function call(path, options = {}) {
  const response = await worker.fetch(new Request(`${origin}${path}`, options), env);
  const data = await response.json();
  return { response, data };
}

const fileBytes = new TextEncoder().encode('%PDF-1.4\nDemo print file\n%%EOF');
const orderInput = {
  files: [{
    id: 'file-one',
    name: 'drawing.pdf',
    size: fileBytes.length,
    type: 'application/pdf',
    pages: 2,
    copies: 1,
    paperId: 'a4-plain',
    colorMode: 'bw',
    duplex: false,
    extras: [],
  }],
  customer: { name: 'Test Customer', phone: '+251911234567', email: '' },
  deliveryId: 'pickup',
  address: '',
  notes: 'End-to-end test',
};

const created = await call('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(orderInput),
});
assert.equal(created.response.status, 201, JSON.stringify(created.data));
assert.equal(created.data.order.total, 50);
const orderId = created.data.order.id;

const upload = created.data.uploads[0];
const uploaded = await call(upload.url, { method: 'PUT', headers: upload.headers, body: fileBytes });
assert.equal(uploaded.response.status, 200, JSON.stringify(uploaded.data));

const ready = await call(`/api/orders/${orderId}/ready`, { method: 'POST' });
assert.equal(ready.response.status, 200, JSON.stringify(ready.data));
assert.ok(ready.data.payUrl.includes('/mock-pay?order='));

const paid = await call('/api/payments/mock/complete', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ orderId }),
});
assert.equal(paid.response.status, 200, JSON.stringify(paid.data));
assert.equal(paid.data.status, 'notified');
assert.equal(paid.data.notificationStatus, 'sent');

const repeated = await call('/api/payments/mock/complete', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ orderId }),
});
assert.equal(repeated.response.status, 200);
assert.equal(getDemoState().events.length, 1, 'A repeated payment must not duplicate the Telegram order');

const events = getDemoState().events;
assert.equal(events.length, 1);
assert.match(events[0].message, /TEST PAYMENT/);
assert.equal(events[0].files.length, 1);
assert.equal(Buffer.from(events[0].files[0].data, 'base64').toString(), new TextDecoder().decode(fileBytes));

const retryInput = structuredClone(orderInput);
retryInput.files[0].id = 'file-retry';
retryInput.files[0].name = 'retry.pdf';
const retryCreated = await call('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(retryInput),
});
const retryUpload = retryCreated.data.uploads[0];
await call(retryUpload.url, { method: 'PUT', headers: retryUpload.headers, body: fileBytes });
await call(`/api/orders/${retryCreated.data.order.id}/ready`, { method: 'POST' });
getDemoState().failNextNotification = true;
const failedNotification = await call('/api/payments/mock/complete', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ orderId: retryCreated.data.order.id }),
});
assert.equal(failedNotification.data.status, 'paid');
assert.equal(failedNotification.data.notificationStatus, 'failed');

let retryWork;
await worker.scheduled({}, env, { waitUntil(promise) { retryWork = promise; } });
await retryWork;
const retried = await call(`/api/orders/${retryCreated.data.order.id}`);
assert.equal(retried.data.status, 'notified');
assert.equal(retried.data.notificationStatus, 'sent');
assert.equal(getDemoState().events.length, 2);

const unpaidInput = structuredClone(orderInput);
unpaidInput.files[0].id = 'file-two';
unpaidInput.files[0].name = 'unpaid.pdf';
const unpaid = await call('/api/orders', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(unpaidInput),
});
assert.equal(unpaid.response.status, 201);
const unpaidOrder = getDemoState().orders.get(unpaid.data.order.id);
unpaidOrder.expires_at = new Date(Date.now() - 1000).toISOString();
getDemoState().files.set(unpaidOrder.files[0].storagePath, { bytes: fileBytes, type: 'application/pdf', name: 'unpaid.pdf' });

let scheduledWork;
await worker.scheduled({}, env, { waitUntil(promise) { scheduledWork = promise; } });
await scheduledWork;
assert.equal(getDemoState().orders.get(unpaidOrder.id).status, 'expired');
assert.equal(getDemoState().files.has(unpaidOrder.files[0].storagePath), false);

console.log('Flow test passed: create → upload → payment → Telegram → idempotency → retry → cleanup.');
