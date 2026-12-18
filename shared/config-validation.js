const SIZES = ['A0', 'A1', 'A2', 'A3', 'A4'];
const ID = /^[a-z0-9][a-z0-9-]{0,79}$/;

function validText(value, max = 120) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function validId(value) {
  return typeof value === 'string' && ID.test(value);
}

function validPrice(value, allowNull = false) {
  return (allowNull && value === null) || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1000000);
}

function duplicateIds(items) {
  const ids = items.map((item) => item.id);
  return new Set(ids).size !== ids.length;
}

export function validateConfig({ shop, pricing, payments }) {
  const errors = [];
  if (!validText(shop?.name, 100)) errors.push('Shop name is required');
  if (!validText(shop?.tagline?.en, 300)) errors.push('Shop tagline is required');
  if (!validText(shop?.pickupAddress?.en, 300)) errors.push('Pickup address is required');
  if (!/^[A-Za-z0-9_]{3,32}$/.test(shop?.telegramUsername || '')) errors.push('Telegram username is invalid');
  const limits = [
    ['maxFiles', 1, 50], ['maxFileMB', 1, 100], ['maxCopies', 1, 10000], ['maxPages', 1, 20000],
    ['unpaidRetentionHours', 1, 720], ['paidRetentionDays', 1, 365], ['maxPendingStorageMB', 1, 100000],
    ['ordersPerHourPerIp', 1, 1000],
  ];
  for (const [key, min, max] of limits) {
    if (!Number.isInteger(shop?.[key]) || shop[key] < min || shop[key] > max) errors.push(`${key} must be an integer from ${min} to ${max}`);
  }

  if (!/^[A-Z]{3}$/.test(pricing?.currency || '')) errors.push('Currency must be a three-letter code');
  if (!validPrice(pricing?.minimumOrder)) errors.push('Minimum order must be zero or greater');
  if (!validPrice(pricing?.duplexDiscountPercent) || pricing.duplexDiscountPercent > 100) errors.push('Duplex discount must be from 0 to 100');
  if (!Array.isArray(pricing?.papers) || pricing.papers.length < 1 || pricing.papers.length > 100) errors.push('Add between 1 and 100 papers');
  if (pricing?.papers && duplicateIds(pricing.papers)) errors.push('Paper IDs must be unique');
  for (const paper of pricing?.papers || []) {
    if (!validId(paper.id)) errors.push(`Invalid paper ID: ${paper.id || '(missing)'}`);
    if (!validText(paper.label?.en)) errors.push(`${paper.id}: paper label is required`);
    if (!validText(paper.group?.en)) errors.push(`${paper.id}: paper group is required`);
    if (!SIZES.includes(paper.size)) errors.push(`${paper.id}: unsupported paper size`);
    if (!validPrice(paper.bw, true) || !validPrice(paper.color, true)) errors.push(`${paper.id}: prices must be positive numbers or null`);
    if (paper.bw === null && paper.color === null) errors.push(`${paper.id}: enable black-and-white or color`);
    if (typeof paper.duplex !== 'boolean') errors.push(`${paper.id}: duplex must be true or false`);
  }

  if (!Array.isArray(pricing?.extras) || pricing.extras.length > 100) errors.push('Use no more than 100 finishing options');
  if (pricing?.extras && duplicateIds(pricing.extras)) errors.push('Finishing IDs must be unique');
  for (const extra of pricing?.extras || []) {
    if (!validId(extra.id)) errors.push(`Invalid finishing ID: ${extra.id || '(missing)'}`);
    if (!validText(extra.label?.en)) errors.push(`${extra.id}: finishing label is required`);
    if (!['copy', 'sheet'].includes(extra.per)) errors.push(`${extra.id}: price must be per copy or sheet`);
    const prices = Object.entries(extra.prices || {});
    if (!prices.length) errors.push(`${extra.id}: add at least one size price`);
    for (const [size, price] of prices) {
      if (!SIZES.includes(size) || !validPrice(price)) errors.push(`${extra.id}: invalid ${size} price`);
    }
  }

  if (!Array.isArray(pricing?.delivery) || pricing.delivery.length < 2 || duplicateIds(pricing.delivery)) errors.push('Delivery methods are required with unique IDs');
  const deliveryIds = (pricing?.delivery || []).map((item) => item.id);
  if (!deliveryIds.includes('pickup') || !deliveryIds.includes('addis')) errors.push('Keep pickup and addis delivery IDs');
  for (const delivery of pricing?.delivery || []) {
    if (!validId(delivery.id) || !validText(delivery.label?.en) || !validPrice(delivery.price)) errors.push(`Invalid delivery method: ${delivery.id || '(missing)'}`);
  }

  for (const bank of ['cbe', 'telebirr']) {
    if (!validText(payments?.[bank]?.receiverName, 100)) errors.push(`${bank}: recipient name is required`);
    if (!/^[0-9]{8,20}$/.test(payments?.[bank]?.accountNumber || '')) errors.push(`${bank}: account number must contain 8 to 20 digits`);
    if (!validText(payments?.[bank]?.label, 100)) errors.push(`${bank}: payment label is required`);
  }
  return errors;
}
