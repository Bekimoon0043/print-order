import defaultShop from '../config/shop.json' with { type: 'json' };
import defaultPricing from '../config/pricing.json' with { type: 'json' };
import defaultPayments from '../config/payments.json' with { type: 'json' };
import { validateConfig } from '../shared/config-validation.js';
import { rest } from './supabase.js';

let cache = { time: 0, config: null };
const defaults = () => ({ shop: defaultShop, pricing: defaultPricing, payments: defaultPayments });

export async function getConfig(env) {
  if (env.CONFIG_FROM_DB !== 'true') return defaults();
  if (cache.config && Date.now() - cache.time < 15000) return cache.config;
  const rows = await rest(env, 'app_config?select=key,value');
  const config = defaults();
  for (const row of rows) config[row.key] = row.value;
  cache = { time: Date.now(), config };
  return config;
}

export async function saveConfig(env, input) {
  const config = {
    shop: input.shop,
    pricing: input.pricing,
    payments: input.payments,
  };
  const errors = validateConfig(config);
  if (errors.length) throw Object.assign(new Error(errors.join('. ')), { status: 400 });
  const previous = await getConfig(env);
  const now = new Date().toISOString();
  const rows = Object.entries(config).map(([key, value]) => ({ key, value, updated_at: now }));
  await rest(env, 'app_config?on_conflict=key', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify(rows),
  });
  try {
    await rest(env, 'admin_audit', {
      method: 'POST',
      body: JSON.stringify({ action: 'config.updated', details: { previous, next: config } }),
    });
  } catch (error) {
    console.error('Admin audit write failed', error);
  }
  cache = { time: Date.now(), config };
  return config;
}

export function clearConfigCache() {
  cache = { time: 0, config: null };
}
