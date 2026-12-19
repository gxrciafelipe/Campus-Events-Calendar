import assert from 'node:assert/strict';
import {
  type Candidate,
  createHandler,
  type FlyerStore,
  type HandlerOptions,
  MAX_EVENTS,
  SECRET_HEADER,
} from './handler.ts';

const SECRET = 'function-secret-for-tests';

/** Ids in the form the database writes them, so paths look like real flyer paths. */
function id(n: number): string {
  return `00000000-0000-0000-0000-${n.toString().padStart(12, '0')}`;
}
const ORG = id(900);

function file(eventId: string, name: string): string {
  return `${ORG}/${eventId}/${name}`;
}

interface FakeEvent {
  flyerPath: string | null;
  /** Past the retention period. */
  due: boolean;
}

/**
 * An in-memory project that behaves like flyer_cleanup_candidates(), clear_event_flyer() and the
 * Storage API: a due event is a candidate while it has a flyer_path or a file in its folder, and a
 * folder with no event is a candidate while it has files.
 */
class FakeStore implements FlyerStore {
  files = new Set<string>();
  /** Every call, in order, to check that clearing comes before removing. */
  calls: string[] = [];
  failRemoveFor = new Set<string>();
  /** Runs inside clearFlyer before it compares, to change the flyer "in the meantime". */
  beforeClear: (eventId: string) => void = () => {};
  limits: number[] = [];

  constructor(public events: Map<string, FakeEvent>) {}

  private folderEventId(path: string): string {
    return path.split('/')[1] ?? '';
  }

  candidates(limit: number): Promise<Candidate[]> {
    this.limits.push(limit);
    const byFolder = new Map<string, string[]>();
    for (const path of [...this.files].sort()) {
      const eventId = this.folderEventId(path);
      byFolder.set(eventId, [...(byFolder.get(eventId) ?? []), path]);
    }
    const result: Candidate[] = [];
    for (const [eventId, event] of this.events) {
      const paths = byFolder.get(eventId) ?? [];
      if (event.due && (event.flyerPath !== null || paths.length > 0)) {
        result.push({ eventId, flyerPath: event.flyerPath, paths });
      }
    }
    for (const [eventId, paths] of byFolder) {
      if (!this.events.has(eventId)) result.push({ eventId: null, flyerPath: null, paths });
    }
    return Promise.resolve(result.slice(0, limit));
  }

  clearFlyer(eventId: string, flyerPath: string): Promise<boolean> {
    this.calls.push(`clear ${eventId}`);
    this.beforeClear(eventId);
    const event = this.events.get(eventId);
    if (event === undefined || !event.due || event.flyerPath !== flyerPath) {
      return Promise.resolve(false);
    }
    event.flyerPath = null;
    return Promise.resolve(true);
  }

  removeFiles(paths: readonly string[]): Promise<number> {
    this.calls.push(`remove ${paths.join(',')}`);
    if (paths.some((path) => this.failRemoveFor.has(this.folderEventId(path)))) {
      return Promise.reject(new Error('storage unavailable'));
    }
    let removed = 0;
    for (const path of paths) if (this.files.delete(path)) removed += 1;
    return Promise.resolve(removed);
  }
}

const OLD = id(1);
const LEFTOVER = id(2);
const RECENT = id(3);
const GONE = id(4);
const OTHER_OLD = id(5);

/**
 * An event past retention with its flyer and a file of a replaced one, one with no flyer but a
 * leftover file, one still within retention, a folder whose event is gone, and another old event.
 */
function campus(): FakeStore {
  const store = new FakeStore(
    new Map([
      [OLD, { flyerPath: file(OLD, 'current.webp'), due: true }],
      [LEFTOVER, { flyerPath: null, due: true }],
      [RECENT, { flyerPath: file(RECENT, 'current.webp'), due: false }],
      [OTHER_OLD, { flyerPath: file(OTHER_OLD, 'current.webp'), due: true }],
    ]),
  );
  for (const path of [
    file(OLD, 'current.webp'),
    file(OLD, 'replaced.webp'),
    file(LEFTOVER, 'leftover.webp'),
    file(RECENT, 'current.webp'),
    file(GONE, 'one.webp'),
    file(OTHER_OLD, 'current.webp'),
  ]) {
    store.files.add(path);
  }
  return store;
}

