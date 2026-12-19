import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { NotificationSettings } from './NotificationSettings';

const LABEL = 'Push reminders on the day';
const ENDPOINT = 'https://push.example.test/send/abc';
const KEY =
  'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U';

const ok = (data: unknown) => ({ data, error: null });

interface Browser {
  subscription: PushSubscription | null;
  subscribe: ReturnType<typeof vi.fn>;
  unsubscribe: ReturnType<typeof vi.fn>;
  requestPermission: ReturnType<typeof vi.fn>;
}

function makeSubscription(unsubscribe: () => Promise<boolean>): PushSubscription {
  return {
    endpoint: ENDPOINT,
    toJSON: () => ({ endpoint: ENDPOINT, keys: { p256dh: 'p256dh-key', auth: 'auth-key' } }),
    unsubscribe,
  } as unknown as PushSubscription;
}

/** A browser with the Push API. `existing` is a subscription it already holds. */
function installBrowser(options: {
  permission?: NotificationPermission;
  existing?: boolean;
  requestResult?: NotificationPermission;
}): Browser {
  const unsubscribe = vi.fn(() => Promise.resolve(true));
  const browser: Browser = {
    subscription: options.existing ? makeSubscription(unsubscribe) : null,
    subscribe: vi.fn(),
    unsubscribe,
    requestPermission: vi.fn(() => Promise.resolve(options.requestResult ?? 'granted')),
  };
  browser.subscribe.mockImplementation(() => {
    browser.subscription = makeSubscription(unsubscribe);
    return Promise.resolve(browser.subscription);
  });
  const registration = {
    pushManager: {
      getSubscription: () => Promise.resolve(browser.subscription),
      subscribe: browser.subscribe,
    },
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve(registration) },
  });
  vi.stubGlobal('PushManager', function PushManager() {});
  vi.stubGlobal(
    'Notification',
    Object.assign(function Notification() {}, {
      permission: options.permission ?? 'default',
      requestPermission: browser.requestPermission,
    }),
  );
  return browser;
}

/** Settings the way the database keeps them: an upsert changes what the next read returns. */
function renderSettings(supabase: SupabaseMockOptions = {}) {
  let saved: boolean | null = null;
  return renderWithProviders(<NotificationSettings />, {
    supabase: {
      initialSession: makeSession(makeUser({ id: 'user-1' })),
      tables: {
        get notification_settings() {
          return ok(saved === null ? null : { push_enabled: saved });
        },
      },
      upserts: {
        notification_settings: () => {
          saved = true;
          return Promise.resolve(ok(null));
        },
      },
      ...supabase,
    },
  });
}

beforeEach(() => {
  vi.stubEnv('VITE_VAPID_PUBLIC_KEY', KEY);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('NotificationSettings', () => {
  it('is off by default and does not ask for permission on load', async () => {
    const browser = installBrowser({});
    renderSettings();

    expect(await screen.findByRole('checkbox', { name: LABEL })).not.toBeChecked();
    expect(browser.requestPermission).not.toHaveBeenCalled();
    expect(browser.subscribe).not.toHaveBeenCalled();
  });

  it('asks for permission only after the toggle is turned on, then saves the subscription', async () => {
    const browser = installBrowser({});
    const { mock } = renderSettings();

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    await waitFor(() => expect(screen.getByRole('checkbox', { name: LABEL })).toBeChecked());
    expect(browser.requestPermission).toHaveBeenCalledOnce();
    expect(browser.subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ userVisibleOnly: true }),
    );
    expect(mock.insertCalls).toEqual([
      ['push_subscriptions', { endpoint: ENDPOINT, p256dh: 'p256dh-key', auth_key: 'auth-key' }],
    ]);
    expect(mock.upsertCalls).toEqual([
      [
        'notification_settings',
        { user_id: 'user-1', push_enabled: true },
        { onConflict: 'user_id' },
      ],
    ]);
  });

  it('shows the saved setting when this browser is subscribed', async () => {
    installBrowser({ permission: 'granted', existing: true });
    renderSettings({ tables: { notification_settings: ok({ push_enabled: true }) } });

    expect(await screen.findByRole('checkbox', { name: LABEL })).toBeChecked();
  });

  it('turning it off deletes the subscription row and unsubscribes the browser', async () => {
    const browser = installBrowser({ permission: 'granted', existing: true });
    const { mock } = renderSettings({
      tables: { notification_settings: ok({ push_enabled: true }) },
    });

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    await waitFor(() => expect(browser.unsubscribe).toHaveBeenCalled());
    expect(mock.deleteCalls).toEqual([
      { table: 'push_subscriptions', filters: [['endpoint', ENDPOINT]] },
    ]);
    expect(mock.upsertCalls[0]?.[1]).toEqual({ user_id: 'user-1', push_enabled: false });
  });

  it('stays off and says how to re-enable when permission was refused earlier', async () => {
    const browser = installBrowser({ permission: 'denied' });
    renderSettings();

    const box = await screen.findByRole('checkbox', { name: LABEL });
    expect(box).toBeDisabled();
    expect(box).not.toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "allow notifications for it in your browser's site settings",
    );
    expect(browser.requestPermission).not.toHaveBeenCalled();
  });

  it('turns back to off and explains when the person refuses the prompt', async () => {
    const browser = installBrowser({ requestResult: 'denied' });
    const { mock } = renderSettings();

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications are blocked');
    expect(browser.subscribe).not.toHaveBeenCalled();
    expect(mock.insertCalls).toEqual([]);
  });

  it('drops the browser subscription and says so when saving fails', async () => {
    const browser = installBrowser({});
    renderSettings({
      inserts: { push_subscriptions: { data: null, error: { message: 'boom' } } },
    });

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't turn reminders on. Try again.",
    );
    expect(browser.unsubscribe).toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: LABEL })).not.toBeChecked();
  });

  it('accepts a subscription row that is already saved', async () => {
    installBrowser({});
    renderSettings({
      inserts: { push_subscriptions: { data: null, error: { message: 'dup', code: '23505' } } },
    });

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    await waitFor(() => expect(screen.getByRole('checkbox', { name: LABEL })).toBeChecked());
  });

  it('replaces the toggle with install steps on iOS in a browser tab', async () => {
    installBrowser({});
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS) Safari/604.1',
    );
    renderSettings();

    expect(await screen.findByText('Add to Home Screen to get reminders.')).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('says plainly when the browser cannot do push', async () => {
    renderSettings();

    expect(
      await screen.findByText('Reminders are not available in this browser.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('shows an error with a retry when the setting cannot be read', async () => {
    installBrowser({});
    renderSettings({ tables: { notification_settings: { data: null, error: { message: 'x' } } } });

    expect(await screen.findByText("Couldn't load your reminder settings.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});
