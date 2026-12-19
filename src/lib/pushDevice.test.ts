import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSupabaseMock } from '../test/supabaseMock';
import type { WriteResult } from '../test/supabaseMock';
import { FORGET_PUSH_TIMEOUT_MS, forgetThisBrowsersPush } from './pushDevice';

const ENDPOINT = 'https://push.example.test/send/abc';

/**
 * A browser whose service worker registration is `registration`: `'none'` for no worker, `'no-push'`
 * for a worker without the Push API, otherwise a push manager holding `subscription`.
 */
function installBrowser(
  registration: 'none' | 'no-push' | { subscription: PushSubscription | null },
) {
  const value =
    registration === 'none'
      ? undefined
      : registration === 'no-push'
        ? {}
        : { pushManager: { getSubscription: () => Promise.resolve(registration.subscription) } };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { getRegistration: () => Promise.resolve(value) },
  });
}

function makeSubscription(unsubscribe: () => Promise<boolean> = () => Promise.resolve(true)) {
  const spy = vi.fn(unsubscribe);
  return {
    subscription: { endpoint: ENDPOINT, unsubscribe: spy } as unknown as PushSubscription,
    unsubscribe: spy,
  };
}

function client(deleteResult?: WriteResult) {
  return createSupabaseMock(
    deleteResult === undefined ? {} : { deletes: { push_subscriptions: deleteResult } },
  );
}

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('forgetThisBrowsersPush', () => {
  it.each<[string, () => void]>([
    ['no service worker API', () => {}],
    ['no registered worker', () => installBrowser('none')],
    ['no Push API', () => installBrowser('no-push')],
    ['no subscription', () => installBrowser({ subscription: null })],
  ])('with %s, does nothing', async (_label, install) => {
    install();
    const mock = client();

    await forgetThisBrowsersPush(mock.client);

    expect(mock.deleteCalls).toEqual([]);
  });

  it("deletes this browser's row, then unsubscribes it", async () => {
    const { subscription, unsubscribe } = makeSubscription();
    installBrowser({ subscription });
    const mock = client();

    await forgetThisBrowsersPush(mock.client);

    expect(mock.deleteCalls).toEqual([
      { table: 'push_subscriptions', filters: [['endpoint', ENDPOINT]] },
    ]);
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it.each<[string, WriteResult]>([
    ['is refused', { data: null, error: { message: 'boom' } }],
    ['throws', () => Promise.reject(new Error('Failed to fetch'))],
  ])('still unsubscribes when deleting the row %s', async (_label, result) => {
    const { subscription, unsubscribe } = makeSubscription();
    installBrowser({ subscription });

    await forgetThisBrowsersPush(client(result).client);

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('never throws, even when unsubscribing fails', async () => {
    const { subscription } = makeSubscription(() => Promise.reject(new Error('offline')));
    installBrowser({ subscription });

    await expect(forgetThisBrowsersPush(client().client)).resolves.toBeUndefined();
  });

  it('gives up after the timeout when the browser never answers', async () => {
    vi.useFakeTimers();
    const { subscription } = makeSubscription(() => new Promise<boolean>(() => {}));
    installBrowser({ subscription });

    const done = vi.fn();
    void forgetThisBrowsersPush(client().client).then(done);

    await vi.advanceTimersByTimeAsync(FORGET_PUSH_TIMEOUT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledTimes(1);
  });
});
