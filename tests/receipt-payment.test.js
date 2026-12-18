import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../worker/index.js';
import { verifyReceipt } from '../worker/payments/cheki.js';
import paymentConfig from '../config/payments.json';

const env = { DEMO_MODE: 'true', PAYMENT_PROVIDER: 'cheki', CHEKI_API_URL: 'https://cheki.test' };
const origin = 'http://localhost:8787';
const bytes = new TextEncoder().encode('%PDF-1.4\nReceipt payment test\n%%EOF');

async function call(path, options = {}) {
  const response = await worker.fetch(new Request(`${origin}${path}`, options), env);
  const data = await response.json();
  return { response, data };
}

async function createReadyOrder() {
  const input = {
    files: [{ id: 'one', name: 'receipt.pdf', size: bytes.length, type: 'application/pdf', pages: 1, copies: 1, paperId: 'a4-plain', colorMode: 'bw', duplex: false, extras: [] }],
    customer: { name: 'Receipt Tester', phone: '+251911111111', email: '' },
    deliveryId: 'pickup', address: '', notes: '',
  };
  const created = await call('/api/orders', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input),
  });
  const upload = created.data.uploads[0];
  await call(upload.url, { method: 'PUT', headers: upload.headers, body: bytes });
  await call(`/api/orders/${created.data.order.id}/ready`, { method: 'POST' });
  return created.data.order;
}

function verifiedReceipt(patch = {}) {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      success: true,
      verified: true,
      bankCode: 'cbe',
      reference: 'FT26TEST01',
      amount: 50,
      currency: 'ETB',
      receiverName: 'ABREHAM AMARA TEREFE',
      receiverAccount: '1****7024',
      ...patch,
    }),
  };
}

beforeEach(() => {
  globalThis.__printOrderDemo = undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('receipt payment flow', () => {
  it('rejects an incorrect amount, accepts a matching receipt, and prevents reuse', async () => {
    const order = await createReadyOrder();
    const fetchMock = vi.fn().mockImplementation(async () => verifiedReceipt({ amount: 10 }));
    vi.stubGlobal('fetch', fetchMock);

    const wrongAmount = await call(`/api/orders/${order.id}/verify-receipt`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bank: 'cbe', reference: 'FT26TEST01' }),
    });
    expect(wrongAmount.response.status).toBe(422);
    expect(wrongAmount.data.error).toMatch(/amount does not match/);

    fetchMock.mockImplementation(async () => verifiedReceipt());
    const paid = await call(`/api/orders/${order.id}/verify-receipt`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bank: 'cbe', reference: 'FT26TEST01' }),
    });
    expect(paid.response.status).toBe(200);
    expect(paid.data.status).toBe('notified');
    expect(paid.data.receipt.verified).toBe(true);

    const secondOrder = await createReadyOrder();
    const reused = await call(`/api/orders/${secondOrder.id}/verify-receipt`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ bank: 'cbe', reference: 'FT26TEST01' }),
    });
    expect(reused.response.status).toBe(409);
    expect(reused.data.error).toMatch(/already been used/);
  });

  it('rejects a different receiving account', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => verifiedReceipt({ receiverAccount: '1****9999' })));
    await expect(verifyReceipt({ total: 50, currency: 'ETB' }, { bank: 'cbe', reference: 'FT26TEST01' }, env, paymentConfig))
      .rejects.toMatchObject({ status: 422 });
  });

  it('rejects missing amounts and recipient names', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => verifiedReceipt({ amount: undefined })));
    await expect(verifyReceipt({ total: 50, currency: 'ETB' }, { bank: 'cbe', reference: 'FT26TEST01' }, env, paymentConfig))
      .rejects.toMatchObject({ status: 422 });

    vi.stubGlobal('fetch', vi.fn(async () => verifiedReceipt({ receiverName: undefined })));
    await expect(verifyReceipt({ total: 50, currency: 'ETB' }, { bank: 'cbe', reference: 'FT26TEST01' }, env, paymentConfig))
      .rejects.toMatchObject({ status: 422 });
  });

  it('accepts the Telebirr recipient name Abreham', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => verifiedReceipt({
      bankCode: 'telebirr',
      reference: 'DET123',
      receiverName: 'Abreham',
      receiverAccount: '0****9247',
    })));
    const result = await verifyReceipt({ total: 50, currency: 'ETB' }, { bank: 'telebirr', reference: 'DET123' }, env, paymentConfig);
    expect(result.receipt.verified).toBe(true);
    expect(result.providerRef).toBe('cheki:telebirr:DET123');
  });

  it('returns Telebirr fallback details without marking a payment verified', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: false,
      status: 502,
      json: async () => ({ error: 'Telebirr requires a local relay', fallbackUrl: 'https://transactioninfo.ethiotelecom.et/receipt/DET123' }),
    })));
    await expect(verifyReceipt({ total: 50, currency: 'ETB' }, { bank: 'telebirr', reference: 'DET123' }, env, paymentConfig))
      .rejects.toMatchObject({ status: 502, fallbackUrl: 'https://transactioninfo.ethiotelecom.et/receipt/DET123' });
  });
});
