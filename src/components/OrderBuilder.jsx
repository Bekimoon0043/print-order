import React, { useMemo, useRef, useState } from 'react';
import { calculatePrice, formatMoney } from '../../shared/pricing.js';
import { validateOrder } from '../../shared/validation.js';
import { isAllowedFile, normalizeFileType } from '../../shared/files.js';
import FileCard from './FileCard.jsx';
import PriceSummary from './PriceSummary.jsx';

async function api(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'The request could not be completed');
  return data;
}

function uploadWithProgress(upload, file, onProgress) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open(upload.method, upload.url);
    Object.entries(upload.headers || {}).forEach(([key, value]) => request.setRequestHeader(key, value));
    request.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round(event.loaded / event.total * 100));
    });
    request.addEventListener('load', () => {
      if (request.status >= 200 && request.status < 300) {
        onProgress(100);
        resolve();
      } else {
        let message = `Upload failed for ${file.name}`;
        try { message = JSON.parse(request.responseText).error || message; } catch { /* Keep the upload error. */ }
        reject(new Error(message));
      }
    });
    request.addEventListener('error', () => reject(new Error(`Network error while uploading ${file.name}`)));
    request.send(file.file);
  });
}

async function pdfPages(file) {
  const pdfjs = await import('pdfjs-dist');
  const workerUrl = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl.default;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const document = await task.promise;
    const pages = document.numPages;
    await document.destroy();
    return pages;
  } finally {
    task.destroy();
  }
}

