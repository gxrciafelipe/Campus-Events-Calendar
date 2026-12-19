import assert from 'node:assert/strict';
import {
  createHandler,
  type DueReminder,
  type HandlerOptions,
  type ReminderStore,
  SECRET_HEADER,
  type Subscription,
} from './handler.ts';
import type { DigestEvent } from './message.ts';
import type { PushTarget } from './webpush.ts';

const SECRET = 'function-secret-for-tests';
const SERVICE_ROLE = 'service-role-key-for-tests';
const DAY = '2026-12-18';
/** 08:15 on campus (UTC-5 in December): inside the reminder hour. */
const IN_HOUR = new Date('2026-12-18T13:15:00Z');
/** 15:00 on campus. */
const OFF_HOUR = new Date('2026-12-18T20:00:00Z');

interface Rsvp {
  userId: string;
  eventId: string;
}

/**
 * An in-memory database that behaves like reminders_due(), push_subscriptions and reminder_log:
 * a pair is due when the event is on the day, the person has a subscription and no log row exists.
 */
class FakeStore implements ReminderStore {
  log = new Set<string>();
  deleted: string[] = [];
  failLogFor = new Set<string>();

  constructor(
    public events_: DigestEvent[],
    public rsvps: Rsvp[],
    public subscriptions_: Subscription[],
  ) {}

  dueReminders(day: string): Promise<DueReminder[]> {
    return Promise.resolve(
      this.rsvps.filter(({ userId, eventId }) => {
        const event = this.events_.find((candidate) => candidate.id === eventId);
        return (
          event !== undefined &&
          event.startsAt.startsWith(day) &&
          this.subscriptions_.some((subscription) => subscription.userId === userId) &&
          !this.log.has(`${eventId}:${userId}`)
        );
      }),
    );
  }

  events(ids: readonly string[]): Promise<DigestEvent[]> {
    return Promise.resolve(this.events_.filter((event) => ids.includes(event.id)));
  }

  subscriptions(userIds: readonly string[]): Promise<Subscription[]> {
    return Promise.resolve(this.subscriptions_.filter((row) => userIds.includes(row.userId)));
  }

  deleteSubscription(id: string): Promise<void> {
    this.deleted.push(id);
    this.subscriptions_ = this.subscriptions_.filter((row) => row.id !== id);
    return Promise.resolve();
  }

  logReminders(rows: readonly DueReminder[]): Promise<void> {
    if (rows.some((row) => this.failLogFor.has(row.userId))) {
      return Promise.reject(new Error('log write failed'));
    }
    for (const row of rows) this.log.add(`${row.eventId}:${row.userId}`);
    return Promise.resolve();
  }
}

function subscription(id: string, userId: string): Subscription {
  return { id, userId, endpoint: `https://push.example.test/${id}`, p256dh: 'k', authKey: 'a' };
}

/** A push sender that records what it sent and answers with a status per endpoint. */
function fakeSender(statuses: Record<string, number | Error> = {}) {
  const sent: Array<{ target: PushTarget; payload: Record<string, unknown> }> = [];
  const send = (target: PushTarget, payload: string) => {
    sent.push({ target, payload: JSON.parse(payload) });
    const answer = statuses[target.endpoint] ?? 201;
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  };
  return { sent, send };
}

function setup(
  store: ReminderStore,
  send: ReturnType<typeof fakeSender>['send'],
  overrides: Partial<HandlerOptions> = {},
) {
  let built = 0;
  const handler = createHandler({
    functionSecret: SECRET,
    serviceRoleKey: SERVICE_ROLE,
    store: () => {
      built += 1;
      return store;
    },
    sender: () => send,
    now: () => IN_HOUR,
    ...overrides,
  });
  return { handler, built: () => built };
}

function call(
  handler: (request: Request) => Promise<Response>,
  init: { secret?: string | null; body?: string; bearer?: string; method?: string } = {},
) {
  const headers = new Headers();
  const secret = init.secret === undefined ? SECRET : init.secret;
  if (secret !== null) headers.set(SECRET_HEADER, secret);
  if (init.bearer !== undefined) headers.set('Authorization', `Bearer ${init.bearer}`);
  const method = init.method ?? 'POST';
  return handler(
    new Request('http://localhost/send-reminders', {
      method,
      headers,
      body: method === 'POST' ? (init.body ?? '') : undefined,
    }),
  );
}

