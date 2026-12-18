import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js';
import { vi } from 'vitest';
import type { AppSupabaseClient } from '../lib/supabase';

export interface QueryResult {
  data: unknown;
  /** The total a list query asked for with `{ count: 'exact' }`. */
  count?: number | null;
  error: { message: string; code?: string } | null;
}

export type WriteResult = QueryResult | (() => Promise<QueryResult>);

function settle(result: WriteResult | undefined): Promise<QueryResult> {
  const value = result ?? { data: null, error: null };
  return typeof value === 'function' ? value() : Promise.resolve(value);
}

export interface SupabaseMockOptions {
  /** `undefined`: no auth event yet (loading). `null`: signed out. A session: signed in. */
  initialSession?: Session | null;
  /** What `from(table).select()...` resolves with (via `single`, `maybeSingle` or awaiting it), per table. */
  tables?: Record<string, QueryResult>;
  /** What `single` and `maybeSingle` resolve with, per table, when a single row differs from the list in `tables`. */
  rows?: Record<string, QueryResult>;
  /** What `from(table).update(values).eq()` resolves with. Defaults to success. */
  updates?: Record<string, QueryResult>;
  /** What `from(table).insert(values)` resolves with, awaited directly or through `.select().single()`. Defaults to success. A function lets a test hold the write open or answer per call. */
  inserts?: Record<string, WriteResult>;
  /** What `from(table).delete().eq()...` resolves with. Same shape as `inserts`. */
  deletes?: Record<string, WriteResult>;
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
  const insertCalls: Array<[string, unknown]> = [];
  const deleteCalls: Array<{ table: string; filters: Array<[string, unknown]> }> = [];
  /** Every `select`, `lt`, `gt`, `order`, `in`, `or` and `range` call, in order, tagged with its table. */
  const queryCalls: Array<{ table: string; method: string; args: unknown[] }> = [];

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
    const record =
      (method: string) =>
      (...args: unknown[]) => {
        queryCalls.push({ table, method, args });
        return builder;
      };
    const builder = {
      select: record('select'),
      lt: record('lt'),
      gt: record('gt'),
      order: record('order'),
      in: record('in'),
      or: record('or'),
      range: record('range'),
      eq: (column: string, value: unknown) => {
        eqCalls.push([column, value]);
        return builder;
      },
      single: () => Promise.resolve(options.rows?.[table] ?? result),
      maybeSingle: () => Promise.resolve(options.rows?.[table] ?? result),
      // Lets a list query be awaited directly, like the real filter builder.
      then: (
        onFulfilled: (value: QueryResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(result).then(onFulfilled, onRejected),
      insert: (values: unknown) => {
        insertCalls.push([table, values]);
        const run = () => settle(options.inserts?.[table]);
        return {
          // Awaited directly, or asked for the new row first, like the real insert builder.
          then: (
            onFulfilled: (value: QueryResult) => unknown,
            onRejected?: (reason: unknown) => unknown,
          ) => run().then(onFulfilled, onRejected),
          select: () => ({ single: run }),
        };
      },
      delete: () => {
        const filters: Array<[string, unknown]> = [];
        deleteCalls.push({ table, filters });
        const chain = {
          eq: (column: string, value: unknown) => {
            filters.push([column, value]);
            return chain;
          },
          then: (
            onFulfilled: (value: QueryResult) => unknown,
            onRejected?: (reason: unknown) => unknown,
          ) => settle(options.deletes?.[table]).then(onFulfilled, onRejected),
        };
        return chain;
      },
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

  /** Public URLs the way the storage client builds them: `<origin>/storage/v1/object/public/<bucket>/<path>`. */
  const storage = {
    from: (bucket: string) => ({
      getPublicUrl: (path: string) => ({
        data: { publicUrl: `https://storage.example.test/object/public/${bucket}/${path}` },
      }),
    }),
  };

  const client = {
    auth: { onAuthStateChange, signInWithOAuth, signOut, updateUser },
    storage,
    from,
  } as unknown as AppSupabaseClient;

  return {
    client,
    onAuthStateChange,
    unsubscribe,
    fromCalls,
    eqCalls,
    updateCalls,
    insertCalls,
    deleteCalls,
    queryCalls,
    signInWithOAuth,
    signOut,
    updateUser,
    /** Simulates a later auth event, such as signing in or out. */
    emit(event: AuthChangeEvent, session: Session | null) {
      listeners.forEach((listener) => listener(event, session));
    },
  };
}
