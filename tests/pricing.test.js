import { describe, expect, it } from 'vitest';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import { calculatePrice } from '../shared/pricing.js';

function orderWith(patch = {}) {
  return {
    files: [{
      id: 'one', name: 'plan.pdf', size: 10000, type: 'application/pdf', pages: 10,
      copies: 2, paperId: 'a4-plain', colorMode: 'bw', duplex: false, extras: [],
    }],
    customer: { name: 'A Customer', phone: '+251911111111' },
    deliveryId: 'pickup', address: '', notes: '', ...patch,
  };
}

describe('price calculation', () => {
  it('calculates pages, copies, duplex discount, binding, and delivery', () => {
    const order = orderWith({ deliveryId: 'addis' });
    order.files[0].duplex = true;
    order.files[0].extras = ['spiral'];
    const quote = calculatePrice(order, shop, pricing);
    expect(quote.printSubtotal).toBe(90);
    expect(quote.extrasSubtotal).toBe(120);
    expect(quote.deliveryPrice).toBe(200);
    expect(quote.total).toBe(410);
  });

  it('uses physical sheets for sheet-based finishing', () => {
    const order = orderWith();
    order.files[0].pages = 3;
    order.files[0].copies = 2;
    order.files[0].duplex = true;
    order.files[0].extras = ['lamination'];
    const quote = calculatePrice(order, shop, pricing);
    expect(quote.extrasSubtotal).toBe(160);
  });

  it('applies the minimum print order before delivery', () => {
    const order = orderWith({ deliveryId: 'addis' });
    order.files[0].pages = 1;
    order.files[0].copies = 1;
    const quote = calculatePrice(order, shop, pricing);
    expect(quote.minimumCharge).toBe(45);
    expect(quote.total).toBe(250);
  });
});
