export function validateOrder(order, shop, pricing) {
  const errors = [];
  if (!order || typeof order !== 'object') return ['Invalid order'];
  if (!Array.isArray(order.files) || order.files.length === 0) errors.push('Add at least one file');
  if (order.files && order.files.length > (shop.maxFiles || 8)) errors.push('Too many files');
  // basic checks; full validation runs on the worker
  return errors;
}
