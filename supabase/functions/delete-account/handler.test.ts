import assert from 'node:assert/strict';
import {
  type AccountStore,
  type BlockingEvent,
  createHandler,
  type HandlerOptions,
} from './handler.ts';

const DEE = 'dee-account';
const HAL = 'hal-account';
const DEE_TOKEN = 'token-of-dee';
const HAL_TOKEN = 'token-of-hal';

const ALONE: BlockingEvent = {
  id: 'event-alone',
  title: 'Movie night',
  startsAt: '2026-12-20T23:00:00+00:00',
};
const ALSO_ALONE: BlockingEvent = {
  id: 'event-also-alone',
  title: 'Trivia',
  startsAt: '2026-12-22T23:00:00+00:00',
};

/**
 * An in-memory project: tokens the Auth server would accept, accounts, and the events each account
 * hosts alone. Deleting an account that still hosts an event alone fails, as the database trigger
 * does.
 */
class FakeStore implements AccountStore {
  tokens = new Map([
    [DEE_TOKEN, DEE],
    [HAL_TOKEN, HAL],
  ]);
  accounts = new Set([DEE, HAL]);
  blocking = new Map<string, BlockingEvent[]>();
  /** Every call, in order. */
  calls: string[] = [];
  /** Runs inside deleteAccount before it deletes, to change things "in the meantime". */
  beforeDelete: () => void = () => {};
  authDown = false;

  accountFromToken(token: string): Promise<string | null> {
    this.calls.push('token');
    if (this.authDown) return Promise.reject(new Error('auth server unavailable'));
    return Promise.resolve(this.tokens.get(token) ?? null);
  }

  blockingEvents(accountId: string): Promise<BlockingEvent[]> {
    this.calls.push(`blocking ${accountId}`);
    return Promise.resolve(this.blocking.get(accountId) ?? []);
  }

  deleteAccount(accountId: string): Promise<void> {
    this.calls.push(`delete ${accountId}`);
    this.beforeDelete();
    if ((this.blocking.get(accountId) ?? []).length > 0) {
      return Promise.reject(new Error('Database error deleting user'));
    }
    this.accounts.delete(accountId);
    for (const [token, account] of this.tokens)
      if (account === accountId) this.tokens.delete(token);
    return Promise.resolve();
  }
}