function campusDay() {
  return new FakeStore(
    [
      { id: 'talk', title: 'Lunch talk', startsAt: `${DAY}T17:00:00Z` },
      { id: 'fair', title: 'Career fair', startsAt: `${DAY}T15:00:00Z` },
      { id: 'tomorrow', title: 'Open mic', startsAt: '2026-12-19T18:00:00Z' },
    ],
    [
      { userId: 'ana', eventId: 'talk' },
      { userId: 'ana', eventId: 'fair' },
      { userId: 'ana', eventId: 'tomorrow' },
      { userId: 'ben', eventId: 'talk' },
    ],
    [
      subscription('ana-phone', 'ana'),
      subscription('ana-laptop', 'ana'),
      subscription('ben-phone', 'ben'),
    ],
  );
}

Deno.test('a call without the function secret is refused with 401', async () => {
  const store = campusDay();
  const { send, sent } = fakeSender();
  const { handler, built } = setup(store, send);

  for (const secret of [null, '', 'wrong-secret', `${SECRET}x`]) {
    const response = await call(handler, { secret });
    assert.equal(response.status, 401, `secret ${String(secret)}`);
    assert.deepStrictEqual(await response.json(), { error: 'unauthorized' });
  }
  assert.equal((await call(handler, { secret: null, method: 'GET' })).status, 401);
  assert.equal(built(), 0, 'the database is never touched');
  assert.equal(sent.length, 0);
});

Deno.test('with no secret configured, every call is refused', async () => {
  const { send } = fakeSender();
  for (const functionSecret of [undefined, '']) {
    const { handler } = setup(campusDay(), send, { functionSecret });
    assert.equal((await call(handler, { secret: '' })).status, 401);
    assert.equal((await call(handler, { secret: SECRET })).status, 401);
  }
});

Deno.test('only POST with a JSON object body is accepted', async () => {
  const { send } = fakeSender();
  const { handler } = setup(campusDay(), send);

  assert.equal((await call(handler, { method: 'GET' })).status, 405);
  assert.equal((await call(handler, { body: 'not json' })).status, 400);
  assert.equal((await call(handler, { body: '[1]' })).status, 400);
});

Deno.test('outside the 08:00 campus hour nothing is sent', async () => {
  const store = campusDay();
  const { send, sent } = fakeSender();
  const times = [
    '2026-12-18T12:59:00Z', // 07:59 EST
    '2026-12-18T14:00:00Z', // 09:00 EST
    '2026-07-01T13:00:00Z', // 09:00 EDT: 13:00 UTC is the reminder hour only in winter
  ];

  for (const time of times) {
    const { handler, built } = setup(store, send, { now: () => new Date(time) });
    const response = await call(handler);
    assert.equal(response.status, 200, time);
    assert.deepStrictEqual(await response.json(), {
      status: 'skipped',
      reason: 'outside the reminder hour',
    });
    assert.equal(built(), 0, time);
  }
  assert.equal(sent.length, 0);
});

Deno.test('the reminder hour follows daylight saving time', async () => {
  const { send } = fakeSender();
  for (const time of ['2026-12-18T13:00:00Z', '2026-07-01T12:59:59Z']) {
    const { handler, built } = setup(new FakeStore([], [], []), send, {
      now: () => new Date(time),
    });
    const response = await call(handler);
    assert.equal((await response.json()).status, 'done', time);
    assert.equal(built(), 1, time);
  }
});

Deno.test('force runs outside the hour only for the service role', async () => {
  const store = campusDay();
  const { send, sent } = fakeSender();
  const { handler } = setup(store, send, { now: () => OFF_HOUR });

  const withoutRole = await call(handler, { body: '{"force":true}' });
  assert.equal(withoutRole.status, 403);
  const wrongRole = await call(handler, { body: '{"force":true}', bearer: 'some-user-token' });
  assert.equal(wrongRole.status, 403);
  assert.equal(sent.length, 0);

  // force must be the boolean true; anything else is an ordinary, gated call.
  const notForce = await call(handler, { body: '{"force":"yes"}', bearer: SERVICE_ROLE });
  assert.equal((await notForce.json()).status, 'skipped');

  const forced = await call(handler, { body: '{"force":true}', bearer: SERVICE_ROLE });
  assert.equal(forced.status, 200);
  assert.equal((await forced.json()).status, 'done');
  assert.equal(sent.length, 3);
});

Deno.test('force without a service-role key configured is refused', async () => {
  const { send } = fakeSender();
  const { handler } = setup(campusDay(), send, { serviceRoleKey: undefined, now: () => OFF_HOUR });

  assert.equal((await call(handler, { body: '{"force":true}', bearer: '' })).status, 403);
});

