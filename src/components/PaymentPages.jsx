import React, { useEffect, useState } from 'react';
import PriceSummary from './PriceSummary.jsx';

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed');
    error.fallbackUrl = data.fallbackUrl;
    throw error;
  }
  return data;
}

export function MockPay({ shop }) {
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('order');
  const [order, setOrder] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (orderId) api(`/api/orders/${orderId}`).then(setOrder).catch((reason) => setError(reason.message));
  }, [orderId]);

  async function complete() {
    setLoading(true);
    setError('');
    try {
      await api('/api/payments/mock/complete', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ orderId }),
      });
      window.location.assign(`/success?order=${orderId}`);
    } catch (reason) {
      setError(reason.message);
      setLoading(false);
    }
  }

  return (
    <main className="payment-page">
      <section className="payment-card">
        <div className="payment-demo-icon">◎</div>
        <span className="status-badge warning">Test checkout</span>
        <h1>Complete the test payment</h1>
        <p>This simulates a successful payment and sends the order to the shop’s Telegram workflow. No money is charged.</p>
        {order && <PriceSummary quote={order.pricing} filesCount={order.files.length} paymentProvider="mock" compact />}
        {error && <div className="form-error">{error}</div>}
        <button className="primary-button full-button" disabled={!order || loading} onClick={complete}>
          {loading ? 'Sending order…' : `Pay ${order ? `${order.total} ${order.currency}` : ''} (test)`}
        </button>
        <a className="text-link" href="/">Cancel and return to the order</a>
      </section>
    </main>
  );
}

export function ReceiptPay({ shop, payments }) {
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('order');
  const [order, setOrder] = useState(null);
  const [bank, setBank] = useState('cbe');
  const [reference, setReference] = useState('');
  const [error, setError] = useState('');
  const [fallbackUrl, setFallbackUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (orderId) api(`/api/orders/${orderId}`).then(setOrder).catch((reason) => setError(reason.message));
  }, [orderId]);

  const method = payments[bank];

  async function copyAccount() {
    await navigator.clipboard.writeText(method.accountNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  async function verify(event) {
    event.preventDefault();
    setLoading(true);
    setError('');
    setFallbackUrl('');
    try {
      await api(`/api/orders/${orderId}/verify-receipt`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bank, reference }),
      });
      window.location.assign(`/success?order=${orderId}`);
    } catch (reason) {
      setError(reason.message);
      setFallbackUrl(reason.fallbackUrl || '');
      setLoading(false);
    }
  }

  return (
    <main className="payment-page receipt-payment-page">
      <section className="payment-card">
        <span className="eyebrow">Secure receipt verification</span>
        <h1>Pay for your print order</h1>
        <p>Transfer the exact amount, then submit your receipt. We check it directly with the payment provider before confirming your order.</p>
        {order && <div className="payment-amount"><span>Amount to pay</span><strong>{order.total} {order.currency}</strong><small>Order {order.id}</small></div>}

        <div className="bank-tabs" role="tablist" aria-label="Payment method">
          <button type="button" className={bank === 'cbe' ? 'selected' : ''} onClick={() => { setBank('cbe'); setError(''); }}>CBE</button>
          <button type="button" className={bank === 'telebirr' ? 'selected' : ''} onClick={() => { setBank('telebirr'); setError(''); }}>Telebirr</button>
        </div>

        <div className="receiving-account">
          <span>{method.label}</span>
          <div><strong>{method.accountNumber}</strong><button type="button" onClick={copyAccount}>{copied ? 'Copied' : 'Copy'}</button></div>
          <small>Recipient: {method.receiverName}</small>
        </div>

        <ol className="payment-instructions">
          <li>Open {method.label} and transfer exactly <strong>{order?.total} {order?.currency}</strong> to the account above.</li>
          <li>Copy the transaction reference from the completed payment receipt.</li>
          <li>Paste it below. Your order is accepted only after the recipient and amount match.</li>
        </ol>

        <form onSubmit={verify} className="receipt-form">
          <label className="field">
            <span>{bank === 'cbe' ? 'CBE receipt ID, FT reference, or share link' : 'Telebirr transaction number'}</span>
            <input value={reference} onChange={(event) => setReference(event.target.value)} placeholder={bank === 'cbe' ? 'Paste your CBE receipt reference' : 'e.g. DET…'} required />
          </label>
          {error && <div className="form-error">{error}{fallbackUrl && <a className="text-link" href={fallbackUrl} target="_blank" rel="noreferrer">Open the official receipt page</a>}</div>}
          <button className="primary-button full-button" disabled={!order || loading || !reference.trim()}>
            {loading ? 'Checking with the provider…' : 'Verify payment and place order'}
          </button>
        </form>
        <p className="small-print">Never submit a receipt before completing the transfer. Each transaction can be used only once.</p>
        <a className="text-link" href={`https://t.me/${shop.telegramUsername}`} target="_blank" rel="noreferrer">Need help? Message @{shop.telegramUsername}</a>
      </section>
    </main>
  );
}

export function Success({ shop }) {
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('order');
  const [order, setOrder] = useState(null);
  const [message, setMessage] = useState('Checking your order…');

  async function check() {
    try {
      let current = await api(`/api/orders/${orderId}`);
      if (current.paymentProvider === 'chapa' && !['paid', 'notified'].includes(current.status)) {
        await api(`/api/orders/${orderId}/verify-payment`, { method: 'POST' }).catch(() => null);
        current = await api(`/api/orders/${orderId}`);
      }
      setOrder(current);
      setMessage(['paid', 'notified'].includes(current.status)
        ? 'Your payment is confirmed and your order has been sent to the print shop.'
        : 'Your order is saved. Payment confirmation may take a moment; refresh this page to check again.');
    } catch (error) {
      setMessage(error.message);
    }
  }

  useEffect(() => { if (orderId) check(); }, [orderId]);

  return (
    <main className="payment-page">
      <section className="payment-card success-card">
        <div className="success-mark">✓</div>
        <span className="eyebrow">Order received</span>
        <h1>Thank you{order?.details?.customer?.name ? `, ${order.details.customer.name.split(' ')[0]}` : ''}.</h1>
        <p>{message}</p>
        {order && (
          <div className="order-receipt">
            <div><span>Order number</span><strong>{order.id}</strong></div>
            <div><span>Total</span><strong>{order.total} {order.currency}</strong></div>
            <div><span>Status</span><strong>{order.status.replaceAll('_', ' ')}</strong></div>
          </div>
        )}
        <p className="small-print">Keep your order number for collection or delivery updates. The shop will contact you using the details you provided.</p>
        <a className="primary-button full-button" href={`https://t.me/${shop.telegramUsername}`} target="_blank" rel="noreferrer">Message @{shop.telegramUsername}</a>
        <a className="text-link" href="/">Start another order</a>
        <button className="secondary-button" onClick={check}>Refresh status</button>
      </section>
    </main>
  );
}
