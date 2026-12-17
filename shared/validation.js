import { isAllowedFile } from './files.js';

const text = (value, max = 200) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;

export function validateOrder(order, shop, pricing) {
  const errors = [];
  if (!order || typeof order !== 'object') return ['Invalid order'];
  if (!Array.isArray(order.files) || order.files.length === 0) {
    errors.push('Add at least one file');
    return errors;
  }
  if (order.files.length > shop.maxFiles) errors.push(`You can upload up to ${shop.maxFiles} files`);

  const fileIds = new Set();
  for (const [index, file] of order.files.entries()) {
    const label = file?.name || `File ${index + 1}`;
    if (!file || typeof file !== 'object') {
      errors.push(`File ${index + 1} is invalid`);
      continue;
    }
    if (!text(file.name, 180)) errors.push(`${label}: enter a valid file name`);
    if (!file.id || fileIds.has(file.id)) errors.push(`${label}: file identifier is missing or duplicated`);
    fileIds.add(file.id);
    if (!Number.isFinite(file.size) || file.size <= 0 || file.size > shop.maxFileMB * 1024 * 1024) {
      errors.push(`${label}: file must be smaller than ${shop.maxFileMB} MB`);
    }
    if (!isAllowedFile(file.name, file.type, shop)) errors.push(`${label}: use PDF, JPG, PNG, WebP, TIFF, DWG, DXF, DWT, DWS, or DWF`);
    if (!Number.isInteger(file.pages) || file.pages < 1 || file.pages > shop.maxPages) {
      errors.push(`${label}: page count must be between 1 and ${shop.maxPages}`);
    }
    if (!Number.isInteger(file.copies) || file.copies < 1 || file.copies > shop.maxCopies) {
      errors.push(`${label}: copies must be between 1 and ${shop.maxCopies}`);
    }

    const paper = pricing.papers.find((item) => item.id === file.paperId);
    if (!paper) {
      errors.push(`${label}: choose a valid paper`);
      continue;
    }
    if (!['bw', 'color'].includes(file.colorMode) || paper[file.colorMode] == null) {
      errors.push(`${label}: the selected print mode is unavailable for this paper`);
    }
    if (file.duplex && !paper.duplex) errors.push(`${label}: double-sided printing is unavailable`);
    if (!Array.isArray(file.extras)) {
      errors.push(`${label}: finishing options are invalid`);
      continue;
    }

    const selectedGroups = new Set();
    for (const extraId of file.extras) {
      const extra = pricing.extras.find((item) => item.id === extraId);
      if (!extra || extra.prices[paper.size] == null) {
        errors.push(`${label}: ${extraId} is unavailable for ${paper.size}`);
      } else if (extra.group) {
        if (selectedGroups.has(extra.group)) errors.push(`${label}: choose only one ${extra.group} option`);
        selectedGroups.add(extra.group);
      }
    }
  }

  if (!text(order.customer?.name, 100)) errors.push('Enter your full name');
  if (!text(order.customer?.phone, 24) || !/^\+?[0-9\s().-]{7,23}$/.test(order.customer.phone.trim())) {
    errors.push('Enter a valid phone number');
  }
  if (order.customer?.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(order.customer.email)) {
    errors.push('Enter a valid email address');
  }
  if (!pricing.delivery.some((item) => item.id === order.deliveryId)) errors.push('Choose a delivery method');
  if (order.deliveryId !== 'pickup' && !text(order.address, 300)) errors.push('Enter the delivery address');
  if (order.address && order.address.length > 300) errors.push('Delivery address is too long');
  if (order.notes && order.notes.length > 1000) errors.push('Order notes must be under 1,000 characters');

  return errors;
}
