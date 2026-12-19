import { createClient } from '@supabase/supabase-js';
import type { DueReminder, ReminderStore, Subscription } from './handler.ts';
import type { DigestEvent } from './message.ts';

/** PostgREST returns at most this many rows per request (supabase/config.toml, api.max_rows). */
const PAGE_SIZE = 1000;
/** Ids per `in (...)` filter, so the request URL stays short. */
const ID_CHUNK = 100;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    result.push(items.slice(index, index + size));
  }
  return result;
}

function fail(what: string, error: { message: string }): never {
  throw new Error(`${what}: ${error.message}`);
}

/**
 * The reminder store on the hosted database, with the service role: it reads every person's
 * subscriptions and writes reminder_log, which no client can.
 */
export function createSupabaseStore(url: string, serviceRoleKey: string): ReminderStore {
  const client = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return {
    async dueReminders(day) {
      // Read every page before sending anything: logging changes the set reminders_due returns.
      const rows: DueReminder[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data, error } = await client
          .rpc('reminders_due', { day })
          .range(from, from + PAGE_SIZE - 1);
        if (error) fail('reminders_due', error);
        const page = (data ?? []) as Array<{ user_id: string; event_id: string }>;
        for (const row of page) rows.push({ userId: row.user_id, eventId: row.event_id });
        if (page.length < PAGE_SIZE) return rows;
      }
    },

    async events(ids) {
      const result: DigestEvent[] = [];
      for (const chunk of chunks(ids, ID_CHUNK)) {
        const { data, error } = await client
          .from('events')
          .select('id, title, starts_at')
          .in('id', chunk);
        if (error) fail('events', error);
        for (const row of (data ?? []) as Array<{ id: string; title: string; starts_at: string }>) {
          result.push({ id: row.id, title: row.title, startsAt: row.starts_at });
        }
      }
      return result;
    },

    async subscriptions(userIds) {
      const result: Subscription[] = [];
      for (const chunk of chunks(userIds, ID_CHUNK)) {
        const { data, error } = await client
          .from('push_subscriptions')
          .select('id, user_id, endpoint, p256dh, auth_key')
          .in('user_id', chunk);
        if (error) fail('push_subscriptions', error);
        const rows = (data ?? []) as Array<{
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth_key: string;
        }>;
        for (const row of rows) {
          result.push({
            id: row.id,
            userId: row.user_id,
            endpoint: row.endpoint,
            p256dh: row.p256dh,
            authKey: row.auth_key,
          });
        }
      }
      return result;
    },

    async deleteSubscription(id) {
      const { error } = await client.from('push_subscriptions').delete().eq('id', id);
      if (error) fail('delete push_subscriptions', error);
    },

    async logReminders(rows) {
      const { error } = await client.from('reminder_log').upsert(
        rows.map((row) => ({ event_id: row.eventId, user_id: row.userId, channel: 'push' })),
        { onConflict: 'event_id,user_id,channel', ignoreDuplicates: true },
      );
      if (error) fail('reminder_log', error);
    },
  };
}
