function assertChapa(env) {
  if (!env.CHAPA_SECRET_KEY) throw new Error('CHAPA_SECRET_KEY is not configured');
}

export async function createPayment({ orderId, amount, currency, returnUrl, customer }, env) {
  assertChapa(env);
  const [firstName, ...lastParts] = customer.name.trim().split(/\s+/);
  const response = await fetch('https://api.chapa.co/v1/transaction/initialize', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.CHAPA_SECRET_KEY}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      amount: amount.toFixed(2),
      currency,
      email: customer.email || undefined,
      first_name: firstName,
      last_name: lastParts.join(' ') || firstName,
      phone_number: customer.phone,
      tx_ref: orderId,
      callback_url: `${new URL(returnUrl).origin}/api/webhooks/chapa`,
      return_url: returnUrl,
      customization: {
        title: 'Print order payment',
        description: `Payment for print order ${orderId.slice(0, 13)}`,
      },
    }),
  });
  const result = await response.json();
  if (!response.ok || result.status !== 'success' || !result.data?.checkout_url) {
    throw new Error(result.message || 'Chapa could not initialize the payment');
  }
  return { provider: 'chapa', payUrl: result.data.checkout_url, providerRef: orderId };
}

export async function verifyPayment(order, env) {
  assertChapa(env);
  const response = await fetch(`https://api.chapa.co/v1/transaction/verify/${encodeURIComponent(order.id)}`, {
    headers: { Authorization: `Bearer ${env.CHAPA_SECRET_KEY}` },
  });
  const result = await response.json();
  const data = result.data || {};
  if (!response.ok || result.status !== 'success' || data.status !== 'success') {
    throw new Error(result.message || 'Chapa has not confirmed this payment');
  }
  if (data.tx_ref !== order.id || data.currency !== order.currency || Math.abs(Number(data.amount) - Number(order.total)) > 0.01) {
    throw new Error('Chapa payment details do not match the order');
  }
  return { orderId: order.id, providerRef: data.reference || data.tx_ref };
}

async function validSignature(rawBody, signature, secret) {
  if (!signature || !secret) return false;
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const expected = new Uint8Array(await crypto.subtle.sign('HMAC', key, rawBody));
  let received;
  try {
    received = Uint8Array.from(signature.match(/.{1,2}/g) || [], (hex) => Number.parseInt(hex, 16));
  } catch {
    return false;
  }
  if (received.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) difference |= expected[index] ^ received[index];
  return difference === 0;
}

export async function handleWebhook(request, env) {
  const rawBody = await request.arrayBuffer();
  const signature = request.headers.get('x-chapa-signature') || '';
  if (!await validSignature(rawBody, signature, env.CHAPA_WEBHOOK_SECRET)) {
    return new Response(JSON.stringify({ error: 'Invalid webhook signature' }), { status: 401 });
  }
  let payload;
  try {
    payload = JSON.parse(new TextDecoder().decode(rawBody));
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON' }), { status: 400 });
  }
  return new Response(JSON.stringify({ ok: true, orderId: payload.tx_ref || payload.data?.tx_ref }), {
    headers: { 'content-type': 'application/json' },
  });
}
