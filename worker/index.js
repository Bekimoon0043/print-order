import { getConfig } from './config.js';
import { validateOrder } from '../shared/validation.js';
import { calculatePrice } from '../shared/pricing.js';
import {
  HttpError,
  createOrder,
  getPublicOrder,
  assertPaymentRefUnused,
  uploadDemoFile,
  readyOrder,
  markOrderPaid,
  runScheduled,
} from './orders.js';
import { handleWebhook, verifyPayment, verifyReceipt, providerName } from './payments/index.js';
import { uploadStoredFile, downloadStoredFile } from './storage.js';
import { handleAdminRequest } from './admin.js';

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  },
});

function routeMatch(pathname, pattern) {
  return pathname.match(pattern);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('Not found', { status: 404 });

    try {
      const adminResponse = await handleAdminRequest(request, env, url);
      if (adminResponse) return adminResponse;

      const { shop, pricing, payments: paymentConfig } = await getConfig(env);

      if (url.pathname === '/api/health' && request.method === 'GET') {
        return json({
          ok: true,
          paymentProvider: providerName(env),
          storageConfigured: env.STORAGE_MODE === 'filesystem' || Boolean(env.SUPABASE_URL && env.SUPABASE_SECRET_KEY),
          telegramConfigured: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID),
        });
      }

      if (url.pathname === '/api/config' && request.method === 'GET') {
        return json({
          shop,
          pricing,
          paymentProvider: providerName(env),
          demoMode: env.DEMO_MODE === 'true',
          paymentMethods: providerName(env) === 'cheki' ? paymentConfig : null,
        });
      }

      if (url.pathname === '/api/quote' && request.method === 'POST') {
        const order = await request.json();
        const errors = validateOrder(order, shop, pricing);
        if (errors.length) throw new HttpError(400, errors.join('. '));
        return json(calculatePrice(order, shop, pricing));
      }

      if (url.pathname === '/api/orders' && request.method === 'POST') {
        return json(await createOrder(request, env, shop, pricing), 201);
      }

      let match = routeMatch(url.pathname, /^\/api\/orders\/([0-9a-f-]+)$/i);
      if (match && request.method === 'GET') return json(await getPublicOrder(env, match[1]));

      match = routeMatch(url.pathname, /^\/api\/orders\/([0-9a-f-]+)\/ready$/i);
      if (match && request.method === 'POST') return json(await readyOrder(env, match[1], url.origin));

      match = routeMatch(url.pathname, /^\/api\/orders\/([0-9a-f-]+)\/verify-payment$/i);
      if (match && request.method === 'POST') {
        if (env.PAYMENT_PROVIDER !== 'chapa') throw new HttpError(404, 'Not found');
        const order = await getPublicOrder(env, match[1]);
        const verification = await verifyPayment(order, env);
        return json(await markOrderPaid(env, match[1], shop, pricing, verification.providerRef));
      }

      match = routeMatch(url.pathname, /^\/api\/orders\/([0-9a-f-]+)\/verify-receipt$/i);
      if (match && request.method === 'POST') {
        const order = await getPublicOrder(env, match[1]);
        if (['paid', 'notified'].includes(order.status)) return json(order);
        if (!['awaiting_payment', 'payment_failed'].includes(order.status)) {
          throw new HttpError(409, 'This order is not ready for payment verification');
        }
        const verification = await verifyReceipt(order, await request.json(), env, paymentConfig);
        await assertPaymentRefUnused(env, verification.providerRef, order.id);
        const paid = await markOrderPaid(env, match[1], shop, pricing, verification.providerRef, verification.receipt);
        return json({ ...paid, receipt: verification.receipt });
      }

      if (url.pathname === '/api/payments/mock/complete' && request.method === 'POST') {
        if (providerName(env) !== 'mock') throw new HttpError(404, 'Not found');
        const { orderId } = await request.json();
        return json(await markOrderPaid(env, orderId, shop, pricing));
      }

      if (url.pathname === '/api/webhooks/chapa' && request.method === 'POST') {
        const response = await handleWebhook(request, env);
        if (!response.ok) return response;
        const { orderId } = await response.json();
        if (orderId) {
          const order = await getPublicOrder(env, orderId);
          const verification = await verifyPayment(order, env);
          await markOrderPaid(env, orderId, shop, pricing, verification.providerRef);
        }
        return json({ ok: true });
      }

      match = routeMatch(url.pathname, /^\/api\/storage\/upload\/(.+)$/);
      if (match && request.method === 'PUT') {
        if (env.STORAGE_MODE !== 'filesystem') throw new HttpError(404, 'Not found');
        const storagePath = match[1].split('/').map(decodeURIComponent).join('/');
        return json(await uploadStoredFile(env, storagePath, url.searchParams.get('token'), request));
      }

      match = routeMatch(url.pathname, /^\/api\/storage\/download\/(.+)$/);
      if (match && request.method === 'GET') {
        if (env.STORAGE_MODE !== 'filesystem') throw new HttpError(404, 'Not found');
        const storagePath = match[1].split('/').map(decodeURIComponent).join('/');
        return await downloadStoredFile(env, storagePath, url.searchParams.get('token'));
      }

      match = routeMatch(url.pathname, /^\/api\/demo\/upload\/([0-9a-f-]+)\/([^/]+)$/i);
      if (match && request.method === 'PUT') {
        return json(await uploadDemoFile(request, env, match[1], decodeURIComponent(match[2]), url.searchParams.get('token')));
      }

      return json({ error: 'Not found' }, 404);
    } catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 500;
      if (status === 500) console.error(error);
      const adminRequest = url.pathname.startsWith('/api/admin/');
      return json({
        error: status === 500 && !adminRequest ? 'The order could not be processed. Please try again or contact the shop.' : error.message,
        ...(error.fallbackUrl ? { fallbackUrl: error.fallbackUrl } : {}),
      }, status);
    }
  },

  async scheduled(event, env, ctx) {
    const { shop, pricing } = await getConfig(env);
    ctx.waitUntil(runScheduled(env, shop, pricing));
  },
};
