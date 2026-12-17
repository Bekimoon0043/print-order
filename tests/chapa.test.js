import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { handleWebhook } from '../worker/payments/chapa.js';

const secret = 'test-webhook-secret';
const body = JSON.stringify({ tx_ref: 'order-123', status: 'success' });

function request(signature) {
  return new Request('https://example.com/api/webhooks/chapa', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chapa-signature': signature },
    body,
  });
}

describe('Chapa webhook', () => {
  it('accepts a valid body signature', async () => {
    const signature = createHmac('sha256', secret).update(body).digest('hex');
    const response = await handleWebhook(request(signature), { CHAPA_WEBHOOK_SECRET: secret });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, orderId: 'order-123' });
  });

  it('rejects an invalid signature', async () => {
    const response = await handleWebhook(request('00'.repeat(32)), { CHAPA_WEBHOOK_SECRET: secret });
    expect(response.status).toBe(401);
  });
});
