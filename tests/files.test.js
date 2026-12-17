import { describe, expect, it } from 'vitest';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import { isAllowedFile, isAutoCadFile, normalizeFileType } from '../shared/files.js';
import { validateOrder } from '../shared/validation.js';

const cases = [
  ['drawing.dwg', '', 'application/acad'],
  ['drawing.dwg', 'application/x-dwg', 'application/acad'],
  ['drawing.dxf', 'application/octet-stream', 'application/dxf'],
  ['template.dwt', 'application/x-dwt', 'application/dwt'],
  ['standards.dws', 'application/x-dws', 'application/dws'],
  ['sheet.dwf', 'application/x-dwf', 'application/dwf'],
];

describe('AutoCAD upload support', () => {
  it.each(cases)('accepts %s with MIME %s', (name, mime, expected) => {
    expect(normalizeFileType(name, mime)).toBe(expected);
    expect(isAllowedFile(name, mime)).toBe(true);
    expect(isAutoCadFile(name)).toBe(true);
  });

  it('validates a DWG order with a declared sheet count', () => {
    const order = {
      files: [{ id: 'cad', name: 'floor-plan.dwg', size: 500000, type: 'application/acad', pages: 4, copies: 2, paperId: 'a1-plot', colorMode: 'bw', duplex: false, extras: ['folding'] }],
      customer: { name: 'CAD Customer', phone: '+251911111111', email: '' },
      deliveryId: 'pickup', address: '', notes: '',
    };
    expect(validateOrder(order, shop, pricing)).toEqual([]);
  });
});
