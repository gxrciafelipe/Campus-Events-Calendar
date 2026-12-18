import { useProfile, useSession } from '../auth';

/**
 * Whether the signed-in user is a host of the event or an admin, the only people who get check-in
 * controls. False while loading. This only decides what the screen shows: the database lets
 * nobody else mark or undo attendance.
 */
export function useCanCheckIn(event: { hosts: ReadonlyArray<{ user_id: string }> } | undefined) {
  const session = useSession();
  const profile = useProfile();
  if (!event || session.status !== 'signed-in') return false;
  return (
    event.hosts.some((host) => host.user_id === session.user.id) || profile.data?.role === 'admin'
  );
}
