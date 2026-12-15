/** Mock payment provider for local and first-deploy testing. */
export async function createPayment({ orderId, amount, currency, returnUrl }) {
  const payUrl = `${returnUrl.replace(/\/success.*/, '')}/mock-pay?order=${encodeURIComponent(orderId)}&amount=${amount}&currency=${currency}`;
  return { provider: 'mock', payUrl, providerRef: `mock_${orderId}` };
}

export async function handleWebhook(request, env) {
  return new Response(JSON.stringify({ ok: true, provider: 'mock' }), {
    headers: { 'content-type': 'application/json' },
  });
}
