import { calculatePrice } from '../shared/pricing.js';
import { validateOrder } from '../shared/validation.js';
import { normalizeFileType, safeFileName } from '../shared/files.js';
import { getDemoState } from './demo-store.js';
import * as db from './storage.js';
import { createPayment, providerName } from './payments/index.js';
import { notifyOrder } from './telegram.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const isDemo = (env) => env.DEMO_MODE === 'true';
const addHours = (hours) => new Date(Date.now() + hours * 3600000).toISOString();
const addDays = (days) => new Date(Date.now() + days * 86400000).toISOString();

function cleanText(value, max) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function cleanOrder(input) {
  return {
    files: Array.isArray(input?.files) ? input.files.map((file) => ({
      id: cleanText(file.id, 80),
      name: safeFileName(file.name),
      size: Number(file.size),
      type: normalizeFileType(file.name, file.type),
      pages: Number(file.pages),
      copies: Number(file.copies),
      paperId: cleanText(file.paperId, 80),
      colorMode: file.colorMode,
      duplex: Boolean(file.duplex),
      extras: Array.isArray(file.extras) ? [...new Set(file.extras.map((id) => cleanText(id, 80)))] : [],
    })) : [],
    customer: {
      name: cleanText(input?.customer?.name, 100),
      phone: cleanText(input?.customer?.phone, 24),
      email: cleanText(input?.customer?.email, 160),
    },
    deliveryId: cleanText(input?.deliveryId, 40),
    address: cleanText(input?.address, 300),
    notes: cleanText(input?.notes, 1000),
  };
}

function publicOrder(order) {
  return {
    id: order.id,
    status: order.status,
    total: Number(order.total),
    currency: order.currency,
    paymentProvider: order.payment_provider,
    paymentRef: order.payment_ref,
    paymentReceipt: order.payment_receipt || null,
    notificationStatus: order.notification_status,
    createdAt: order.created_at,
    paidAt: order.paid_at,
    details: order.details,
    pricing: order.pricing,
    files: order.files.map(({ storagePath, uploadToken, ...file }) => file),
  };
}

async function findOrder(env, id) {
  if (isDemo(env)) return getDemoState().orders.get(id) || null;
  try {
    return await db.getOrder(env, id);
  } catch (error) {
    if (error.message.includes('(406)')) return null;
    throw error;
  }
}

async function saveOrder(env, order) {
  if (isDemo(env)) {
    getDemoState().orders.set(order.id, structuredClone(order));
    return order;
  }
  return db.insertOrder(env, order);
}

async function patchOrder(env, id, patch) {
  if (isDemo(env)) {
    const order = getDemoState().orders.get(id);
    if (!order) throw new HttpError(404, 'Order not found');
    Object.assign(order, patch, { updated_at: new Date().toISOString() });
    return order;
  }
  return db.updateOrder(env, id, patch);
}

