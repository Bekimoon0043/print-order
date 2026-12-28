import { afterEach, describe, expect, it, vi } from 'vitest';
import { consumeRateLimit } from '../worker/supabase.js';

const fs = process.getBuiltinModule('node:fs/promises');

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Supabase rate limiting', () => {
  it('keeps the RPC parameters compatible with the corrected SQL function', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('true', { status: 200, headers: { 'content-type': 'application/json' } })));
    const allowed = await consumeRateLimit({ SUPABASE_URL: 'https://project.supabase.co', SUPABASE_SECRET_KEY: 'test' }, 'key', 10);
    expect(allowed).toBe(true);
    const [, options] = fetch.mock.calls[0];
    expect(JSON.parse(options.body)).toEqual({ rate_key: 'key', rate_limit: 10 });

    const schema = await fs.readFile('supabase/schema.sql', 'utf8');
    expect(schema).toContain('on conflict on constraint rate_limits_pkey');
    expect(schema).toContain('v_rate_key text := rate_key');
    expect(schema).not.toContain('on conflict (rate_key)');
  });
});
