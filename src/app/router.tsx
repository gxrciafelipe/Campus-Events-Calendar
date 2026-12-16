import { createBrowserRouter, Navigate } from 'react-router';
import type { RouteObject } from 'react-router';
import { AboutPage } from '../features/about/AboutPage';
import { PrivacyPage } from '../features/about/PrivacyPage';
import { AuthCallbackPage, SignInPage } from '../features/auth';
import { CalendarPlaceholder } from './CalendarPlaceholder';
import { Layout } from './Layout';
import { NotFound } from './NotFound';

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { path: '/', element: <CalendarPlaceholder /> },
      { path: '/about', element: <AboutPage /> },
      { path: '/privacy', element: <PrivacyPage /> },
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/auth/callback', element: <AuthCallbackPage /> },
      { path: '/sign-up', element: <Navigate to="/sign-in" replace /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export function createAppRouter() {
  return createBrowserRouter(routes);
}
