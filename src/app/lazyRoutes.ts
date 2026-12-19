import { lazy } from 'react';

// Everything below loads on demand, one chunk per area, so the calendar's first load stays small.
// Each page is imported by file, never through its feature's index: a static import anywhere
// else would put it back in the entry chunk.

const loadEventDialogRoute = () =>
  import('../features/calendar/EventDialogRoute').then((m) => ({ default: m.EventDialogRoute }));

export const SignInPage = lazy(() =>
  import('../features/auth/SignInPage').then((m) => ({ default: m.SignInPage })),
);
export const AuthCallbackPage = lazy(() =>
  import('../features/auth/AuthCallbackPage').then((m) => ({ default: m.AuthCallbackPage })),
);
export const ProfilePage = lazy(() =>
  import('../features/profile/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
export const PersonPage = lazy(() =>
  import('../features/profile/PersonPage').then((m) => ({ default: m.PersonPage })),
);
export const AdminLayout = lazy(() =>
  import('../features/admin/AdminLayout').then((m) => ({ default: m.AdminLayout })),
);
export const OrganizationsPage = lazy(() =>
  import('../features/admin/OrganizationsPage').then((m) => ({ default: m.OrganizationsPage })),
);
export const UsersPage = lazy(() =>
  import('../features/admin/UsersPage').then((m) => ({ default: m.UsersPage })),
);
export const EventsPage = lazy(() =>
  import('../features/admin/EventsPage').then((m) => ({ default: m.EventsPage })),
);
export const ReportsPage = lazy(() =>
  import('../features/admin/ReportsPage').then((m) => ({ default: m.ReportsPage })),
);
export const InstagramPostsPage = lazy(() =>
  import('../features/admin/InstagramPostsPage').then((m) => ({ default: m.InstagramPostsPage })),
);
export const EventFormPage = lazy(() =>
  import('../features/admin/EventFormPage').then((m) => ({ default: m.EventFormPage })),
);
export const OrgsLayout = lazy(() =>
  import('../features/orgs/OrgsLayout').then((m) => ({ default: m.OrgsLayout })),
);
export const OrgEventsPage = lazy(() =>
  import('../features/orgs/OrgEventsPage').then((m) => ({ default: m.OrgEventsPage })),
);
export const OrgEventNewPage = lazy(() =>
  import('../features/orgs/OrgEventNewPage').then((m) => ({ default: m.OrgEventNewPage })),
);
export const OrgEventEditPage = lazy(() =>
  import('../features/orgs/OrgEventEditPage').then((m) => ({ default: m.OrgEventEditPage })),
);
export const AttendeesPage = lazy(() =>
  import('../features/orgs/AttendeesPage').then((m) => ({ default: m.AttendeesPage })),
);
export const CheckInPage = lazy(() =>
  import('../features/attendance/CheckInPage').then((m) => ({ default: m.CheckInPage })),
);
export const EventDialogRoute = lazy(loadEventDialogRoute);

/**
 * Fetches the event dialog's code once the calendar is on screen and the browser is idle, so the
 * first tap on an event opens the dialog at once instead of after a download. Safe to call twice.
 */
export function prefetchEventDialog(): void {
  void loadEventDialogRoute().catch(() => {
    // Offline or a stale deploy: opening the dialog will try again and report the failure then.
  });
}
