import { fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { SupabaseMockOptions } from '../../test/supabaseMock';
import { RequireMember } from './RequireMember';

const ORG = '00000000-0000-4000-8000-000000000001';
const OTHER = '00000000-0000-4000-8000-000000000002';

const MEMBERSHIPS = {
  data: [
    {
      organization: {
        id: ORG,
        name: 'Resident Council',
        label: 'Resi event',
        color_key: 'teal',
        is_archived: false,
      },
    },
  ],
  error: null,
};

function renderGuard(path: string, supabase: SupabaseMockOptions) {
  const router = createMemoryRouter(
    [
      {
        path: '/orgs',
        element: <RequireMember fallback={<p>not found page</p>} />,
        children: [
          { index: true, element: <p>member area</p> },
          { path: ':orgId/events', element: <p>org events</p> },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return renderWithProviders(<RouterProvider router={router} />, { supabase });
}

const signedIn = makeSession(makeUser({ id: 'user-1' }));

const profile = (role: string) => ({
  data: { id: 'user-1', display_name: 'Ada', email: 'ada@example.com', role },
  error: null,
});
const ORGANIZATIONS = {
  data: [
    {
      id: ORG,
      name: 'Resident Council',
      label: 'Resi event',
      color_key: 'teal',
      is_archived: false,
    },
    { id: OTHER, name: 'Chess Club', label: 'Chess event', color_key: 'teal', is_archived: false },
  ],
  error: null,
};

describe('RequireMember', () => {
  it('shows a skeleton while the session loads', () => {
    renderGuard('/orgs', {});
    expect(screen.getByLabelText('Checking your access')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText('member area')).not.toBeInTheDocument();
  });

  it('shows the fallback to a visitor', async () => {
    renderGuard('/orgs', { initialSession: null });
    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });

  it('shows a skeleton while memberships load, then the fallback for a user with none', async () => {
    renderGuard('/orgs', {
      initialSession: signedIn,
      tables: { memberships: { data: [], error: null } },
    });
    expect(screen.getByLabelText('Checking your access')).toBeInTheDocument();
    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('member area')).not.toBeInTheDocument();
  });

  it('lets a member of at least one organization through', async () => {
    renderGuard('/orgs', {
      initialSession: signedIn,
      tables: { memberships: MEMBERSHIPS },
    });
    expect(await screen.findByText('member area')).toBeInTheDocument();
  });

  it("lets a member into their own organization's page", async () => {
    renderGuard(`/orgs/${ORG}/events`, {
      initialSession: signedIn,
      tables: { memberships: MEMBERSHIPS },
    });
    expect(await screen.findByText('org events')).toBeInTheDocument();
  });

  it("shows the fallback for another organization's page", async () => {
    renderGuard(`/orgs/${OTHER}/events`, {
      initialSession: signedIn,
      tables: { memberships: MEMBERSHIPS },
    });
    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('org events')).not.toBeInTheDocument();
  });

  it('says it could not check access when the lookup fails, and retries', async () => {
    const { mock } = renderGuard('/orgs', {
      initialSession: signedIn,
      tables: { memberships: { data: null, error: { message: 'down' } } },
    });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't check your access.");
    const callsBefore = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.fromCalls.length).toBeGreaterThan(callsBefore));
  });

  describe('for an admin', () => {
    const admin = {
      initialSession: signedIn,
      tables: {
        profiles: profile('admin'),
        memberships: { data: [], error: null },
        organizations: ORGANIZATIONS,
      },
    };

    it('lets an admin with no membership through', async () => {
      renderGuard('/orgs', admin);
      expect(await screen.findByText('member area')).toBeInTheDocument();
    });

    it('lets an admin open any existing organization', async () => {
      renderGuard(`/orgs/${OTHER}/events`, admin);
      expect(await screen.findByText('org events')).toBeInTheDocument();
    });

    it('shows the fallback for an organization that does not exist', async () => {
      renderGuard('/orgs/00000000-0000-4000-8000-0000000000ff/events', admin);
      expect(await screen.findByText('not found page')).toBeInTheDocument();
    });
  });

  it('keeps a regular user out of organizations they are not in, without listing all of them', async () => {
    const { mock } = renderGuard(`/orgs/${OTHER}/events`, {
      initialSession: signedIn,
      tables: {
        profiles: profile('user'),
        memberships: MEMBERSHIPS,
        organizations: ORGANIZATIONS,
      },
    });
    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(mock.fromCalls).not.toContain('organizations');
  });
});