Deno.test(
  'one push per subscription summarizing the day, then a second run sends nothing',
  async () => {
    const store = campusDay();
    const { send, sent } = fakeSender();
    const { handler } = setup(store, send);

    const first = await call(handler);
    assert.equal(first.status, 200);
    assert.deepStrictEqual(await first.json(), {
      status: 'done',
      day: DAY,
      users: 2,
      notified: 2,
      delivered: 3,
      expired: 0,
      failed: 0,
    });

    const byEndpoint = new Map(sent.map(({ target, payload }) => [target.endpoint, payload]));
    assert.equal(byEndpoint.size, 3);
    const ana = {
      title: 'Today: Career fair',
      body: 'Starts at 10:00 AM · +1 more',
      day: DAY,
      eventId: 'fair',
    };
    assert.deepStrictEqual(byEndpoint.get('https://push.example.test/ana-phone'), ana);
    assert.deepStrictEqual(byEndpoint.get('https://push.example.test/ana-laptop'), ana);
    assert.deepStrictEqual(byEndpoint.get('https://push.example.test/ben-phone'), {
      title: 'Today: Lunch talk',
      body: 'Starts at 12:00 PM',
      day: DAY,
      eventId: 'talk',
    });
    assert.deepStrictEqual([...store.log].sort(), ['fair:ana', 'talk:ana', 'talk:ben']);

    const second = await call(handler);
    assert.deepStrictEqual(await second.json(), {
      status: 'done',
      day: DAY,
      users: 0,
      notified: 0,
      delivered: 0,
      expired: 0,
      failed: 0,
    });
    assert.equal(sent.length, 3, 'nothing is sent twice');
  },
);

Deno.test('expired subscriptions are deleted and the rest still get the push', async () => {
  const store = campusDay();
  const { send, sent } = fakeSender({
    'https://push.example.test/ana-phone': 410,
    'https://push.example.test/ben-phone': 404,
  });
  const { handler } = setup(store, send);

  const response = await call(handler);
  assert.deepStrictEqual(await response.json(), {
    status: 'done',
    day: DAY,
    users: 2,
    notified: 1,
    delivered: 1,
    expired: 2,
    failed: 1,
  });
  assert.deepStrictEqual(store.deleted.sort(), ['ana-phone', 'ben-phone']);
  assert.deepStrictEqual(
    store.subscriptions_.map((row) => row.id),
    ['ana-laptop'],
  );
  // Ana got it on her laptop, so her events are logged. Ben got nothing and has no subscription.
  assert.deepStrictEqual([...store.log].sort(), ['fair:ana', 'talk:ana']);
  assert.equal(sent.length, 3);

  const again = await call(handler);
  assert.equal((await again.json()).users, 0);
  assert.equal(sent.length, 3);
});

Deno.test('one person failing does not stop the batch', async () => {
  const store = campusDay();
  const { send } = fakeSender({
    'https://push.example.test/ana-phone': new TypeError('network down'),
    'https://push.example.test/ana-laptop': 500,
  });
  const { handler } = setup(store, send);

  const response = await call(handler);
  assert.deepStrictEqual(await response.json(), {
    status: 'done',
    day: DAY,
    users: 2,
    notified: 1,
    delivered: 1,
    expired: 0,
    failed: 1,
  });
  // Nothing reached Ana, so she is not logged: a forced run can retry her.
  assert.deepStrictEqual([...store.log], ['talk:ben']);
  assert.deepStrictEqual(store.deleted, [], 'a failed push is not an expired subscription');
});

Deno.test('a database error for one person does not stop the others', async () => {
  const store = campusDay();
  store.failLogFor.add('ana');
  const { send } = fakeSender();
  const { handler } = setup(store, send);

  const body = await (await call(handler)).json();
  assert.equal(body.notified, 1);
  assert.equal(body.failed, 1);
  assert.deepStrictEqual([...store.log], ['talk:ben']);
});

Deno.test('a missing VAPID or database setup answers 500 without sending', async () => {
  const { send, sent } = fakeSender();
  const { handler } = setup(campusDay(), send, {
    sender: () => Promise.reject(new Error('VAPID_PRIVATE_KEY is not set')),
  });

  const response = await call(handler);
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'not configured' });
  assert.equal(sent.length, 0);
});

Deno.test('when the due list cannot be read the run fails as a whole', async () => {
  const store = campusDay();
  store.dueReminders = () => Promise.reject(new Error('connection refused'));
  const { send, sent } = fakeSender();
  const { handler } = setup(store, send);

  assert.equal((await call(handler)).status, 500);
  assert.equal(sent.length, 0);
});
