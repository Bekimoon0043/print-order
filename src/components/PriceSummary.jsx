import React from 'react';
import { formatMoney } from '../../shared/pricing.js';

export default function PriceSummary({ quote, filesCount, paymentProvider, compact = false }) {
  return (
    <aside className={`price-summary ${compact ? 'compact' : ''}`}>
      <div className="summary-heading">
        <div>
          <span className="eyebrow">Your order</span>
          <h2>Price summary</h2>
        </div>
        <span className="file-count">{filesCount} {filesCount === 1 ? 'file' : 'files'}</span>
      </div>

      {quote.lines.length === 0 ? (
        <div className="empty-summary">
          <span className="empty-summary-icon">↗</span>
          <p>Add a file to see a clear, line-by-line price.</p>
        </div>
      ) : (
        <div className="summary-lines">
          {quote.lines.map((line) => (
            <div className={`summary-line ${line.type === 'discount' ? 'discount' : ''}`} key={line.id}>
              <div>
                <span>{line.label}</span>
                {!compact && <small>{line.description}</small>}
              </div>
              <strong>{line.amount < 0 ? '−' : ''}{formatMoney(Math.abs(line.amount), quote.currency)}</strong>
            </div>
          ))}
        </div>
      )}

      <div className="summary-total">
        <span>Total</span>
        <strong>{formatMoney(quote.total, quote.currency)}</strong>
      </div>
      {paymentProvider === 'mock' && (
        <div className="test-payment-note">
          <span>TEST</span>
          <p>Demo checkout is active. No real money will be charged.</p>
        </div>
      )}
      <div className="summary-assurance">
        <span>✓ Server-verified pricing</span>
        <span>✓ Files removed after retention period</span>
      </div>
    </aside>
  );
}
