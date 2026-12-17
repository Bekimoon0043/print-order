let fs;
let path;

const stores = new Map();
const clone = (value) => structuredClone(value);

function storageRoot(env) {
  if (!fs) {
    fs = process.getBuiltinModule('node:fs/promises');
    path = process.getBuiltinModule('node:path');
  }
  return path.resolve(env.FILE_STORAGE_DIR || path.join(process.cwd(), '.data'));
}

function storeFor(env) {
  const root = storageRoot(env);
  if (!stores.has(root)) stores.set(root, { root, state: null, loading: null, queue: Promise.resolve() });
  return stores.get(root);
}

async function load(env) {
  const store = storeFor(env);
  if (store.state) return store.state;
  if (!store.loading) {
    store.loading = (async () => {
      await fs.mkdir(store.root, { recursive: true });
      try {
        store.state = JSON.parse(await fs.readFile(path.join(store.root, 'orders.json'), 'utf8'));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        store.state = { orders: {}, rateLimits: {} };
      }
    })();
  }
  await store.loading;
  return store.state;
}

async function persist(env) {
  const store = storeFor(env);
  store.queue = store.queue.then(async () => {
    const temporary = path.join(store.root, `orders-${process.pid}.tmp`);
    await fs.writeFile(temporary, JSON.stringify(store.state, null, 2));
    await fs.rename(temporary, path.join(store.root, 'orders.json'));
  });
  return store.queue;
}

function error(status, message) {
  return Object.assign(new Error(message), { status });
}

function findFile(state, storagePath) {
  for (const order of Object.values(state.orders)) {
    const file = order.files?.find((item) => item.storagePath === storagePath);
    if (file) return { order, file };
  }
  return null;
}

function filePath(env, storagePath) {
  const root = path.join(storageRoot(env), 'files');
  const destination = path.resolve(root, ...String(storagePath).split('/'));
  if (!destination.startsWith(`${path.resolve(root)}${path.sep}`)) throw error(400, 'Invalid storage path');
  return destination;
}

function encodedPath(storagePath) {
  return String(storagePath).split('/').map(encodeURIComponent).join('/');
}

function matches(order, query) {
  for (const [field, condition] of query.entries()) {
    if (field === 'limit') continue;
    const value = order[field];
    if (condition.startsWith('in.(')) {
      const values = condition.slice(4, -1).split(',');
      if (!values.includes(String(value))) return false;
    } else if (condition.startsWith('eq.')) {
      const expected = condition.slice(3);
      if (String(value) !== expected) return false;
    } else if (condition.startsWith('lt.')) {
      const expected = condition.slice(3);
      const numeric = Number.isFinite(Number(value)) && Number.isFinite(Number(expected));
      if (numeric ? Number(value) >= Number(expected) : String(value) >= expected) return false;
    }
  }
  return true;
}

export async function insertOrder(env, order) {
  const state = await load(env);
  if (state.orders[order.id]) throw error(409, 'Order already exists');
  state.orders[order.id] = clone(order);
  await persist(env);
  return clone(order);
}

export async function getOrder(env, id) {
  const state = await load(env);
  return state.orders[id] ? clone(state.orders[id]) : null;
}

export async function updateOrder(env, id, patch) {
  const state = await load(env);
  if (!state.orders[id]) return null;
  state.orders[id] = { ...state.orders[id], ...patch, updated_at: new Date().toISOString() };
  await persist(env);
  return clone(state.orders[id]);
}

export async function claimPayment(env, id, patch) {
  const state = await load(env);
  const order = state.orders[id];
  if (!order || !['awaiting_payment', 'payment_failed'].includes(order.status)) return null;
  if (patch.payment_ref && Object.values(state.orders).some((item) => item.id !== id && item.payment_ref === patch.payment_ref)) {
    throw error(409, 'This receipt has already been used for another order.');
  }
  return updateOrder(env, id, patch);
}

export async function claimNotification(env, id, patch) {
  const state = await load(env);
  const order = state.orders[id];
  if (!order || !['pending', 'failed'].includes(order.notification_status)) return null;
  return updateOrder(env, id, patch);
}

