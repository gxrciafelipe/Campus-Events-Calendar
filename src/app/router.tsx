import { createBrowserRouter, Navigate } from 'react-router';
import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { PrivacyPage } from '../features/about/PrivacyPage';
import {
  AdminLayout,
  EventFormPage,
  EventsPage,
  OrganizationsPage,
  UsersPage,
} from '../features/admin';
import { AuthCallbackPage, RequireAdmin, RequireSession, SignInPage } from '../features/auth';
import { CalendarLayout, CurrentMonthRedirect, EventDialogRoute } from '../features/calendar';
import { Layout } from './Layout';
import { NotFound } from './NotFound';
import { PlaceholderPage } from './PlaceholderPage';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <CurrentMonthRedirect /> },
      {
        element: <CalendarLayout />,
        children: [
          // The layout renders these views itself, so the event dialog can sit over them.
          { path: '/month/:ym' },
          { path: '/week/:ymd' },
          { path: '/day/:ymd' },
          { path: '/event/:id', element: <EventDialogRoute /> },
        ],
      },
      { path: '/about', element: <AboutPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '/sign-up', element: <Navigate to="/sign-in" replace /> },
      {
        element: <RequireSession />,
        children: [
          {
            path: '/profile',
            element: (
              <PlaceholderPage
                title="Profile"
                message="Your profile is not built yet. Check back soon."
              />
            ),
          },
        ],
      },
      {
        element: <RequireAdmin fallback={<NotFound />} />,
        children: [
          {
            path: '/admin',
            element: <AdminLayout />,
            children: [
              { index: true, element: <Navigate to="/admin/organizations" replace /> },
              { path: 'organizations', element: <OrganizationsPage /> },
              { path: 'users', element: <UsersPage /> },
              { path: 'events', element: <EventsPage /> },
              { path: 'events/new', element: <EventFormPage /> },
              { path: 'events/:id', element: <EventFormPage /> },
            ],
          },
          { path: '/admin/*', element: <NotFound /> },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
