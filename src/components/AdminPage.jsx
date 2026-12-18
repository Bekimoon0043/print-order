import React, { useEffect, useState } from 'react';
import { formatMoney } from '../../shared/pricing.js';

async function api(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed'), { status: response.status });
  return data;
}

function Field({ label, value, onChange, type = 'text', ...props }) {
  return <label className="field"><span>{label}</span><input type={type} value={value ?? ''} onChange={(event) => onChange(event.target.value)} {...props} /></label>;
}

function NumberField({ label, value, onChange, ...props }) {
  return <Field label={label} type="number" value={value} onChange={(next) => onChange(next === '' ? null : Number(next))} {...props} />;
}

function PaperEditor({ paper, onChange, onRemove }) {
  return <div className="admin-item-card">
    <button className="admin-remove" type="button" onClick={onRemove}>Remove</button>
    <div className="admin-editor-grid">
      <Field label="ID" value={paper.id} onChange={(id) => onChange({ id })} />
      <Field label="Label" value={paper.label.en} onChange={(label) => onChange({ label: { en: label } })} />
      <Field label="Group" value={paper.group.en} onChange={(group) => onChange({ group: { en: group } })} />
      <label className="field"><span>Size</span><select value={paper.size} onChange={(event) => onChange({ size: event.target.value })}>{['A0', 'A1', 'A2', 'A3', 'A4'].map((size) => <option key={size}>{size}</option>)}</select></label>
      <NumberField label="B&W / page" value={paper.bw} onChange={(bw) => onChange({ bw })} min="0" />
      <NumberField label="Color / page" value={paper.color} onChange={(color) => onChange({ color })} min="0" />
    </div>
    <label className="admin-check"><input type="checkbox" checked={paper.duplex} onChange={(event) => onChange({ duplex: event.target.checked })} /> Double-sided available</label>
    <small>Leave a price blank to disable that print mode.</small>
  </div>;
}

function ExtraEditor({ extra, onChange, onRemove }) {
  const prices = { A0: null, A1: null, A2: null, A3: null, A4: null, ...extra.prices };
  return <div className="admin-item-card">
    <button className="admin-remove" type="button" onClick={onRemove}>Remove</button>
    <div className="admin-editor-grid">
      <Field label="ID" value={extra.id} onChange={(id) => onChange({ id })} />
      <Field label="Label" value={extra.label.en} onChange={(label) => onChange({ label: { en: label } })} />
      <label className="field"><span>Charge per</span><select value={extra.per} onChange={(event) => onChange({ per: event.target.value })}><option value="copy">Copy</option><option value="sheet">Sheet</option></select></label>
      <Field label="Group (optional)" value={extra.group || ''} onChange={(group) => onChange({ group: group || undefined })} />
    </div>
    <div className="admin-price-grid">{Object.entries(prices).map(([size, price]) => <NumberField key={size} label={size} value={price} min="0" onChange={(next) => {
      const nextPrices = { ...extra.prices };
      if (next === null) delete nextPrices[size];
      else nextPrices[size] = next;
      onChange({ prices: nextPrices });
    }} />)}</div>
  </div>;
}

