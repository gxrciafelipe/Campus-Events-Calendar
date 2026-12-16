import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import type { InitialEntry } from 'react-router';
import { INDEPENDENCE_NOTICE } from '../../lib/config';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { readReturnPath } from './returnPath';
import { SignInPage } from './SignInPage';

function renderSignIn(supabase: SupabaseMockOptions, entry: InitialEntry = '/sign-in') {
  const router = createMemoryRouter(
    [
      { path: '/sign-in', element: <SignInPage /> },
      { path: '/auth/callback', element: <p>callback page</p> },
    ],
    { initialEntries: [entry] },
  );
  return renderWithProviders(<RouterProvider router={router} />, { supabase });
}

const confirmedSession = makeSession(
  makeUser({ email: 'ada@example.com', user_metadata: { display_name_confirmed: true } }),
);

describe('SignInPage, signed out', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('offers one Continue with Google button and the independence notice, and nothing for passwords', async () => {
    renderSignIn({ initialSession: null });
    const button = await screen.findByRole('button', { name: 'Continue with Google' });
    expect(screen.getAllByRole('button')).toEqual([button]);
    expect(screen.getByText(INDEPENDENCE_NOTICE)).toBeInTheDocument();
    expect(screen.queryByLabelText(/password/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /sign up|forgot|reset/i })).not.toBeInTheDocument();
  });

  it('starts Google OAuth with the callback page as the redirect', async () => {
    const { mock } = renderSignIn({ initialSession: null });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalledTimes(1));
    expect(mock.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  });

  it('remembers the page the user came from', async () => {
    const { mock } = renderSignIn(
      { initialSession: null },
      { pathname: '/sign-in', state: { from: '/about' } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalled());
    expect(readReturnPath()).toBe('/about');
  });

  it('ignores a return path that points off the site', async () => {
    const { mock } = renderSignIn(
      { initialSession: null },
      { pathname: '/sign-in', state: { from: 'https://evil.example/' } },
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalled());
    expect(readReturnPath()).toBe('/');
  });

  it('says what went wrong when Google sign-in cannot start, and lets the user retry', async () => {
    const { mock } = renderSignIn({
      initialSession: null,
      authErrors: { signInWithOAuth: { message: 'network' } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Continue with Google' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't start Google sign-in. Check your connection and try again.",
    );
    fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
    await waitFor(() => expect(mock.signInWithOAuth).toHaveBeenCalledTimes(2));
  });
});

describe('SignInPage, signed in', () => {
  it('shows who is signed in and signs out, clearing cached user data', async () => {
    const { mock, queryClient } = renderSignIn({ initialSession: confirmedSession });
    queryClient.setQueryData(['auth', 'profile', 'user-1'], { display_name: 'Ada' });

    expect(await screen.findByText('Signed in as ada@example.com.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(mock.signOut).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(queryClient.getQueryData(['auth', 'profile', 'user-1'])).toBeUndefined(),
    );
  });

  it('keeps the user signed in and says so when sign out fails', async () => {
    const { queryClient } = renderSignIn({
      initialSession: confirmedSession,
      authErrors: { signOut: { message: 'network' } },
    });
    queryClient.setQueryData(['auth', 'profile', 'user-1'], { display_name: 'Ada' });

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign you out. Try again.");
    expect(queryClient.getQueryData(['auth', 'profile', 'user-1'])).toBeDefined();
  });

  it('sends someone who has not confirmed a display name back to that step', async () => {
    renderSignIn({ initialSession: makeSession() });
    expect(await screen.findByText('callback page')).toBeInTheDocument();
  });
});
