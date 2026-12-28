import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import shop from '../config/shop.json';
import pricing from '../config/pricing.json';
import payments from '../config/payments.json';
import { clearConfigCache, getConfig, saveConfig } from '../worker/config.js';

const env = {
  CONFIG_FROM_DB: 'true',
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SECRET_KEY: 'test-key',
};

beforeEach(() => {
  clearConfigCache();
});

afterEach(() => {
  clearConfigCache();
  vi.unstubAllGlobals();
});

describe('database-backed admin configuration', () => {
  it('saves prices with an empty upsert response and a failed audit write', async () => {
    const calls = [];
    vi.stubGlobal('fetch', vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (url.includes('app_config') && (!options?.method || options.method === 'GET')) {
        return new Response('[]', { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('app_config') && options.method === 'POST') {
        return new Response('', { status: 201, headers: { 'content-type': 'application/json' } });
      }
      if (url.includes('admin_audit')) {
        return new Response(JSON.stringify({ message: 'audit unavailable' }), { status: 500, headers: { 'content-type': 'application/json' } });
      }
      throw new Error(`Unexpected request: ${url}`);
    }));

    const next = structuredClone({ shop, pricing, payments });
    next.pricing.papers.find((paper) => paper.id === 'a2-plot').bw = 225;
    const saved = await saveConfig(env, next);
    expect(saved.pricing.papers.find((paper) => paper.id === 'a2-plot').bw).toBe(225);

    const current = await getConfig(env);
    expect(current.pricing.papers.find((paper) => paper.id === 'a2-plot').bw).toBe(225);
    expect(calls.some((call) => call.url.includes('app_config?on_conflict=key'))).toBe(true);
  });

  it('rejects invalid changes before calling Supabase', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const next = structuredClone({ shop, pricing, payments });
    next.pricing.papers[0].bw = -10;
    await expect(saveConfig(env, next)).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
