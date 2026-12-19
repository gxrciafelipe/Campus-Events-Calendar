import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Providers } from '../../app/providers';
import { createQueryClient } from '../../lib/queryClient';
import { createSupabaseMock, makeSession } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { useSignOut } from './useSignOut';

const ENDPOINT = 'https://push.example.test/send/abc';

/** A browser subscribed to push reminders for whoever is signed in. */
function installSubscribedBrowser(
  unsubscribe: () => Promise<boolean> = () => Promise.resolve(true),
) {
  const spy = vi.fn(unsubscribe);
  const subscription = { endpoint: ENDPOINT, unsubscribe: spy };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      getRegistration: () =>
        Promise.resolve({ pushManager: { getSubscription: () => Promise.resolve(subscription) } }),
    },
  });
  return spy;
}

function renderSignOut(options: SupabaseMockOptions = {}) {
  const mock = createSupabaseMock({ initialSession: makeSession(), ...options });
  const queryClient = createQueryClient();
  queryClient.setQueryData(['profile', 'badges', 'user-1'], []);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Providers client={mock.client} queryClient={queryClient}>
      {children}
    </Providers>
  );
  const { result } = renderHook(() => useSignOut(), { wrapper });
  return { result, mock, queryClient };
}

afterEach(() => {
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('useSignOut', () => {
  it("stops this browser's reminders before signing out, then clears the cache", async () => {
    const unsubscribe = installSubscribedBrowser();
    const { result, mock, queryClient } = renderSignOut();

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mock.deleteCalls).toEqual([
      { table: 'push_subscriptions', filters: [['endpoint', ENDPOINT]] },
    ]);
    // The row can only be deleted while signed in, so both come first.
    const [unsubscribedAt] = unsubscribe.mock.invocationCallOrder;
    const [signedOutAt] = mock.signOut.mock.invocationCallOrder;
    expect(unsubscribedAt).toBeLessThan(signedOutAt ?? 0);
    expect(queryClient.getQueryCache().getAll()).toEqual([]);
  });

  it('signs out even when the reminders cannot be stopped', async () => {
    installSubscribedBrowser(() => Promise.reject(new Error('offline')));
    const { result, mock } = renderSignOut({
      deletes: { push_subscriptions: { data: null, error: { message: 'offline' } } },
    });

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mock.signOut).toHaveBeenCalledTimes(1);
  });

  it('signs out as before in a browser without push', async () => {
    const { result, mock } = renderSignOut();

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mock.deleteCalls).toEqual([]);
    expect(mock.signOut).toHaveBeenCalledTimes(1);
  });

  it('reports a failed sign-out', async () => {
    const { result } = renderSignOut({ authErrors: { signOut: { message: 'network' } } });

    act(() => result.current.mutate());

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
