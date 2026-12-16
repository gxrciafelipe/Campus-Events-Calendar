import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { vi } from 'vitest';
import type { AppSupabaseClient } from '../lib/supabase';

export interface QueryResult {
  data: unknown;
  error: { message: string } | null;
}

export interface SupabaseMockOptions {
  /** `undefined`: no auth event yet (loading). `null`: signed out. A session: signed in. */
  initialSession?: Session | null;
  /** What `from(table).select().eq().single()` resolves with, per table. */
  tables?: Record<string, QueryResult>;
  /** What `from(table).update(values).eq()` resolves with. Defaults to success. */
  updates?: Record<string, QueryResult>;
  /** Errors returned by the auth calls. Each defaults to success. */
  authErrors?: {
    signInWithOAuth?: { message: string };
    signOut?: { message: string };
    updateUser?: { message: string };
  };
}

export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'user-1',
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
    email: 'student@example.com',
    ...overrides,
  };
}

export function makeSession(user: User = makeUser()): Session {
  return {
    access_token: 'access-token',
    refresh_token: 'refresh-token',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

export function createSupabaseMock(options: SupabaseMockOptions = {}) {
  const listeners = new Set<(event: AuthChangeEvent, session: Session | null) => void>();
  const unsubscribe = vi.fn();
  const fromCalls: string[] = [];
  const eqCalls: Array<[string, unknown]> = [];
  const updateCalls: Array<[string, unknown]> = [];

  const signInWithOAuth = vi
    .fn<(credentials: unknown) => Promise<{ data: object; error: { message: string } | null }>>()
    .mockImplementation(() =>
      Promise.resolve({ data: {}, error: options.authErrors?.signInWithOAuth ?? null }),
    );
  const signOut = vi.fn(() => Promise.resolve({ error: options.authErrors?.signOut ?? null }));
  const updateUser = vi
    .fn<(attributes: unknown) => Promise<{ data: object; error: { message: string } | null }>>()
    .mockImplementation(() =>
      Promise.resolve({ data: {}, error: options.authErrors?.updateUser ?? null }),
    );

  const onAuthStateChange = vi.fn(
    (callback: (event: AuthChangeEvent, session: Session | null) => void) => {
      listeners.add(callback);
      if (options.initialSession !== undefined) {
        const initial = options.initialSession;
        queueMicrotask(() => callback('INITIAL_SESSION', initial));
      }
      return {
        data: {
          subscription: {
            unsubscribe: () => {
              listeners.delete(callback);
              unsubscribe();
            },
          },
        },
      };
    },
  );

  const from = vi.fn((table: string) => {
    fromCalls.push(table);
    const result = options.tables?.[table] ?? { data: null, error: { message: 'No mock data' } };
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        eqCalls.push([column, value]);
        return builder;
      },
      single: () => Promise.resolve(result),
      update: (values: unknown) => {
        updateCalls.push([table, values]);
        const updateResult = options.updates?.[table] ?? { data: null, error: null };
        return {
          eq: (column: string, value: unknown) => {
            eqCalls.push([column, value]);
            return Promise.resolve(updateResult);
          },
        };
      },
    };
    return builder;
  });

  const client = {
    auth: { onAuthStateChange, signInWithOAuth, signOut, updateUser },
    from,
  } as unknown as AppSupabaseClient;

  return {
    client,
    onAuthStateChange,
    unsubscribe,
    fromCalls,
    eqCalls,
    updateCalls,
    signInWithOAuth,
    signOut,
    updateUser,
    /** Simulates a later auth event, such as signing in or out. */
    emit(event: AuthChangeEvent, session: Session | null) {
      listeners.forEach((listener) => listener(event, session));
    },
  };
}
