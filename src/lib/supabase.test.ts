import { createSupabaseClient, readSupabaseEnv } from './supabase';

const valid = { VITE_SUPABASE_URL: 'http://127.0.0.1:54321', VITE_SUPABASE_KEY: 'public-key' };

describe('supabase env', () => {
  it('reads the two public variables', () => {
    expect(readSupabaseEnv(valid)).toEqual({ url: valid.VITE_SUPABASE_URL, key: 'public-key' });
  });

  it.each([
    ['VITE_SUPABASE_URL', { VITE_SUPABASE_KEY: 'k' }],
    ['VITE_SUPABASE_URL', { VITE_SUPABASE_URL: '  ', VITE_SUPABASE_KEY: 'k' }],
    ['VITE_SUPABASE_KEY', { VITE_SUPABASE_URL: 'http://x.test' }],
    ['VITE_SUPABASE_KEY', { VITE_SUPABASE_URL: 'http://x.test', VITE_SUPABASE_KEY: '' }],
  ])('throws a clear message naming %s when it is missing or blank', (name, env) => {
    expect(() => readSupabaseEnv(env)).toThrow(new RegExp(`Missing ${name}\\..*\\.env`));
  });

  it('fails fast when creating the client without config', () => {
    expect(() => createSupabaseClient({})).toThrow(/Missing VITE_SUPABASE_URL/);
  });

  it('creates a client when both variables are set', () => {
    expect(createSupabaseClient(valid).auth).toBeDefined();
  });
});
