import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSupabase } from '../auth';
import { detectPushSupport, decodeVapidKey } from './pushSupport';
import { notificationKeys, usePushEnabled, useUserId } from './queries';
import type { PushSupport } from './pushSupport';

export type PushStatus =
  /** Still reading the saved setting or this browser's subscription. */
  'loading' | 'error' | 'unsupported' | 'ios-install' | 'denied' | 'off' | 'on';

const UNIQUE_VIOLATION = '23505';

function vapidKey(): string | null {
  const value: unknown = import.meta.env.VITE_VAPID_PUBLIC_KEY;
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

function permissionState(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'default' : Notification.permission;
}

/**
 * Same-day push reminders for this browser: whether they are on, and the two ways to change that.
 * The permission prompt appears only inside `enable`, which a click calls, never on load.
 */
export function usePushSubscription() {
  const client = useSupabase();
  const queryClient = useQueryClient();
  const userId = useUserId();
  const [support] = useState<PushSupport>(() =>
    vapidKey() === null ? 'unsupported' : detectPushSupport(),
  );
  const [permission, setPermission] = useState<NotificationPermission>(permissionState);

  const enabled = usePushEnabled();
  const device = useQuery<string | null, Error>({
    queryKey: notificationKeys.device,
    enabled: support === 'supported',
    queryFn: async () => (await currentSubscription())?.endpoint ?? null,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const writeSetting = async (pushEnabled: boolean) => {
    if (userId === null) throw new Error('Not signed in');
    // Only push_enabled is sent: clients may not write user_id, which the database fills in with
    // the signed-in user. The conflict target still finds the person's existing row.
    const { error } = await client
      .from('notification_settings')
      .upsert({ push_enabled: pushEnabled }, { onConflict: 'user_id' });
    if (error) throw new Error(error.message);
  };

  const enable = useMutation<undefined, Error>({
    // Fail at once while offline instead of waiting for a connection.
    networkMode: 'always',
    mutationFn: async () => {
      const key = vapidKey();
      if (key === null) throw new Error('Reminders are not set up');
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') return undefined;

      const registration = await navigator.serviceWorker.ready;
      const subscription =
        (await registration.pushManager.getSubscription()) ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(key),
        }));
      try {
        const { endpoint, keys } = subscription.toJSON();
        if (endpoint === undefined || keys?.p256dh === undefined || keys.auth === undefined) {
          throw new Error('The browser gave an incomplete subscription');
        }
        const { error } = await client
          .from('push_subscriptions')
          .insert({ endpoint, p256dh: keys.p256dh, auth_key: keys.auth });
        // The same browser subscribing twice is fine: the row is already there.
        if (error && error.code !== UNIQUE_VIOLATION) throw new Error(error.message);
        await writeSetting(true);
      } catch (error) {
        // Do not leave a browser subscription the server knows nothing about.
        await subscription.unsubscribe();
        throw error;
      }
      return undefined;
    },
    onSettled: refresh,
  });

  const disable = useMutation<undefined, Error>({
    networkMode: 'always',
    mutationFn: async () => {
      const subscription = await currentSubscription();
      if (subscription !== null) {
        const { error } = await client
          .from('push_subscriptions')
          .delete()
          .eq('endpoint', subscription.endpoint);
        if (error) throw new Error(error.message);
      }
      await writeSetting(false);
      await subscription?.unsubscribe();
      return undefined;
    },
    onSettled: refresh,
  });

  let status: PushStatus;
  if (support !== 'supported') status = support;
  else if (enabled.isError || device.isError) status = 'error';
  else if (enabled.isPending || device.isPending) status = 'loading';
  else if (enabled.data && device.data !== null && permission === 'granted') status = 'on';
  else if (permission === 'denied') status = 'denied';
  else status = 'off';

  return {
    status,
    enable: () => enable.mutate(),
    disable: () => disable.mutate(),
    isSaving: enable.isPending || disable.isPending,
    error: enable.isError ? ('enable' as const) : disable.isError ? ('disable' as const) : null,
    retry: () => {
      void enabled.refetch();
      void device.refetch();
    },
  };
}
