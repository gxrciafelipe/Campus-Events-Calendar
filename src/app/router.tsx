import { createBrowserRouter, Navigate } from 'react-router';
import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { PrivacyPage } from '../features/about/PrivacyPage';
import { AuthCallbackPage, RequireAdmin, RequireSession, SignInPage } from '../features/auth';
import {
  CalendarLayout,
  CurrentMonthRedirect,
  DayView,
  MonthView,
  WeekView,
} from '../features/calendar';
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
          { path: '/month/:ym', element: <MonthView /> },
          { path: '/week/:ymd', element: <WeekView /> },
          { path: '/day/:ymd', element: <DayView /> },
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
            path: '/admin/*',
            element: (
              <PlaceholderPage
                title="Admin"
                message="Admin tools are not built yet. Check back soon."
              />
            ),
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