export default function OrderBuilder({ config }) {
  const { shop, pricing, paymentProvider, demoMode } = config;
  const [files, setFiles] = useState([]);
  const [customer, setCustomer] = useState({ name: '', phone: '', email: '' });
  const [deliveryId, setDeliveryId] = useState('pickup');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [checkoutState, setCheckoutState] = useState('idle');
  const [uploadProgress, setUploadProgress] = useState({});
  const inputRef = useRef(null);

  const order = useMemo(() => ({
    files: files.map(({ file, ...metadata }) => metadata),
    customer,
    deliveryId,
    address,
    notes,
  }), [files, customer, deliveryId, address, notes]);
  const quote = useMemo(() => calculatePrice(order, shop, pricing), [order, shop, pricing]);

  function updateFile(id, patch) {
    setFiles((current) => current.map((file) => file.id === id ? { ...file, ...patch } : file));
  }

  async function addFiles(fileList) {
    const selected = Array.from(fileList || []);
    if (!selected.length) return;
    const nextErrors = [];
    if (files.length + selected.length > shop.maxFiles) {
      setErrors([`You can add up to ${shop.maxFiles} files in one order.`]);
      return;
    }
    setProcessingFiles(true);
    setErrors([]);
    const added = [];

    for (const file of selected) {
      if (!isAllowedFile(file.name, file.type, shop)) {
        nextErrors.push(`${file.name}: choose a PDF, JPG, PNG, WebP, TIFF, DWG, DXF, DWT, DWS, or DWF file.`);
        continue;
      }
      if (!file.size || file.size > shop.maxFileMB * 1024 * 1024) {
        nextErrors.push(`${file.name}: files must be smaller than ${shop.maxFileMB} MB.`);
        continue;
      }
      try {
        const type = normalizeFileType(file.name, file.type);
        const pages = type === 'application/pdf' ? await pdfPages(file) : 1;
        if (pages > shop.maxPages) {
          nextErrors.push(`${file.name}: the maximum is ${shop.maxPages} pages per file.`);
          continue;
        }
        added.push({
          id: crypto.randomUUID(),
          file,
          name: file.name,
          size: file.size,
          type,
          pages,
          copies: 1,
          paperId: 'a4-plain',
          colorMode: 'bw',
          duplex: false,
          extras: [],
        });
      } catch {
        nextErrors.push(`${file.name}: the PDF could not be read. It may be damaged or password-protected.`);
      }
    }
    setFiles((current) => [...current, ...added]);
    if (nextErrors.length) setErrors(nextErrors);
    setProcessingFiles(false);
    if (inputRef.current) inputRef.current.value = '';
  }

  async function submitOrder(event) {
    event.preventDefault();
    const validationErrors = validateOrder(order, shop, pricing);
    setErrors(validationErrors);
    if (validationErrors.length) {
      document.getElementById('order')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    setCheckoutState('creating');
    setUploadProgress({});
    try {
      const created = await api('/api/orders', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(order),
      });
      setCheckoutState('uploading');
      for (const upload of created.uploads) {
        const file = files.find((item) => item.id === upload.fileId);
        await uploadWithProgress(upload, file, (progress) => {
          setUploadProgress((current) => ({ ...current, [upload.fileId]: progress }));
        });
      }
      setCheckoutState('payment');
      const ready = await api(`/api/orders/${created.order.id}/ready`, { method: 'POST' });
      window.location.assign(ready.payUrl);
    } catch (error) {
      setErrors([error.message]);
      setCheckoutState('idle');
    }
  }

  const busy = checkoutState !== 'idle';
  const buttonLabel = checkoutState === 'creating' ? 'Creating your order…'
    : checkoutState === 'uploading' ? 'Uploading files…'
      : checkoutState === 'payment' ? 'Opening secure checkout…'
        : paymentProvider === 'mock' ? 'Continue to test payment'
          : paymentProvider === 'cheki' ? 'Continue to bank payment' : 'Continue to secure payment';

  return (
    <section className="order-section" id="order">
      <div className="section-heading">
        <div>
          <span className="eyebrow">Build your print order</span>
          <h2>Let’s get your files ready.</h2>
        </div>
        <p>No account needed. Your price updates as you choose.</p>
      </div>

      {demoMode && <div className="demo-banner"><strong>Demo storage</strong> Orders are held temporarily on the server; payment receipts are still checked securely.</div>}
      {errors.length > 0 && (
        <div className="form-error" role="alert">
          <strong>Please check the following:</strong>
          <ul>{errors.map((error) => <li key={error}>{error}</li>)}</ul>
        </div>
      )}

      <form onSubmit={submitOrder}>
        <div className="order-layout">
          <div className="order-main">
            <section className="builder-card upload-section">
              <div className="card-step-heading"><span>1</span><div><h3>Add your files</h3><p>We’ll count PDF pages automatically.</p></div></div>
              <div
                className={`drop-zone ${dragging ? 'dragging' : ''}`}
                onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => { event.preventDefault(); setDragging(false); addFiles(event.dataTransfer.files); }}
              >
                <input ref={inputRef} type="file" multiple accept=".pdf,.jpg,.jpeg,.png,.webp,.tif,.tiff,.dwg,.dxf,.dwt,.dws,.dwf" onChange={(event) => addFiles(event.target.files)} />
                <div className="upload-icon">↑</div>
                <h4>{processingFiles ? 'Reading your files…' : 'Drop files here, or browse'}</h4>
                <p>PDF, JPG, PNG, WebP, TIFF, DWG, DXF, DWT, DWS, DWF · up to {shop.maxFileMB} MB each · {shop.maxFiles} files maximum</p>
                <button type="button" className="secondary-button" disabled={processingFiles} onClick={() => inputRef.current?.click()}>Choose files</button>
              </div>
            </section>

            {files.length > 0 && (
              <section className="files-section">
                <div className="card-step-heading"><span>2</span><div><h3>Choose your print options</h3><p>Set each file exactly how you want it.</p></div></div>
                <div className="file-list">
                  {files.map((file, index) => (
                    <div key={file.id} className="file-with-progress">
                      <FileCard file={file} index={index} pricing={pricing} onChange={updateFile} onRemove={(id) => setFiles((current) => current.filter((item) => item.id !== id))} />
                      {busy && uploadProgress[file.id] != null && <div className="upload-progress"><i style={{ width: `${uploadProgress[file.id]}%` }} /><span>{uploadProgress[file.id]}%</span></div>}
                    </div>
                  ))}
                </div>
                <button className="add-another" type="button" onClick={() => inputRef.current?.click()} disabled={files.length >= shop.maxFiles}>+ Add another file</button>
              </section>
            )}

            <section className="builder-card details-section">
              <div className="card-step-heading"><span>{files.length ? '3' : '2'}</span><div><h3>Contact & delivery</h3><p>We’ll use these details to confirm and fulfil your order.</p></div></div>
              <div className="details-grid">
                <label className="field"><span>Full name *</span><input autoComplete="name" value={customer.name} onChange={(event) => setCustomer({ ...customer, name: event.target.value })} placeholder="Your full name" /></label>
                <label className="field"><span>Phone number *</span><input autoComplete="tel" type="tel" value={customer.phone} onChange={(event) => setCustomer({ ...customer, phone: event.target.value })} placeholder="+251 9…" /></label>
                <label className="field full-field"><span>Email <small>Optional</small></span><input autoComplete="email" type="email" value={customer.email} onChange={(event) => setCustomer({ ...customer, email: event.target.value })} placeholder="you@example.com" /></label>
              </div>

              <fieldset className="delivery-options">
                <legend>How would you like to receive it?</legend>
                {pricing.delivery.map((delivery) => (
                  <label className={`delivery-option ${deliveryId === delivery.id ? 'selected' : ''}`} key={delivery.id}>
                    <input type="radio" name="delivery" value={delivery.id} checked={deliveryId === delivery.id} onChange={() => setDeliveryId(delivery.id)} />
                    <span className="radio-dot" />
                    <span><strong>{delivery.label.en}</strong><small>{delivery.id === 'pickup' ? shop.pickupAddress.en : 'We’ll confirm the timing with you'}</small></span>
                    <b>{delivery.price ? `+${formatMoney(delivery.price, pricing.currency)}` : 'Free'}</b>
                  </label>
                ))}
              </fieldset>
              {deliveryId !== 'pickup' && <label className="field full-field address-field"><span>Delivery address *</span><textarea value={address} onChange={(event) => setAddress(event.target.value)} placeholder="City, area, landmark, and any helpful directions" rows="3" /></label>}
              <label className="field full-field notes-field"><span>Order notes <small>Optional</small></span><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Anything else we should know about your print job?" rows="3" maxLength="1000" /></label>
            </section>
          </div>

          <div className="summary-column">
            <PriceSummary quote={quote} filesCount={files.length} paymentProvider={paymentProvider} />
            <button className="primary-button checkout-button" type="submit" disabled={busy || processingFiles || !files.length}>
              <span>{buttonLabel}</span><b>→</b>
            </button>
            <p className="checkout-note">By continuing, you confirm that you have the right to print these files.</p>
            <a className="summary-help" href={`https://t.me/${shop.telegramUsername}`} target="_blank" rel="noreferrer"><span>?</span> Need help? Message @{shop.telegramUsername}</a>
          </div>
        </div>
      </form>
    </section>
  );
}