function setup(store: AccountStore, overrides: Partial<HandlerOptions> = {}) {
  let built = 0;
  const handler = createHandler({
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
  init: { authorization?: string | null; method?: string; body?: string } = {},
) {
  const headers = new Headers();
  const authorization =
    init.authorization === undefined ? `Bearer ${DEE_TOKEN}` : init.authorization;
  if (authorization !== null) headers.set('Authorization', authorization);
  const method = init.method ?? 'POST';
  return handler(
    new Request('http://localhost/delete-account', {
      method,
      headers,
      body: method === 'POST' ? (init.body ?? '{}') : undefined,
    }),
  );
}

Deno.test(
  'a call without a bearer token is refused with 401 before anything is built',
  async () => {
    const store = new FakeStore();
    const { handler, built } = setup(store);

    for (const authorization of [null, '', 'Bearer', 'Bearer ', `Basic ${DEE_TOKEN}`, DEE_TOKEN]) {
      const response = await call(handler, { authorization });
      assert.equal(response.status, 401, `authorization ${String(authorization)}`);
      assert.deepStrictEqual(await response.json(), { error: 'unauthorized' });
    }
    assert.equal(built(), 0, 'the project is never touched');
    assert.deepStrictEqual([...store.accounts], [DEE, HAL]);
  },
);

Deno.test('a token the Auth server does not accept is refused with 401', async () => {
  const store = new FakeStore();
  const { handler } = setup(store);

  for (const token of ['expired-or-forged', 'the-anon-key', 'the-service-role-key']) {
    const response = await call(handler, { authorization: `Bearer ${token}` });
    assert.equal(response.status, 401, token);
    assert.deepStrictEqual(await response.json(), { error: 'unauthorized' });
  }
  assert.deepStrictEqual(store.calls, ['token', 'token', 'token'], 'nothing past the token check');
  assert.deepStrictEqual([...store.accounts], [DEE, HAL]);
});

Deno.test("deletes the caller's own account and answers 200", async () => {
  const store = new FakeStore();
  const { handler } = setup(store);

  const response = await call(handler);
  assert.equal(response.status, 200);
  assert.deepStrictEqual(await response.json(), { status: 'deleted' });
  assert.deepStrictEqual(store.calls, ['token', `blocking ${DEE}`, `delete ${DEE}`]);
  assert.deepStrictEqual([...store.accounts], [HAL]);
});

Deno.test('the account comes only from the token, never from the body', async () => {
  const store = new FakeStore();
  const { handler } = setup(store);

  const response = await call(handler, {
    authorization: `bearer ${HAL_TOKEN}`,
    body: JSON.stringify({ user_id: DEE, account_id: DEE, id: DEE }),
  });
  assert.equal(response.status, 200);
  assert.deepStrictEqual([...store.accounts], [DEE], 'Hal, who called, is gone; Dee is not');
  assert.ok(!store.calls.includes(`delete ${DEE}`));
});

Deno.test('a used token cannot delete a second time', async () => {
  const store = new FakeStore();
  const { handler } = setup(store);

  assert.equal((await call(handler)).status, 200);
  assert.equal((await call(handler)).status, 401);
});

Deno.test('the only host of an upcoming published event is refused with 409', async () => {
  const store = new FakeStore();
  store.blocking.set(DEE, [ALONE]);
  const { handler } = setup(store);

  const response = await call(handler);
  assert.equal(response.status, 409);
  assert.deepStrictEqual(await response.json(), {
    error: 'only_host',
    message:
      "You're the only host of an upcoming event. Add another host or cancel it first, then delete your account.",
    events: [ALONE],
  });
  assert.ok(!store.calls.includes(`delete ${DEE}`), 'no delete is tried');
  assert.ok(store.accounts.has(DEE));
});

Deno.test('the refusal names every such event', async () => {
  const store = new FakeStore();
  store.blocking.set(DEE, [ALONE, ALSO_ALONE]);
  const { handler } = setup(store);

  const body = await (await call(handler)).json();
  assert.equal(
    body.message,
    "You're the only host of 2 upcoming events. Add another host or cancel them first, then delete your account.",
  );
  assert.deepStrictEqual(body.events, [ALONE, ALSO_ALONE]);
});

Deno.test('made the only host between the check and the delete: still a 409', async () => {
  const store = new FakeStore();
  store.beforeDelete = () => store.blocking.set(DEE, [ALONE]);
  const { handler } = setup(store);

  const response = await call(handler);
  assert.equal(response.status, 409);
  assert.deepStrictEqual((await response.json()).events, [ALONE]);
  assert.ok(store.accounts.has(DEE));
});

Deno.test('a delete that fails for another reason answers 500', async () => {
  const store = new FakeStore();
  store.deleteAccount = () => Promise.reject(new Error('connection reset'));
  const { handler } = setup(store);

  const response = await call(handler);
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'delete failed' });
});

Deno.test('when the Auth server or the database cannot answer, nothing is deleted', async () => {
  const authDown = new FakeStore();
  authDown.authDown = true;
  assert.equal((await call(setup(authDown).handler)).status, 500);
  assert.ok(!authDown.calls.some((entry) => entry.startsWith('delete')));

  const dbDown = new FakeStore();
  dbDown.blockingEvents = () => Promise.reject(new Error('connection refused'));
  const response = await call(setup(dbDown).handler);
  assert.equal(response.status, 500);
  assert.ok(!dbDown.calls.some((entry) => entry.startsWith('delete')));
  assert.ok(dbDown.accounts.has(DEE));
});

Deno.test('a missing setup answers 500 without touching anything', async () => {
  const { handler } = setup(new FakeStore(), {
    store: () => Promise.reject(new Error('SUPABASE_URL is not set')),
  });
  const response = await call(handler);
  assert.equal(response.status, 500);
  assert.deepStrictEqual(await response.json(), { error: 'not configured' });
});

Deno.test('only POST deletes; the browser preflight is answered', async () => {
  const store = new FakeStore();
  const { handler, built } = setup(store);

  const preflight = await call(handler, { method: 'OPTIONS', authorization: null });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(preflight.headers.get('Access-Control-Allow-Headers') ?? '', /authorization/);

  for (const method of ['GET', 'DELETE', 'PUT']) {
    assert.equal((await call(handler, { method })).status, 405, method);
  }
  assert.equal(built(), 0);
  assert.deepStrictEqual([...store.accounts], [DEE, HAL]);
});

Deno.test('every answer lets the browser read it', async () => {
  const store = new FakeStore();
  store.blocking.set(HAL, [ALONE]);
  const { handler } = setup(store);

  for (const authorization of [null, `Bearer ${HAL_TOKEN}`, `Bearer ${DEE_TOKEN}`]) {
    const response = await call(handler, { authorization });
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
    await response.body?.cancel();
  }
});
