import { getDemoState, bytesToBase64 } from './demo-store.js';
import { getStoredFile, createSignedDownload } from './storage.js';
import { formatMoney } from '../shared/pricing.js';

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;');

export function orderMessage(order, shop, pricing) {
  const details = order.details;
  const delivery = pricing.delivery.find((item) => item.id === details.deliveryId);
  const fileLines = order.files.map((file) => {
    const paper = pricing.papers.find((item) => item.id === file.paperId);
    const extras = (file.extras || [])
      .map((id) => pricing.extras.find((item) => item.id === id)?.label.en)
      .filter(Boolean)
      .join(', ');
    return `• ${escapeHtml(file.name)} — ${file.pages} pages, ${file.copies} copies, ${escapeHtml(paper?.label.en)}, ${file.colorMode === 'color' ? 'Color' : 'B&W'}${file.duplex ? ', double-sided' : ''}${extras ? `, ${escapeHtml(extras)}` : ''}`;
  });
  return [
    `<b>${order.payment_provider === 'mock' ? 'TEST PAYMENT · ' : ''}New print order</b>`,
    `<b>${escapeHtml(order.id)}</b>`,
    `Total: <b>${formatMoney(order.total, order.currency)}</b>`,
    order.payment_receipt ? `Payment: <b>${escapeHtml(order.payment_receipt.bank === 'cbe' ? 'CBE' : 'Telebirr')}</b>` : null,
    order.payment_receipt ? `Receipt: <b>${escapeHtml(order.payment_receipt.reference)}</b>` : null,
    order.payment_receipt?.senderName ? `Payer: ${escapeHtml(order.payment_receipt.senderName)}` : null,
    '',
    `<b>Customer</b>`,
    escapeHtml(details.customer.name),
    escapeHtml(details.customer.phone),
    details.customer.email ? escapeHtml(details.customer.email) : null,
    '',
    `<b>${escapeHtml(delivery?.label.en || details.deliveryId)}</b>`,
    details.address ? escapeHtml(details.address) : escapeHtml(shop.pickupAddress.en),
    details.notes ? `\n<b>Notes</b>\n${escapeHtml(details.notes)}` : null,
    '',
    '<b>Files</b>',
    ...fileLines,
  ].filter((line) => line !== null).join('\n');
}

async function telegramRequest(env, method, body) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) {
    throw new Error('Telegram is not configured. Add TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID.');
  }
  const isForm = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: isForm ? undefined : { 'content-type': 'application/json' },
    body: isForm ? body : JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.ok) throw new Error(result.description || `Telegram ${method} failed`);
  return result.result;
}

async function deliverAttachments(order, env) {
  for (const file of order.files) {
    if (!file.storagePath) continue;
    try {
      const blob = env.DEMO_MODE === 'true'
        ? (() => {
          const stored = getDemoState().files.get(file.storagePath);
          if (!stored) throw new Error(`Demo file is missing: ${file.name}`);
          return new Blob([stored.bytes], { type: stored.type });
        })()
        : await (await getStoredFile(env, file.storagePath)).blob();
      const form = new FormData();
      form.append('chat_id', env.TELEGRAM_CHAT_ID);
      form.append('caption', `${order.id} · ${file.name}`);
      form.append('document', blob, file.name);
      await telegramRequest(env, 'sendDocument', form);
    } catch (error) {
      if (env.DEMO_MODE === 'true') throw error;
      const downloadUrl = await createSignedDownload(env, file.storagePath);
      await telegramRequest(env, 'sendMessage', {
        chat_id: env.TELEGRAM_CHAT_ID,
        parse_mode: 'HTML',
        text: `Attachment upload failed for <b>${escapeHtml(file.name)}</b>. <a href="${escapeHtml(downloadUrl)}">Download file</a> (link expires in 7 days).`,
      });
    }
  }
}

export async function notifyOrder(order, env, shop, pricing) {
  const message = orderMessage(order, shop, pricing);
  if (env.DEMO_MODE === 'true' && env.DEMO_TELEGRAM_LIVE !== 'true') {
    const state = getDemoState();
    if (state.failNextNotification) {
      state.failNextNotification = false;
      throw new Error('Simulated Telegram failure');
    }
    const files = order.files.map((file) => {
      const stored = state.files.get(file.storagePath);
      return stored ? {
        name: file.name,
        type: stored.type,
        data: bytesToBase64(stored.bytes),
      } : null;
    }).filter(Boolean);
    state.events.push({ id: ++state.eventId, orderId: order.id, message, files });
    return;
  }
  await telegramRequest(env, 'sendMessage', {
    chat_id: env.TELEGRAM_CHAT_ID,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    text: message,
  });
  await deliverAttachments(order, env);
}
