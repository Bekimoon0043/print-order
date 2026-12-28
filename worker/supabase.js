const BUCKET = 'print-files';

function config(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SECRET_KEY) {
    throw new Error('Supabase is not configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY.');
  }
  return {
    url: env.SUPABASE_URL.replace(/\/$/, ''),
    key: env.SUPABASE_SECRET_KEY,
  };
}

function pathParts(path) {
  return String(path).split('/').map(encodeURIComponent).join('/');
}

async function request(env, path, options = {}) {
  const { url, key } = config(env);
  const response = await fetch(`${url}${path}`, {
    ...options,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      ...(options.body != null && !(options.body instanceof FormData) ? { 'content-type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Supabase request failed (${response.status}): ${detail.slice(0, 500)}`);
  }
  if (response.status === 204 || options.method === 'HEAD') return response;
  const type = response.headers.get('content-type') || '';
  const text = await response.clone().text();
  return type.includes('json') && text ? JSON.parse(text) : response;
}

export async function rest(env, path, options = {}) {
  return request(env, `/rest/v1/${path}`, options);
}

export async function insertOrder(env, order) {
  const rows = await rest(env, 'orders', {
    method: 'POST',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify(order),
  });
  return rows[0];
}

export async function getOrder(env, id) {
  return rest(env, `orders?select=*&id=eq.${encodeURIComponent(id)}`, {
    headers: { Accept: 'application/vnd.pgrst.object+json' },
  });
}

export async function findOrderByPaymentRef(env, providerRef) {
  const rows = await rest(env, `orders?select=id&payment_ref=eq.${encodeURIComponent(providerRef)}&limit=1`);
  return rows[0] || null;
}

export async function updateOrder(env, id, patch) {
  const rows = await rest(env, `orders?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  return rows[0];
}

async function claim(env, id, condition, patch) {
  const rows = await rest(env, `orders?id=eq.${encodeURIComponent(id)}&${condition}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  return rows[0] || null;
}

export async function claimPayment(env, id, patch) {
  return claim(env, id, 'status=in.(awaiting_payment,payment_failed)', patch);
}

export async function claimNotification(env, id, patch) {
  return claim(env, id, 'notification_status=in.(pending,failed)', patch);
}

export async function releaseStaleNotifications(env, updatedBefore) {
  return rest(env, `orders?notification_status=eq.sending&updated_at=lt.${encodeURIComponent(updatedBefore)}`, {
    method: 'PATCH',
    body: JSON.stringify({ notification_status: 'pending' }),
  });
}

export async function listOrders(env, query) {
  return rest(env, `orders?select=*&${query}`);
}

export async function consumeRateLimit(env, key, limit) {
  const result = await rest(env, 'rpc/consume_rate_limit', {
    method: 'POST',
    body: JSON.stringify({ rate_key: key, rate_limit: limit }),
  });
  return Boolean(result);
}

export async function pendingStorageBytes(env) {
  const rows = await rest(env, 'orders?select=file_size&status=in.(pending_upload,awaiting_payment,payment_failed)');
  return rows.reduce((sum, row) => sum + Number(row.file_size || 0), 0);
}

export async function createSignedUpload(env, path) {
  const result = await request(env, `/storage/v1/object/upload/sign/${BUCKET}/${pathParts(path)}`, {
    method: 'POST',
    body: JSON.stringify({ expiresIn: 3600 }),
  });
  const signedPath = result.url || result.signedURL || result.signedUrl;
  if (!signedPath) throw new Error('Supabase did not return a signed upload URL');
  return new URL(signedPath, `${config(env).url}/`).toString();
}

export async function storedFileInfo(env, path) {
  return request(env, `/storage/v1/object/info/${BUCKET}/${pathParts(path)}`);
}

export async function getStoredFile(env, path) {
  return request(env, `/storage/v1/object/${BUCKET}/${pathParts(path)}`);
}

export async function deleteStoredFile(env, path) {
  return request(env, `/storage/v1/object/${BUCKET}/${pathParts(path)}`, { method: 'DELETE' });
}

export async function createSignedDownload(env, path, expiresIn = 604800) {
  const result = await request(env, `/storage/v1/object/sign/${BUCKET}/${pathParts(path)}`, {
    method: 'POST',
    body: JSON.stringify({ expiresIn }),
  });
  const signedPath = result.signedURL || result.signedUrl || result.url;
  if (!signedPath) throw new Error('Supabase did not return a signed download URL');
  return new URL(signedPath, `${config(env).url}/`).toString();
}
