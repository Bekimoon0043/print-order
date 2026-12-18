import { describe, expect, it } from 'vitest';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import payments from '../config/payments.json';
import { validateConfig } from '../shared/config-validation.js';

const valid = () => structuredClone({ shop, pricing, payments });

describe('admin configuration validation', () => {
  it('accepts the default configuration', () => {
    expect(validateConfig(valid())).toEqual([]);
  });

  it('rejects duplicate paper IDs and negative prices', () => {
    const config = valid();
    config.pricing.papers.push({ ...config.pricing.papers[0], bw: -1 });
    expect(validateConfig(config).join(' ')).toMatch(/unique|positive/);
  });

  it('requires pickup and Addis delivery IDs', () => {
    const config = valid();
    config.pricing.delivery = config.pricing.delivery.filter((item) => item.id === 'regional');
    expect(validateConfig(config).join(' ')).toMatch(/pickup and addis/);
  });

  it('rejects invalid payment accounts and recipient names', () => {
    const config = valid();
    config.payments.cbe.accountNumber = 'abc';
    config.payments.telebirr.receiverName = '';
    expect(validateConfig(config).join(' ')).toMatch(/account number|recipient name/);
  });
});
