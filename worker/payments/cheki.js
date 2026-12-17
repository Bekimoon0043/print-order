import paymentConfig from '../../config/payments.json' with { type: 'json' };

export class ReceiptError extends Error {
  constructor(status, message, fallbackUrl = null) {
    super(message);
    this.status = status;
    this.fallbackUrl = fallbackUrl;
  }
}

export async function createPayment({ orderId, returnUrl }) {
  const origin = new URL(returnUrl).origin;
  return {
    provider: 'cheki',
    payUrl: `${origin}/receipt-pay?order=${encodeURIComponent(orderId)}`,
    providerRef: null,
  };
}

const normalizedName = (value) => String(value || '').normalize('NFKC').toUpperCase().replace(/[^\p{L}\p{N}]/gu, '');
const digits = (value) => String(value || '').replace(/\D/g, '');

function validateReceipt(result, order, bank) {
  if (!result.verified) throw new ReceiptError(422, 'The bank did not confirm this receipt. Check the reference and try again.');
  if (result.bankCode && result.bankCode !== bank) throw new ReceiptError(422, 'The receipt belongs to a different payment method.');
  if (!Number.isFinite(Number(result.amount)) || Math.abs(Number(result.amount) - Number(order.total)) > 0.01) {
    throw new ReceiptError(422, `Receipt amount does not match the order total of ${order.total} ${order.currency}.`);
  }
  if (String(result.currency || '').toUpperCase() !== order.currency.toUpperCase()) {
    throw new ReceiptError(422, 'Receipt currency does not match this order.');
  }

  const expected = paymentConfig[bank];
  if (!normalizedName(result.receiverName) || normalizedName(result.receiverName) !== normalizedName(expected.receiverName)) {
    throw new ReceiptError(422, `This payment was not made to ${expected.receiverName}.`);
  }
  const receiverAccount = result.receiverAccount || result.receiverPhone || result.recipientAccount || result.recipientPhone;
  if (!digits(receiverAccount) || !digits(receiverAccount).endsWith(digits(expected.accountNumber).slice(-4))) {
    throw new ReceiptError(422, 'This payment was made to a different receiving account.');
  }
  if (!result.reference) throw new ReceiptError(422, 'The verified receipt did not include a transaction reference.');
}

export async function verifyReceipt(order, { bank, reference }, env) {
  if (!['cbe', 'telebirr'].includes(bank)) throw new ReceiptError(400, 'Choose CBE or Telebirr.');
  const cleanReference = String(reference || '').trim();
  if (!cleanReference || cleanReference.length > 500) throw new ReceiptError(400, 'Enter a valid receipt reference or share link.');

  const baseUrl = (env.CHEKI_API_URL || 'https://cheki.et').replace(/\/$/, '');
  let response;
  let result;
  try {
    response = await fetch(`${baseUrl}/api/verify`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'bypass-tunnel-reminder': 'true',
        'x-pinggy-no-screen': 'true',
        'user-agent': 'print-order-worker',
      },
      body: JSON.stringify({
        bank,
        reference: cleanReference,
        ...(bank === 'cbe' ? { accountNumber: paymentConfig.cbe.accountNumber } : {}),
      }),
      signal: AbortSignal.timeout(65000),
    });
    result = await response.json();
  } catch (error) {
    throw new ReceiptError(503, 'The receipt verification service could not be reached. Please try again.');
  }

  if (!response.ok) {
    throw new ReceiptError(
      response.status === 429 ? 429 : response.status === 502 ? 502 : 422,
      result.error || 'The receipt could not be verified.',
      result.fallbackUrl || null,
    );
  }
  validateReceipt(result, order, bank);
  return {
    providerRef: `cheki:${bank}:${String(result.reference).toUpperCase()}`,
    receipt: {
      bank,
      reference: result.reference,
      amount: Number(result.amount),
      currency: result.currency || 'ETB',
      receiverName: result.receiverName,
      receiverAccount: result.receiverAccount || result.receiverPhone,
      senderName: result.senderName,
      senderAccount: result.senderAccount,
      verified: true,
    },
  };
}
