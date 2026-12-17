const money = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export function calculatePrice(order, shop, pricing) {
  const lines = [];
  let printSubtotal = 0;
  let extrasSubtotal = 0;

  for (const file of order.files || []) {
    const paper = pricing.papers.find((item) => item.id === file.paperId);
    if (!paper) continue;

    const pages = Math.max(1, Math.floor(Number(file.pages) || 1));
    const copies = Math.max(1, Math.floor(Number(file.copies) || 1));
    const colorMode = file.colorMode === 'color' ? 'color' : 'bw';
    const rate = Number(paper[colorMode]) || 0;
    const base = money(pages * copies * rate);
    const duplex = Boolean(file.duplex && paper.duplex);
    const discount = duplex
      ? money(base * Number(pricing.duplexDiscountPercent || 0) / 100)
      : 0;

    lines.push({
      id: `print-${file.id || file.name}`,
      type: 'print',
      fileId: file.id,
      label: file.name || paper.label.en,
      description: `${pages} page${pages === 1 ? '' : 's'} × ${copies} cop${copies === 1 ? 'y' : 'ies'} × ${rate} ${pricing.currency}`,
      amount: base,
    });
    printSubtotal += base;

    if (discount > 0) {
      lines.push({
        id: `duplex-${file.id || file.name}`,
        type: 'discount',
        fileId: file.id,
        label: `Double-sided discount · ${file.name}`,
        description: `${pricing.duplexDiscountPercent}% off printing`,
        amount: -discount,
      });
      printSubtotal -= discount;
    }

    const sheets = duplex ? Math.ceil(pages / 2) : pages;
    for (const extraId of file.extras || []) {
      const extra = pricing.extras.find((item) => item.id === extraId);
      const unitPrice = extra?.prices?.[paper.size];
      if (!extra || unitPrice == null) continue;
      const units = extra.per === 'copy' ? copies : sheets * copies;
      const amount = money(units * Number(unitPrice));
      lines.push({
        id: `${extra.id}-${file.id || file.name}`,
        type: 'extra',
        fileId: file.id,
        label: `${extra.label.en} · ${file.name}`,
        description: `${units} × ${unitPrice} ${pricing.currency}`,
        amount,
      });
      extrasSubtotal += amount;
    }
  }

  const delivery = pricing.delivery.find((item) => item.id === order.deliveryId)
    || pricing.delivery[0];
  const deliveryPrice = money(Number(delivery?.price) || 0);
  const merchandiseTotal = money(printSubtotal + extrasSubtotal);
  const minimumCharge = money(Math.max(0, Number(shop.minimumOrder ?? pricing.minimumOrder) - merchandiseTotal));

  if (minimumCharge > 0) {
    lines.push({
      id: 'minimum-order',
      type: 'minimum',
      label: 'Minimum order adjustment',
      description: `Minimum print order is ${pricing.minimumOrder} ${pricing.currency}`,
      amount: minimumCharge,
    });
  }

  if (delivery) {
    lines.push({
      id: `delivery-${delivery.id}`,
      type: 'delivery',
      label: delivery.label.en,
      description: delivery.id === 'pickup' ? shop.pickupAddress.en : 'Delivery service',
      amount: deliveryPrice,
    });
  }

  return {
    lines,
    printSubtotal: money(printSubtotal),
    extrasSubtotal: money(extrasSubtotal),
    minimumCharge,
    deliveryPrice,
    total: money(merchandiseTotal + minimumCharge + deliveryPrice),
    currency: pricing.currency,
  };
}

export function formatMoney(value, currency = 'ETB') {
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: Number(value) % 1 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0)} ${currency}`;
}
