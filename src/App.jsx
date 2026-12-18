import React, { useEffect, useState } from 'react';
import shopConfig from '../config/shop.json';
import pricingConfig from '../config/pricing.json';
import paymentConfig from '../config/payments.json';
import OrderBuilder from './components/OrderBuilder.jsx';
import AdminPage from './components/AdminPage.jsx';
import { MockPay, ReceiptPay, Success } from './components/PaymentPages.jsx';

export default function App() {
  const [config, setConfig] = useState({ shop: shopConfig, pricing: pricingConfig, paymentProvider: 'mock', paymentMethods: paymentConfig, demoMode: false });
  const path = window.location.pathname;

  useEffect(() => {
    fetch('/api/config').then((response) => response.ok ? response.json() : null).then((data) => {
      if (data) setConfig(data);
    }).catch(() => null);
  }, []);

  const telegramUrl = `https://t.me/${config.shop.telegramUsername}`;

  return (
    <div className="app-shell">
      <header className="site-header">
        <a className="brand" href="/" aria-label={`${config.shop.name} home`}>
          <span className="brand-mark"><i /><i /><i /></span>
          <span>{config.shop.name}</span>
        </a>
        <nav>
          <a href="/#order">Order prints</a>
          <a href="/#how-it-works">How it works</a>
          <a href="/admin">Admin</a>
          <a className="telegram-link" href={telegramUrl} target="_blank" rel="noreferrer">
            <span>↗</span> @{config.shop.telegramUsername}
          </a>
        </nav>
      </header>

      {path === '/admin' ? <AdminPage /> : path === '/mock-pay' ? <MockPay shop={config.shop} /> : path === '/receipt-pay' ? <ReceiptPay shop={config.shop} payments={config.paymentMethods} /> : path === '/success' ? <Success shop={config.shop} /> : (
        <>
          <main>
            <section className="hero">
              <div className="hero-copy">
                <span className="eyebrow"><i /> Professional printing, made simple</span>
                <h1>Your ideas.<br /><em>Beautifully printed.</em></h1>
                <p>{config.shop.tagline.en} Upload, choose your finish, and pay in a few straightforward steps.</p>
                <div className="hero-actions">
                  <a className="primary-button" href="#order">Start your order <span>↗</span></a>
                  <a className="play-link" href="#how-it-works"><span>?</span> See how it works</a>
                </div>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="art-sheet sheet-back"><span>A2</span></div>
                <div className="art-sheet sheet-middle"><span>A1</span></div>
                <div className="art-sheet sheet-front">
                  <div className="art-grid" />
                  <div className="art-circle" />
                  <div className="art-line line-one" />
                  <div className="art-line line-two" />
                  <strong>MAKE IT<br />TANGIBLE.</strong>
                  <small>STUDIO PRINT · ADDIS ABABA</small>
                </div>
                <div className="art-note">Precision in every page <span>✦</span></div>
              </div>
            </section>

            <section className="trust-strip">
              <span><b>01</b> PDF, image & AutoCAD printing</span>
              <span><b>02</b> Clear, instant pricing</span>
              <span><b>03</b> Pickup or delivery</span>
              <span><b>04</b> Personal Telegram support</span>
            </section>

            <OrderBuilder config={config} />

            <section className="how-section" id="how-it-works">
              <div>
                <span className="eyebrow">The simple process</span>
                <h2>From your screen<br />to your hands.</h2>
                <p>Questions about a large or unusual job? Send us a message and we’ll help you choose the right setup.</p>
                <a className="secondary-button" href={telegramUrl} target="_blank" rel="noreferrer">Talk to @{config.shop.telegramUsername} ↗</a>
              </div>
              <ol className="steps-list">
                <li><span>01</span><div><h3>Upload your documents</h3><p>PDF, images, DWG, DXF, DWT, DWS, or DWF. PDF pages are counted automatically; enter sheet counts for AutoCAD files.</p></div></li>
                <li><span>02</span><div><h3>Make it yours</h3><p>Choose paper, color, copies, double-sided printing, binding, and more.</p></div></li>
                <li><span>03</span><div><h3>Pay and send</h3><p>Your price is checked securely, then your order and files go directly to the shop.</p></div></li>
                <li><span>04</span><div><h3>Collect or receive</h3><p>Pick up at the studio or add delivery details during checkout.</p></div></li>
              </ol>
            </section>
          </main>
        </>
      )}

      <footer className="site-footer">
        <a className="brand footer-brand" href="/"><span className="brand-mark"><i /><i /><i /></span><span>{config.shop.name}</span></a>
        <p>{config.shop.pickupAddress.en}</p>
        <a href={telegramUrl} target="_blank" rel="noreferrer">Telegram · @{config.shop.telegramUsername}</a>
        <small>© {new Date().getFullYear()} {config.shop.name}</small>
      </footer>
    </div>
  );
}
