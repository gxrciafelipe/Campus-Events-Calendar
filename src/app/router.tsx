import { Suspense } from 'react';
import type { ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { PrivacyPage } from '../features/about/PrivacyPage';
import { RequireAdmin, RequireSession } from '../features/auth';
import { CalendarLayout, CurrentMonthRedirect } from '../features/calendar';
import { RequireMember } from '../features/orgs';
import { Layout } from './Layout';
import {
  AdminLayout,
  AttendeesPage,
  AuthCallbackPage,
  CheckInPage,
  EventDialogRoute,
  EventFormPage,
  EventsPage,
  InstagramPostsPage,
  OrganizationsPage,
  OrgEventEditPage,
  OrgEventNewPage,
  OrgEventsPage,
  OrgsLayout,
  PersonPage,
  ProfilePage,
  ReportsPage,
  SignInPage,
  UsersPage,
} from './lazyRoutes';
import { NotFound } from './NotFound';
import {
  AdminSkeleton,
  FormSkeleton,
  ListSkeleton,
  OrgsSkeleton,
  PageSkeleton,
  ProfileSkeleton,
} from './RouteSkeletons';

/** Shows a skeleton shaped like the page while its chunk loads. */
function withSkeleton(page: ReactNode, skeleton: ReactNode) {
  return <Suspense fallback={skeleton}>{page}</Suspense>;
}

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
          { path: '/event/:id', element: withSkeleton(<EventDialogRoute />, null) },
        ],
      },
      { path: '/about', element: <AboutPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/sign-in', element: withSkeleton(<SignInPage />, <PageSkeleton />) },
      { path: '/auth/callback', element: withSkeleton(<AuthCallbackPage />, <PageSkeleton />) },
      { path: '/sign-up', element: <Navigate to="/sign-in" replace /> },
      {
        element: <RequireSession />,
        children: [
          { path: '/profile', element: withSkeleton(<ProfilePage />, <ProfileSkeleton />) },
          { path: '/people/:id', element: withSkeleton(<PersonPage />, <PageSkeleton />) },
          {
            path: '/orgs',
            element: <RequireMember fallback={<NotFound />} />,
            children: [
              {
                element: withSkeleton(<OrgsLayout />, <OrgsSkeleton />),
                children: [
                  // The layout sends `/orgs` on to the user's first organization.
                  { index: true },
                  {
                    path: ':orgId/events',
                    element: withSkeleton(<OrgEventsPage />, <ListSkeleton />),
                  },
                  {
                    path: ':orgId/events/new',
                    element: withSkeleton(<OrgEventNewPage />, <FormSkeleton />),
                  },
                  {
                    path: ':orgId/events/:eventId/attendees',
                    element: withSkeleton(
                      <AttendeesPage notFound={<NotFound />} />,
                      <ListSkeleton />,
                    ),
                  },
                  {
                    path: ':orgId/events/:eventId/check-in',
                    element: withSkeleton(
                      <CheckInPage notFound={<NotFound />} />,
                      <ListSkeleton />,
                    ),
                  },
                  {
                    path: ':orgId/events/:eventId',
                    element: withSkeleton(<OrgEventEditPage />, <FormSkeleton />),
                  },
                ],
              },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
      {
        element: <RequireAdmin fallback={<NotFound />} />,
        children: [
          {
            path: '/admin',
            element: withSkeleton(<AdminLayout />, <AdminSkeleton />),
            children: [
              { index: true, element: <Navigate to="/admin/organizations" replace /> },
              {
                path: 'organizations',
                element: withSkeleton(<OrganizationsPage />, <ListSkeleton />),
              },
              { path: 'users', element: withSkeleton(<UsersPage />, <ListSkeleton />) },
              { path: 'events', element: withSkeleton(<EventsPage />, <ListSkeleton />) },
              { path: 'events/new', element: withSkeleton(<EventFormPage />, <FormSkeleton />) },
              { path: 'events/:id', element: withSkeleton(<EventFormPage />, <FormSkeleton />) },
              { path: 'reports', element: withSkeleton(<ReportsPage />, <ListSkeleton />) },
              {
                path: 'instagram',
                element: withSkeleton(<InstagramPostsPage />, <ListSkeleton />),
              },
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