export default function AdminPage() {
  const [session, setSession] = useState('loading');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [tab, setTab] = useState('orders');
  const [config, setConfig] = useState(null);
  const [orders, setOrders] = useState([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [files, setFiles] = useState({});

  async function loadDashboard() {
    const [configData, orderData] = await Promise.all([api('/api/admin/config'), api('/api/admin/orders')]);
    setConfig(configData);
    setOrders(orderData);
    setSession('ready');
  }

  useEffect(() => {
    api('/api/admin/session').then(loadDashboard).catch(() => setSession('login'));
  }, []);

  async function login(event) {
    event.preventDefault();
    setLoginError('');
    try {
      await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ password }) });
      setPassword('');
      await loadDashboard();
    } catch (error) {
      setLoginError(error.message);
    }
  }

  function update(section, patch) {
    setConfig((current) => ({ ...current, [section]: { ...current[section], ...patch } }));
    setDirty(true);
  }

  function updateItem(section, index, patch) {
    setConfig((current) => ({
      ...current,
      [section]: current[section].map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    }));
    setDirty(true);
  }

  function removeItem(section, index) {
    setConfig((current) => ({ ...current, [section]: current[section].filter((_, itemIndex) => itemIndex !== index) }));
    setDirty(true);
  }

  function addItem(section, item) {
    setConfig((current) => ({ ...current, [section]: [...current[section], item] }));
    setDirty(true);
  }

  async function save() {
    setSaving(true);
    setMessage('');
    try {
      const saved = await api('/api/admin/config', { method: 'PUT', body: JSON.stringify(config) });
      setConfig(saved);
      setDirty(false);
      setMessage('Changes saved. Customer prices and payment checks are updated.');
    } catch (error) {
      setMessage(error.message);
    } finally {
      setSaving(false);
    }
  }

  async function loadFiles(orderId) {
    if (files[orderId]) {
      setFiles((current) => ({ ...current, [orderId]: null }));
      return;
    }
    const result = await api(`/api/admin/orders/${orderId}/files`);
    setFiles((current) => ({ ...current, [orderId]: result }));
  }

  if (session === 'loading') return <main className="admin-page"><div className="admin-loading">Loading admin area…</div></main>;
  if (session === 'login') return <main className="admin-login-page"><form className="admin-login-card" onSubmit={login}>
    <span className="eyebrow">Studio Print administration</span>
    <h1>Owner sign in</h1>
    <p>Manage orders, prices, products, and payment recipients.</p>
    <Field label="Admin password" type="password" value={password} onChange={setPassword} autoComplete="current-password" required />
    {loginError && <div className="form-error">{loginError}</div>}
    <button className="primary-button full-button" disabled={!password}>Sign in</button>
  </form></main>;
  if (!config) return null;

  const { shop, pricing, payments } = config;
  const id = (prefix) => `${prefix}-${Date.now().toString(36)}`;

  return <main className="admin-page">
    <div className="admin-title-row"><div><span className="eyebrow">Owner dashboard</span><h1>Manage your print shop</h1><p>Changes apply to new orders without another deployment.</p></div><button className="secondary-button" onClick={async () => { await api('/api/admin/logout', { method: 'POST' }); setSession('login'); }}>Sign out</button></div>
    <div className="admin-tabs"><button className={tab === 'orders' ? 'selected' : ''} onClick={() => setTab('orders')}>Orders <span>{orders.length}</span></button><button className={tab === 'pricing' ? 'selected' : ''} onClick={() => setTab('pricing')}>Products & pricing</button><button className={tab === 'shop' ? 'selected' : ''} onClick={() => setTab('shop')}>Shop & payments</button></div>
    {message && <div className="admin-message">{message}</div>}

    {tab === 'orders' && <section className="admin-panel">
      <div className="admin-section-title"><div><h2>Latest orders</h2><p>Review payment references and download customer files.</p></div><button className="secondary-button" onClick={async () => setOrders(await api('/api/admin/orders'))}>Refresh</button></div>
      <div className="admin-orders"><div className="admin-order-head"><span>Order</span><span>Customer</span><span>Payment</span><span>Total</span><span>Status</span><span>Files</span></div>
        {orders.map((order) => <div className="admin-order-wrap" key={order.id}><div className="admin-order-row">
          <span><strong>{order.id.slice(0, 8)}</strong><small>{new Date(order.created_at).toLocaleString()}</small></span>
          <span><strong>{order.details.customer.name}</strong><small>{order.details.customer.phone}</small></span>
          <span><strong>{order.payment_receipt?.reference || order.payment_ref || 'Pending'}</strong><small>{order.payment_receipt?.bank || order.payment_provider}</small></span>
          <strong>{formatMoney(order.total, order.currency)}</strong>
          <span className={`admin-status ${order.status}`}>{order.status.replaceAll('_', ' ')}</span>
          <button className="admin-file-button" onClick={() => loadFiles(order.id)}>{files[order.id] ? 'Hide' : 'View'} files</button>
        </div>{files[order.id] && <div className="admin-order-files">{files[order.id].map((file) => <a href={file.url || '#'} target="_blank" rel="noreferrer" key={file.id}>{file.name} ↗</a>)}</div>}</div>)}
        {!orders.length && <div className="admin-empty">No orders yet.</div>}
      </div>
    </section>}

    {tab === 'pricing' && <>
      <section className="admin-panel"><div className="admin-section-title"><div><h2>General pricing</h2><p>Currency and order-wide adjustments.</p></div></div><div className="admin-editor-grid three"><Field label="Currency" value={pricing.currency} onChange={(currency) => update('pricing', { currency: currency.toUpperCase().slice(0, 3) })} /><NumberField label="Minimum order" value={pricing.minimumOrder} min="0" onChange={(minimumOrder) => update('pricing', { minimumOrder })} /><NumberField label="Duplex discount %" value={pricing.duplexDiscountPercent} min="0" max="100" onChange={(duplexDiscountPercent) => update('pricing', { duplexDiscountPercent })} /></div></section>
      <section className="admin-panel"><div className="admin-section-title"><div><h2>Papers</h2><p>Add paper types, set page prices, and choose available sizes.</p></div><button className="secondary-button" onClick={() => addItem('papers', { id: id('paper'), label: { en: 'New paper' }, group: { en: 'Documents' }, size: 'A4', bw: 0, color: null, duplex: false })}>Add paper</button></div>{pricing.papers.map((paper, index) => <PaperEditor key={`${paper.id}-${index}`} paper={paper} onChange={(patch) => updateItem('papers', index, patch)} onRemove={() => removeItem('papers', index)} />)}</section>
      <section className="admin-panel"><div className="admin-section-title"><div><h2>Finishing options</h2><p>Binding, lamination, folding, and other add-ons.</p></div><button className="secondary-button" onClick={() => addItem('extras', { id: id('extra'), label: { en: 'New finishing option' }, per: 'copy', prices: { A4: 0 } })}>Add finishing</button></div>{pricing.extras.map((extra, index) => <ExtraEditor key={`${extra.id}-${index}`} extra={extra} onChange={(patch) => updateItem('extras', index, patch)} onRemove={() => removeItem('extras', index)} />)}</section>
      <section className="admin-panel"><div className="admin-section-title"><div><h2>Delivery</h2><p>Set pickup and delivery charges.</p></div><button className="secondary-button" onClick={() => addItem('delivery', { id: id('delivery'), label: { en: 'New delivery option' }, price: 0 })}>Add delivery</button></div>{pricing.delivery.map((delivery, index) => <div className="admin-item-card" key={`${delivery.id}-${index}`}><button className="admin-remove" type="button" disabled={['pickup', 'addis'].includes(delivery.id)} onClick={() => removeItem('delivery', index)}>Remove</button><div className="admin-editor-grid"><Field label="ID" value={delivery.id} onChange={(value) => updateItem('delivery', index, { id: value })} /><Field label="Label" value={delivery.label.en} onChange={(value) => updateItem('delivery', index, { label: { en: value } })} /><NumberField label="Price" value={delivery.price} min="0" onChange={(price) => updateItem('delivery', index, { price })} /></div></div>)}</section>
    </>}

    {tab === 'shop' && <>
      <section className="admin-panel"><div className="admin-section-title"><div><h2>Shop details</h2><p>Customer-facing identity and upload limits.</p></div></div><div className="admin-editor-grid"><Field label="Shop name" value={shop.name} onChange={(name) => update('shop', { name })} /><Field label="Pickup address" value={shop.pickupAddress.en} onChange={(address) => update('shop', { pickupAddress: { en: address } })} /><Field label="Telegram username" value={shop.telegramUsername} onChange={(telegramUsername) => update('shop', { telegramUsername })} /><Field label="Tagline" value={shop.tagline.en} onChange={(tagline) => update('shop', { tagline: { en: tagline } })} /><NumberField label="Maximum files" value={shop.maxFiles} min="1" onChange={(maxFiles) => update('shop', { maxFiles })} /><NumberField label="Maximum MB per file" value={shop.maxFileMB} min="1" onChange={(maxFileMB) => update('shop', { maxFileMB })} /><NumberField label="Maximum copies" value={shop.maxCopies} min="1" onChange={(maxCopies) => update('shop', { maxCopies })} /><NumberField label="Maximum pages" value={shop.maxPages} min="1" onChange={(maxPages) => update('shop', { maxPages })} /></div></section>
      {['cbe', 'telebirr'].map((bank) => <section className="admin-panel" key={bank}><div className="admin-section-title"><div><h2>{bank === 'cbe' ? 'CBE recipient' : 'Telebirr recipient'}</h2><p>Receipts must match both this name and account suffix.</p></div></div><div className="admin-editor-grid"><Field label="Payment label" value={payments[bank].label} onChange={(label) => update('payments', { [bank]: { ...payments[bank], label } })} /><Field label="Recipient name" value={payments[bank].receiverName} onChange={(receiverName) => update('payments', { [bank]: { ...payments[bank], receiverName } })} /><Field label={bank === 'cbe' ? 'Account number' : 'Telebirr number'} value={payments[bank].accountNumber} onChange={(accountNumber) => update('payments', { [bank]: { ...payments[bank], accountNumber: accountNumber.replace(/\D/g, '') } })} /></div></section>)}
    </>}

    {dirty && <div className="admin-savebar"><span>You have unsaved changes.</span><button className="primary-button" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save all changes'}</button></div>}
  </main>;
}