function setup(store: FlyerStore, overrides: Partial<HandlerOptions> = {}) {
  let built = 0;
  const handler = createHandler({
    functionSecret: SECRET,
    store: () => {
      built += 1;
      return store;
    },
    ...overrides,
  });
  return { handler, built: () => built };
}

function call(
  handler: (request: Request) => Promise<Response>,
  init: { secret?: string | null; method?: string } = {},
) {
  const headers = new Headers();
  const secret = init.secret === undefined ? SECRET : init.secret;
  if (secret !== null) headers.set(SECRET_HEADER, secret);
  const method = init.method ?? 'POST';
  return handler(
    new Request('http://localhost/remove-old-flyers', {
      method,
      headers,
      body: method === 'POST' ? '{}' : undefined,
    }),
  );
}

Deno.test('a call without the function secret is refused with 401', async () => {
  const store = campus();
  const { handler, built } = setup(store);

  for (const secret of [null, '', 'wrong-secret', `${SECRET}x`]) {
    const response = await call(handler, { secret });
    assert.equal(response.status, 401, `secret ${String(secret)}`);
    assert.deepStrictEqual(await response.json(), { error: 'unauthorized' });
  }
  assert.equal((await call(handler, { secret: null, method: 'GET' })).status, 401);
  assert.equal(built(), 0, 'the project is never touched');
  assert.equal(store.files.size, 6);
});

Deno.test('with no secret configured, every call is refused', async () => {
  for (const functionSecret of [undefined, '']) {
    const { handler } = setup(campus(), { functionSecret });
    assert.equal((await call(handler, { secret: '' })).status, 401);
    assert.equal((await call(handler, { secret: SECRET })).status, 401);
  }
});

Deno.test('only POST is accepted', async () => {
  const { handler } = setup(campus());
  assert.equal((await call(handler, { method: 'GET' })).status, 405);
});

Deno.test("clears each flyer, then removes every file in the event's folder", async () => {
  const store = campus();
  const { handler } = setup(store);

  const response = await call(handler);
  assert.equal(response.status, 200);
  assert.deepStrictEqual(await response.json(), {
    status: 'done',
    candidates: 4,
    cleared: 2,
    removed: 5,
    skipped: 0,
    failed: 0,
  });

  // Clearing comes first, so the event never points at a file that is gone.
  const removeOld = store.calls.indexOf(
    `remove ${file(OLD, 'current.webp')},${file(OLD, 'replaced.webp')}`,
  );
  assert.ok(removeOld > store.calls.indexOf(`clear ${OLD}`), store.calls.join(' | '));
  assert.ok(store.calls.indexOf(`clear ${OLD}`) >= 0);

  assert.equal(store.events.get(OLD)?.flyerPath, null);
  assert.equal(store.events.get(OTHER_OLD)?.flyerPath, null);
  // The event with only a leftover file and the folder with no event are not cleared, only emptied.
  assert.ok(!store.calls.includes(`clear ${LEFTOVER}`));
  assert.deepStrictEqual([...store.files], [file(RECENT, 'current.webp')]);
  assert.equal(store.events.get(RECENT)?.flyerPath, file(RECENT, 'current.webp'));
});

Deno.test('a second run with nothing due removes nothing', async () => {
  const store = campus();
  const { handler } = setup(store);

  await call(handler);
  const callsAfterFirst = store.calls.length;
  const second = await call(handler);
  assert.deepStrictEqual(await second.json(), {
    status: 'done',
    candidates: 0,
    cleared: 0,
    removed: 0,
    skipped: 0,
    failed: 0,
  });
  assert.equal(store.calls.length, callsAfterFirst, 'no clear and no remove call');
  assert.deepStrictEqual([...store.files], [file(RECENT, 'current.webp')]);
});

Deno.test('one failure does not stop the batch, and the next run finishes it', async () => {
  const store = campus();
  store.failRemoveFor.add(OLD);
  const { handler } = setup(store);

  const first = await call(handler);
  assert.deepStrictEqual(await first.json(), {
    status: 'done',
    candidates: 4,
    cleared: 2,
    removed: 3,
    skipped: 0,
    failed: 1,
  });
  // The flyer is off the event, its files are still there; everything else is done.
  assert.equal(store.events.get(OLD)?.flyerPath, null);
  assert.deepStrictEqual(
    [...store.files].sort(),
    [file(OLD, 'current.webp'), file(OLD, 'replaced.webp'), file(RECENT, 'current.webp')].sort(),
  );

  store.failRemoveFor.clear();
  const second = await call(handler);
  assert.deepStrictEqual(await second.json(), {
    status: 'done',
    candidates: 1,
    cleared: 0,
    removed: 2,
    skipped: 0,
    failed: 0,
  });
  assert.deepStrictEqual([...store.files], [file(RECENT, 'current.webp')]);
});