export async function releaseStaleNotifications(env, updatedBefore) {
  const state = await load(env);
  for (const order of Object.values(state.orders)) {
    if (order.notification_status === 'sending' && order.updated_at < updatedBefore) order.notification_status = 'pending';
  }
  await persist(env);
  return [];
}

export async function listOrders(env, queryString) {
  const state = await load(env);
  const query = new URLSearchParams(queryString);
  const limit = Number(query.get('limit') || 100);
  return Object.values(state.orders).filter((order) => matches(order, query)).slice(0, limit).map(clone);
}

export async function findOrderByPaymentRef(env, providerRef) {
  const state = await load(env);
  return Object.values(state.orders).find((order) => order.payment_ref === providerRef) || null;
}

export async function consumeRateLimit(env, key, limit) {
  const state = await load(env);
  const current = state.rateLimits[key] || { request_count: 0, created_at: new Date().toISOString() };
  if (current.request_count >= limit) return false;
  current.request_count += 1;
  state.rateLimits[key] = current;
  await persist(env);
  return true;
}

export async function pendingStorageBytes(env) {
  const state = await load(env);
  return Object.values(state.orders)
    .filter((order) => ['pending_upload', 'awaiting_payment', 'payment_failed'].includes(order.status))
    .reduce((sum, order) => sum + Number(order.file_size || 0), 0);
}

export async function createSignedUpload(env, storagePath) {
  const state = await load(env);
  const found = findFile(state, storagePath);
  if (!found) throw error(404, 'Upload not found');
  return `/api/storage/upload/${encodedPath(storagePath)}?token=${encodeURIComponent(found.file.uploadToken)}`;
}

export async function uploadStoredFile(env, storagePath, token, request) {
  const state = await load(env);
  const found = findFile(state, storagePath);
  if (!found || found.file.uploadToken !== token || found.order.status !== 'pending_upload') {
    throw error(403, 'Upload is invalid or has expired');
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length !== found.file.size) throw error(400, 'Uploaded file size does not match the order');
  const destination = filePath(env, storagePath);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, bytes);
  return { ok: true };
}

export async function storedFileInfo(env, storagePath) {
  try {
    const info = await fs.stat(filePath(env, storagePath));
    return { size: info.size };
  } catch (cause) {
    throw error(404, `Stored file not found: ${cause.message}`);
  }
}

export async function getStoredFile(env, storagePath) {
  const state = await load(env);
  const found = findFile(state, storagePath);
  try {
    const bytes = await fs.readFile(filePath(env, storagePath));
    return new Response(bytes, { headers: { 'content-type': found?.file.type || 'application/octet-stream' } });
  } catch (cause) {
    throw error(404, `Stored file not found: ${cause.message}`);
  }
}

export async function deleteStoredFile(env, storagePath) {
  try {
    await fs.unlink(filePath(env, storagePath));
  } catch (cause) {
    if (cause.code !== 'ENOENT') throw cause;
  }
  return [];
}

export async function createSignedDownload(env, storagePath) {
  const state = await load(env);
  const found = findFile(state, storagePath);
  if (!found) throw error(404, 'Download not found');
  const origin = env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:8787';
  return `${origin}/api/storage/download/${encodedPath(storagePath)}?token=${encodeURIComponent(found.file.uploadToken)}`;
}

export async function downloadStoredFile(env, storagePath, token) {
  const state = await load(env);
  const found = findFile(state, storagePath);
  if (!found || found.file.uploadToken !== token) throw error(403, 'Download link is invalid or expired');
  return getStoredFile(env, storagePath);
}

export async function rest(env, route, options = {}) {
  const state = await load(env);
  if (route.startsWith('rate_limits?') && options.method === 'DELETE') {
    const query = new URLSearchParams(route.slice(route.indexOf('?') + 1));
    const before = query.get('created_at')?.slice(3);
    for (const [key, value] of Object.entries(state.rateLimits)) {
      if (value.created_at < before) delete state.rateLimits[key];
    }
    await persist(env);
    return [];
  }
  throw error(400, 'Unsupported file-storage operation');
}
