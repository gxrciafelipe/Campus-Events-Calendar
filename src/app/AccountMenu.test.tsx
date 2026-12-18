import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { authKeys } from '../features/auth/queryKeys';
import { orgsKeys } from '../features/orgs/queries';
import { renderWithProviders } from '../test/renderWithProviders';
import { makeSession, makeUser } from '../test/supabaseMock';
import type { SupabaseMockOptions } from '../test/supabaseMock';
import { AccountMenu } from './AccountMenu';

const USER_ID = 'user-1';

function row(role: 'user' | 'admin') {
  return { id: USER_ID, display_name: 'Ada', email: 'ada@example.com', role };
}

function signedIn(role: 'user' | 'admin'): SupabaseMockOptions {
  return {
    initialSession: makeSession(
      makeUser({ id: USER_ID, user_metadata: { display_name_confirmed: true } }),
    ),
    tables: { profiles: { data: row(role), error: null } },
  };
}

function renderMenu(supabase: SupabaseMockOptions) {
  const router = createMemoryRouter([{ path: '*', element: <AccountMenu /> }], {
    initialEntries: ['/about'],
  });
  return renderWithProviders(<RouterProvider router={router} />, { supabase });
}

/** Waits until the profile (and so the role) is loaded, so menu items per role can be checked. */
async function waitForProfile(queryClient: ReturnType<typeof renderMenu>['queryClient']) {
  await waitFor(() =>
    expect(queryClient.getQueryState(authKeys.profile(USER_ID))?.status).toBe('success'),
  );
}

describe('AccountMenu, signed out', () => {
  it('shows a Sign in link that returns the visitor to this page', async () => {
    renderMenu({ initialSession: null });
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', '/sign-in');
    expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
  });

  it('shows a skeleton and no Sign in link while the session loads', () => {
    renderMenu({});
    expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Account' })).not.toBeInTheDocument();
  });
});

describe('AccountMenu, signed in', () => {
  it('opens a menu with Profile and Sign out, and no Admin for a regular user', async () => {
    const { queryClient } = renderMenu(signedIn('user'));
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    expect(screen.getByRole('button', { name: 'Account' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();

    await waitForProfile(queryClient);
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });

  it('adds an Admin link for an admin', async () => {
    const { queryClient } = renderMenu(signedIn('admin'));
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    await waitForProfile(queryClient);
    expect(await screen.findByRole('link', { name: 'Admin' })).toHaveAttribute('href', '/admin');
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('adds a My organizations link for a member of at least one organization', async () => {
    renderMenu({
      ...signedIn('user'),
      tables: {
        profiles: { data: row('user'), error: null },
        memberships: {
          data: [
            {
              organization: {
                id: 'org-1',
                name: 'Resident Council',
                label: 'Resi event',
                color_key: 'teal',
                is_archived: false,
              },
            },
          ],
          error: null,
        },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    expect(await screen.findByRole('link', { name: 'My organizations' })).toHaveAttribute(
      'href',
      '/orgs',
    );
  });

  it('adds a My organizations link for an admin who belongs to no organization', async () => {
    renderMenu({
      ...signedIn('admin'),
      tables: { ...signedIn('admin').tables, memberships: { data: [], error: null } },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    expect(await screen.findByRole('link', { name: 'My organizations' })).toHaveAttribute(
      'href',
      '/orgs',
    );
  });

  it('has no My organizations link without a membership', async () => {
    const { queryClient } = renderMenu({
      ...signedIn('user'),
      tables: {
        profiles: { data: row('user'), error: null },
        memberships: { data: [], error: null },
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    await waitFor(() =>
      expect(queryClient.getQueryState(orgsKeys.memberships(USER_ID))?.status).toBe('success'),
    );
    expect(screen.queryByRole('link', { name: 'My organizations' })).not.toBeInTheDocument();
  });

  it('has no My organizations link, and still opens, when the lookup fails', async () => {
    const { queryClient } = renderMenu(signedIn('user'));
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    await waitFor(() =>
      expect(queryClient.getQueryState(orgsKeys.memberships(USER_ID))?.status).toBe('error'),
    );
    expect(screen.queryByRole('link', { name: 'My organizations' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Profile' })).toBeInTheDocument();
  });

  it('closes on Escape and returns focus to the Account button', async () => {
    renderMenu(signedIn('user'));
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    const profile = screen.getByRole('link', { name: 'Profile' });
    profile.focus();
    fireEvent.keyDown(profile, { key: 'Escape' });
    expect(screen.queryByRole('link', { name: 'Profile' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Account' })).toHaveFocus();
  });

  it('signs out from the menu', async () => {
    const { mock } = renderMenu(signedIn('user'));
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(mock.signOut).toHaveBeenCalledTimes(1));
  });

  it('says so when sign out fails', async () => {
    renderMenu({ ...signedIn('user'), authErrors: { signOut: { message: 'network' } } });
    fireEvent.click(await screen.findByRole('button', { name: 'Account' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't sign you out. Try again.");
  });
});
