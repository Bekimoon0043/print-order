import { describe, expect, it } from 'vitest';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import { validateOrder } from '../shared/validation.js';

const validOrder = {
  files: [{
    id: 'one', name: 'plan.pdf', size: 10000, type: 'application/pdf', pages: 2,
    copies: 1, paperId: 'a4-plain', colorMode: 'bw', duplex: false, extras: [],
  }],
  customer: { name: 'A Customer', phone: '+251911111111', email: '' },
  deliveryId: 'pickup', address: '', notes: '',
};

describe('order validation', () => {
  it('accepts a valid order', () => {
    expect(validateOrder(validOrder, shop, pricing)).toEqual([]);
  });

  it('rejects unavailable color and duplex options', () => {
    const order = structuredClone(validOrder);
    order.files[0].paperId = 'a4-glossy';
    order.files[0].duplex = true;
    expect(validateOrder(order, shop, pricing).join(' ')).toMatch(/print mode|double-sided/);
  });

  it('rejects two binding choices in the same group', () => {
    const order = structuredClone(validOrder);
    order.files[0].extras = ['staple', 'spiral'];
    expect(validateOrder(order, shop, pricing).join(' ')).toMatch(/only one binding/);
  });

  it('requires an address for delivery', () => {
    const order = { ...validOrder, deliveryId: 'addis' };
    expect(validateOrder(order, shop, pricing)).toContain('Enter the delivery address');
  });

  it('rejects unsupported files and excessive copies', () => {
    const order = structuredClone(validOrder);
    order.files[0].name = 'script.svg';
    order.files[0].type = 'image/svg+xml';
    order.files[0].copies = shop.maxCopies + 1;
    const errors = validateOrder(order, shop, pricing).join(' ');
    expect(errors).toMatch(/use PDF/);
    expect(errors).toMatch(/copies/);
  });
});