Deno.test('a database error for one event does not stop the others', async () => {
  const store = campus();
  const clear = store.clearFlyer.bind(store);
  store.clearFlyer = (eventId, flyerPath) =>
    eventId === OLD ? Promise.reject(new Error('connection reset')) : clear(eventId, flyerPath);
  const { handler } = setup(store);

  const body = await (await call(handler)).json();
  assert.equal(body.failed, 1);
  assert.equal(body.cleared, 1);
  // Nothing of the failed event was removed.
  assert.ok(store.files.has(file(OLD, 'current.webp')));
  assert.ok(store.files.has(file(OLD, 'replaced.webp')));
  assert.ok(!store.files.has(file(OTHER_OLD, 'current.webp')));
});

Deno.test('a flyer replaced after it was read is not touched', async () => {
  const store = campus();
  store.beforeClear = (eventId) => {
    if (eventId !== OLD) return;
    const event = store.events.get(OLD);
    if (event === undefined) return;
    event.flyerPath = file(OLD, 'newer.webp');
    store.files.add(file(OLD, 'newer.webp'));
  };
  const { handler } = setup(store);

  const body = await (await call(handler)).json();
  assert.equal(body.skipped, 1);
  assert.equal(store.events.get(OLD)?.flyerPath, file(OLD, 'newer.webp'));
  for (const name of ['current.webp', 'replaced.webp', 'newer.webp']) {
    assert.ok(store.files.has(file(OLD, name)), name);
  }
});

Deno.test('handles at most 100 events per run', async () => {
  const events = new Map<string, FakeEvent>();
  const store = new FakeStore(events);
  for (let n = 1; n <= 150; n += 1) {
    events.set(id(n), { flyerPath: file(id(n), 'flyer.webp'), due: true });
    store.files.add(file(id(n), 'flyer.webp'));
  }
  // A store that returns more than asked is still cut to the cap.
  const candidates = store.candidates.bind(store);
  store.candidates = (limit) => candidates(limit + 50);
  const { handler } = setup(store);

  const first = await (await call(handler)).json();
  assert.equal(MAX_EVENTS, 100);
  assert.deepStrictEqual(store.limits, [150]);
  assert.equal(first.candidates, 100);
  assert.equal(first.removed, 100);
  assert.equal(store.files.size, 50);

  const second = await (await call(handler)).json();
  assert.equal(second.removed, 50);
  assert.equal(store.files.size, 0);
});

Deno.test("never removes a file outside the candidate's own folder", async () => {
  const removed: string[] = [];
  const store: FlyerStore = {
    candidates: () =>
      Promise.resolve([
        {
          eventId: OLD,
          flyerPath: null,
          paths: [
            file(OLD, 'mine.webp'),
            file(RECENT, 'not-mine.webp'),
            'not-an-id/x.webp',
            `${file(OLD, 'deeper')}/x.webp`,
          ],
        },
        { eventId: null, flyerPath: null, paths: [file(GONE, 'orphan.webp'), 'loose.webp'] },
      ]),
    clearFlyer: () => Promise.resolve(true),
    removeFiles: (paths) => {
      removed.push(...paths);
      return Promise.resolve(paths.length);
    },
  };
  const { handler } = setup(store);

  await call(handler);
  assert.deepStrictEqual(
    removed.sort(),
    [file(GONE, 'orphan.webp'), file(OLD, 'mine.webp')].sort(),
  );
});

Deno.test('a missing setup answers 500 without touching anything', async () => {
  const { handler } = setup(campus(), {
    store: () => Promise.reject(new Error('SUPABASE_URL is not set')),
  });
  const response = await call(handler);
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'not configured' });
});

Deno.test('when the candidates cannot be read the run fails as a whole', async () => {
  const store = campus();
  store.candidates = () => Promise.reject(new Error('connection refused'));
  const { handler } = setup(store);

  assert.equal((await call(handler)).status, 500);
  assert.equal(store.files.size, 6);
  assert.deepStrictEqual(store.calls, []);
});
