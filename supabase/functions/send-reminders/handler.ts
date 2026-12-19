import { campusDayKey, campusHour, REMINDER_HOUR } from './campus.ts';
import { buildDigest, type DigestEvent } from './message.ts';
import { pushOutcome, type PushTarget, type SendPush } from './webpush.ts';

/** Header carrying the shared function secret. The scheduler (T46) sends it on every call. */
export const SECRET_HEADER = 'x-function-secret';

/** People handled at once. Each one's subscriptions are sent to in parallel. */
const CONCURRENCY = 8;

export interface DueReminder {
  userId: string;
  eventId: string;
}

export interface Subscription extends PushTarget {
  id: string;
  userId: string;
}

/** What the handler needs from the database. The real one is in store.ts. */
export interface ReminderStore {
  /** Every (person, event) pair due for the digest of a campus day and not logged yet. */
  dueReminders(day: string): Promise<DueReminder[]>;
  events(ids: readonly string[]): Promise<DigestEvent[]>;
  subscriptions(userIds: readonly string[]): Promise<Subscription[]>;
  deleteSubscription(id: string): Promise<void>;
  /** Writes reminder_log rows; rows that already exist are left alone. */
  logReminders(rows: readonly DueReminder[]): Promise<void>;
}

export interface HandlerOptions {
  functionSecret: string | undefined;
  serviceRoleKey: string | undefined;
  /** Built only for an authorized call in the reminder hour, so a bad setup fails there. */
  store: () => ReminderStore | Promise<ReminderStore>;
  sender: () => SendPush | Promise<SendPush>;
  now?: () => Date;
}

export interface RunSummary {
  day: string;
  /** People with something due. */
  users: number;
  /** People who got at least one push; their events are logged. */
  notified: number;
  /** Pushes the push services accepted. */
  delivered: number;
  /** Subscriptions removed because the push service said they are gone. */
  expired: number;
  /** People who got no push: every send failed, or something else went wrong for them. */
  failed: number;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const encoder = new TextEncoder();

/** Compares two secrets without leaking, through timing, how much of them matched. */
async function sameSecret(given: string | null, expected: string | undefined): Promise<boolean> {
  if (given === null || expected === undefined || expected === '') return false;
  const [a, b] = await Promise.all(
    [given, expected].map(
      async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))),
    ),
  );
  if (a === undefined || b === undefined) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  return difference === 0;
}

function bearerToken(request: Request): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '');
  return match?.[1] ?? null;
}

/** An empty body is no options. Returns null when the body is not a JSON object. */
async function readOptions(request: Request): Promise<{ force: boolean } | null> {
  const text = await request.text();
  if (text.trim() === '') return { force: false };
  try {
    const value: unknown = JSON.parse(text);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
    return { force: (value as { force?: unknown }).force === true };
  } catch {
    return null;
  }
}

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      if (item !== undefined) await run(item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** Sends the digest of one campus day to everyone due and logs what was sent. */
export async function sendDigests(
  store: ReminderStore,
  send: SendPush,
  day: string,
): Promise<RunSummary> {
  const due = await store.dueReminders(day);
  const eventIdsByUser = new Map<string, string[]>();
  for (const { userId, eventId } of due) {
    const ids = eventIdsByUser.get(userId) ?? [];
    ids.push(eventId);
    eventIdsByUser.set(userId, ids);
  }
  const summary: RunSummary = {
    day,
    users: eventIdsByUser.size,
    notified: 0,
    delivered: 0,
    expired: 0,
    failed: 0,
  };
  if (eventIdsByUser.size === 0) return summary;

  const userIds = [...eventIdsByUser.keys()];
  const [events, subscriptions] = await Promise.all([
    store.events([...new Set(due.map((row) => row.eventId))]),
    store.subscriptions(userIds),
  ]);
  const eventsById = new Map(events.map((event) => [event.id, event]));
  const subscriptionsByUser = new Map<string, Subscription[]>();
  for (const subscription of subscriptions) {
    const list = subscriptionsByUser.get(subscription.userId) ?? [];
    list.push(subscription);
    subscriptionsByUser.set(subscription.userId, list);
  }

  await forEachLimited(userIds, CONCURRENCY, async (userId) => {
    try {
      const eventIds = eventIdsByUser.get(userId) ?? [];
      const userEvents = eventIds.flatMap((id) => eventsById.get(id) ?? []);
      const targets = subscriptionsByUser.get(userId) ?? [];
      if (userEvents.length === 0 || targets.length === 0) {
        summary.failed += 1;
        return;
      }

      const payload = JSON.stringify(buildDigest(userEvents, day));
      const outcomes = await Promise.all(
        targets.map(async (target) => {
          try {
            return pushOutcome(await send(target, payload));
          } catch {
            return 'failed' as const;
          }
        }),
      );

      let delivered = 0;
      for (const [index, outcome] of outcomes.entries()) {
        const target = targets[index];
        if (outcome === 'delivered') delivered += 1;
        if (outcome === 'expired' && target !== undefined) {
          try {
            await store.deleteSubscription(target.id);
            summary.expired += 1;
          } catch {
            console.error('send-reminders: could not delete an expired subscription');
          }
        }
      }
      summary.delivered += delivered;

      if (delivered === 0) {
        summary.failed += 1;
        return;
      }
      // Log only after a push went out (PLAN.md section 8), so a later run skips these events.
      await store.logReminders(userEvents.map((event) => ({ userId, eventId: event.id })));
      summary.notified += 1;
    } catch (error) {
      // One person's failure never stops the batch. No ids or endpoints in the logs.
      summary.failed += 1;
      console.error(
        'send-reminders: one person failed:',
        error instanceof Error ? error.name : 'error',
      );
    }
  });

  return summary;
}

/**
 * The HTTP entry point. Every call needs the shared function secret. Outside the 08:00 campus
 * hour it does nothing, unless the body is `{"force": true}` and the caller also presents the
 * service-role key as a bearer token.
 */
export function createHandler(options: HandlerOptions): (request: Request) => Promise<Response> {
  const now = options.now ?? (() => new Date());

  return async (request) => {
    if (!(await sameSecret(request.headers.get(SECRET_HEADER), options.functionSecret))) {
      return json(401, { error: 'unauthorized' });
    }
    if (request.method !== 'POST') return json(405, { error: 'method not allowed' });

    const body = await readOptions(request);
    if (body === null) return json(400, { error: 'the body must be a JSON object' });
    if (body.force && !(await sameSecret(bearerToken(request), options.serviceRoleKey))) {
      return json(403, { error: 'force needs the service role' });
    }

    const at = now();
    if (!body.force && campusHour(at) !== REMINDER_HOUR) {
      return json(200, { status: 'skipped', reason: 'outside the reminder hour' });
    }

    let store: ReminderStore;
    let send: SendPush;
    try {
      [store, send] = await Promise.all([options.store(), options.sender()]);
    } catch (error) {
      console.error(
        'send-reminders: not configured:',
        error instanceof Error ? error.message : 'error',
      );
      return json(500, { error: 'not configured' });
    }

    try {
      const summary = await sendDigests(store, send, campusDayKey(at));
      return json(200, { status: 'done', ...summary });
    } catch (error) {
      console.error(
        'send-reminders: run failed:',
        error instanceof Error ? error.message : 'error',
      );
      return json(500, { error: 'run failed' });
    }
  };
}
