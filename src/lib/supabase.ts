import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types';

export type AppSupabaseClient = SupabaseClient<Database>;

export interface SupabaseEnv {
  url: string;
  key: string;
}

function requireVar(env: Record<string, unknown>, name: string): string {
  const value = env[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(
      `Missing ${name}. Copy .env.example to .env and fill in your Supabase project values.`,
    );
  }
  return value.trim();
}

/** Reads the only two variables the browser is allowed to know. Fails fast if either is missing. */
export function readSupabaseEnv(env: Record<string, unknown> = import.meta.env): SupabaseEnv {
  return {
    url: requireVar(env, 'VITE_SUPABASE_URL'),
    key: requireVar(env, 'VITE_SUPABASE_KEY'),
  };
}

export function createSupabaseClient(env: Record<string, unknown> = import.meta.env) {
  const { url, key } = readSupabaseEnv(env);
  return createClient<Database>(url, key);
}

let shared: AppSupabaseClient | undefined;

/** The app-wide client, created on first use. Call it once at startup so a bad config fails immediately. */
export function getSupabase(): AppSupabaseClient {
  shared ??= createSupabaseClient();
  return shared;
}