async function hashIp(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
  const secret = env.SUPABASE_SECRET_KEY || 'local-print-order-demo';
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}|${secret}`));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function checkRateLimit(request, env, shop) {
  const now = new Date();
  const bucket = `${now.getUTCFullYear()}-${now.getUTCMonth()}-${now.getUTCDate()}-${now.getUTCHours()}`;
  const key = `${await hashIp(request, env)}:${bucket}`;
  if (isDemo(env)) {
    const limits = getDemoState().rateLimits;
    const count = (limits.get(key) || 0) + 1;
    limits.set(key, count);
    if (count > shop.ordersPerHourPerIp) throw new HttpError(429, 'Too many orders. Please try again next hour.');
  } else if (!await db.consumeRateLimit(env, key, shop.ordersPerHourPerIp)) {
    throw new HttpError(429, 'Too many orders. Please try again next hour.');
  }
}

async function checkStorageLimit(env, shop, incomingBytes) {
  let pending = 0;
  if (isDemo(env)) {
    for (const order of getDemoState().orders.values()) {
      if (['pending_upload', 'awaiting_payment', 'payment_failed'].includes(order.status)) pending += Number(order.file_size);
    }
  } else {
    pending = await db.pendingStorageBytes(env);
  }
  if (pending + incomingBytes > shop.maxPendingStorageMB * 1024 * 1024) {
    throw new HttpError(503, 'Order storage is temporarily full. Please contact the shop on Telegram.');
  }
}

export async function createOrder(request, env, shop, pricing) {
  await checkRateLimit(request, env, shop);
  const input = cleanOrder(await request.json());
  const errors = validateOrder(input, shop, pricing);
  if (errors.length) throw new HttpError(400, errors.join('. '));
  const incomingBytes = input.files.reduce((sum, file) => sum + file.size, 0);
  await checkStorageLimit(env, shop, incomingBytes);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const quote = calculatePrice(input, shop, pricing);
  const files = input.files.map((file) => ({
    ...file,
    storagePath: `${id}/${file.id}/${safeFileName(file.name)}`,
    uploadToken: crypto.randomUUID(),
  }));
  const order = {
    id,
    created_at: now,
    updated_at: now,
    status: 'pending_upload',
    details: {
      customer: input.customer,
      deliveryId: input.deliveryId,
      address: input.address,
      notes: input.notes,
    },
    files,
    pricing: quote,
    total: quote.total,
    currency: quote.currency,
    file_size: incomingBytes,
    payment_provider: providerName(env),
    payment_ref: null,
    payment_receipt: null,
    notification_status: 'pending',
    notification_attempts: 0,
    notification_error: null,
    paid_at: null,
    expires_at: addHours(shop.unpaidRetentionHours),
    storage_deleted: false,
    ip_hash: await hashIp(request, env),
  };
  await saveOrder(env, order);

  const uploads = [];
  for (const file of files) {
    const url = isDemo(env)
      ? `/api/demo/upload/${encodeURIComponent(id)}/${encodeURIComponent(file.id)}?token=${encodeURIComponent(file.uploadToken)}`
      : await db.createSignedUpload(env, file.storagePath);
    uploads.push({ fileId: file.id, url, method: 'PUT', headers: { 'content-type': file.type } });
  }
  return { order: publicOrder(order), uploads };
}

export async function getPublicOrder(env, id) {
  const order = await findOrder(env, id);
  if (!order) throw new HttpError(404, 'Order not found');
  return publicOrder(order);
}

export async function assertPaymentRefUnused(env, providerRef, orderId) {
  let existing;
  if (isDemo(env)) {
    existing = [...getDemoState().orders.values()].find((order) => order.payment_ref === providerRef);
  } else {
    existing = await db.findOrderByPaymentRef(env, providerRef);
  }
  if (existing && existing.id !== orderId) {
    throw new HttpError(409, 'This receipt has already been used for another order.');
  }
}

export async function uploadDemoFile(request, env, orderId, fileId, token) {
  if (!isDemo(env)) throw new HttpError(404, 'Not found');
  const order = await findOrder(env, orderId);
  const file = order?.files.find((item) => item.id === fileId);
  if (!order || !file || file.uploadToken !== token || order.status !== 'pending_upload') {
    throw new HttpError(403, 'Upload is invalid or has expired');
  }
  if (new Date(order.expires_at) < new Date()) throw new HttpError(410, 'Upload has expired');
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length !== file.size) throw new HttpError(400, 'Uploaded file size does not match the order');
  getDemoState().files.set(file.storagePath, { bytes, type: file.type, name: file.name });
  return { ok: true };
}

export async function readyOrder(env, id, origin) {
  const order = await findOrder(env, id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (new Date(order.expires_at) < new Date()) throw new HttpError(410, 'This order expired. Please start again.');
  if (!['pending_upload', 'payment_failed'].includes(order.status)) {
    if (order.status === 'awaiting_payment' && order.payment_ref) {
      throw new HttpError(409, 'Payment was already initialized. Return to the checkout page or contact the shop.');
    }
    throw new HttpError(409, 'This order is not waiting for file uploads');
  }

  for (const file of order.files) {
    if (isDemo(env)) {
      const stored = getDemoState().files.get(file.storagePath);
      if (!stored || stored.bytes.length !== file.size) throw new HttpError(409, `Upload is incomplete: ${file.name}`);
    } else {
      const info = await db.storedFileInfo(env, file.storagePath);
      const size = Number(info.size ?? info.metadata?.size);
      if (size !== file.size) throw new HttpError(409, `Upload is incomplete: ${file.name}`);
    }
  }

  await patchOrder(env, id, { status: 'awaiting_payment', notification_error: null });
  try {
    const returnUrl = `${origin}/success?order=${encodeURIComponent(id)}`;
    const payment = await createPayment({
      orderId: id,
      amount: Number(order.total),
      currency: order.currency,
      returnUrl,
      customer: order.details.customer,
    }, env);
    await patchOrder(env, id, { status: 'awaiting_payment', payment_ref: payment.providerRef });
    return { payUrl: payment.payUrl, order: publicOrder(await findOrder(env, id)) };
  } catch (error) {
    await patchOrder(env, id, { status: 'payment_failed', notification_error: error.message.slice(0, 500) });
    throw error;
  }
}

export async function markOrderPaid(env, id, shop, pricing, providerRef = null, receipt = null) {
  let order = await findOrder(env, id);
  if (!order) throw new HttpError(404, 'Order not found');
  if (!['awaiting_payment', 'payment_failed', 'paid', 'notified'].includes(order.status)) {
    throw new HttpError(409, 'Order cannot accept a payment');
  }

  let claimed = null;
  if (['awaiting_payment', 'payment_failed'].includes(order.status)) {
    const patch = {
      status: 'paid',
      paid_at: new Date().toISOString(),
      expires_at: addDays(shop.paidRetentionDays),
      payment_ref: providerRef || order.payment_ref,
      payment_receipt: receipt || order.payment_receipt || null,
      notification_status: 'sending',
      notification_attempts: Number(order.notification_attempts || 0) + 1,
      notification_error: null,
    };
    claimed = isDemo(env) ? await patchOrder(env, id, patch) : await db.claimPayment(env, id, patch);
  } else if (['pending', 'failed'].includes(order.notification_status)) {
    const patch = {
      notification_status: 'sending',
      notification_attempts: Number(order.notification_attempts || 0) + 1,
      notification_error: null,
    };
    claimed = isDemo(env) ? await patchOrder(env, id, patch) : await db.claimNotification(env, id, patch);
  }

  if (!claimed) return publicOrder(await findOrder(env, id));
  order = claimed;
  try {
    await notifyOrder(order, env, shop, pricing);
    order = await patchOrder(env, id, {
      status: 'notified',
      notification_status: 'sent',
      notification_error: null,
    });
  } catch (error) {
    await patchOrder(env, id, {
      notification_status: 'failed',
      notification_error: error.message.slice(0, 500),
    });
  }
  return publicOrder(await findOrder(env, id));
}

async function removeFiles(env, order) {
  const files = order.files.map(({ storagePath, uploadToken, ...file }) => file);
  for (const file of order.files) {
    if (!file.storagePath) continue;
    if (isDemo(env)) getDemoState().files.delete(file.storagePath);
    else await db.deleteStoredFile(env, file.storagePath);
  }
  return files;
}

async function cleanupOrder(env, order, finalStatus) {
  try {
    const files = await removeFiles(env, order);
    await patchOrder(env, order.id, { status: finalStatus, files, storage_deleted: true });
  } catch (error) {
    await patchOrder(env, order.id, { notification_error: `Cleanup: ${error.message}`.slice(0, 500) });
  }
}

export async function runScheduled(env, shop) {
  const now = new Date().toISOString();
  let orders;
  if (isDemo(env)) {
    orders = [...getDemoState().orders.values()];
  } else {
    await db.releaseStaleNotifications(env, new Date(Date.now() - 15 * 60000).toISOString());
    const [expiredPending, expiredPaid, retry] = await Promise.all([
      db.listOrders(env, `status=in.(pending_upload,awaiting_payment,payment_failed)&expires_at=lt.${encodeURIComponent(now)}&storage_deleted=eq.false&limit=50`),
      db.listOrders(env, `status=in.(paid,notified)&expires_at=lt.${encodeURIComponent(now)}&storage_deleted=eq.false&limit=50`),
      db.listOrders(env, 'status=in.(paid,notified)&notification_status=in.(pending,failed)&notification_attempts=lt.10&limit=20'),
    ]);
    for (const order of expiredPending) await cleanupOrder(env, order, 'expired');
    for (const order of expiredPaid) await cleanupOrder(env, order, 'completed');
    orders = retry;
    await db.rest(env, `rate_limits?created_at=lt.${encodeURIComponent(new Date(Date.now() - 86400000).toISOString())}`, { method: 'DELETE' });
  }

  if (isDemo(env)) {
    for (const order of orders) {
      if (order.storage_deleted || new Date(order.expires_at) >= new Date()) continue;
      if (['pending_upload', 'awaiting_payment', 'payment_failed'].includes(order.status)) await cleanupOrder(env, order, 'expired');
      if (['paid', 'notified'].includes(order.status)) await cleanupOrder(env, order, 'completed');
    }
  }

  for (const order of orders) {
    if (['paid', 'notified'].includes(order.status)
      && ['pending', 'failed'].includes(order.notification_status)
      && Number(order.notification_attempts) < 10
      && new Date(order.expires_at) >= new Date()) {
      await markOrderPaid(env, order.id, shop, (await import('../config/pricing.json', { with: { type: 'json' } })).default);
    }
  }
  return { ok: true };
}
