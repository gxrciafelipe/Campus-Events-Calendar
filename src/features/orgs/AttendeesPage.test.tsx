import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { AttendeesPage } from './AttendeesPage';

const ok = (data: unknown): QueryResult => ({ data, error: null });

const ATTENDEES = [
  { user_id: 'u1', display_name: 'Grace Hopper', created_at: '2026-03-01T10:00:00Z' },
  { user_id: 'u2', display_name: 'Ada Lovelace', created_at: '2026-03-01T11:00:00Z' },
  { user_id: 'u3', display_name: 'Alan Turing', created_at: '2026-03-01T12:00:00Z' },
];

function setup(
  rpcResult: QueryResult,
  { event = ok(makeEventDetail()), path = '/orgs/org-1/events/e1/attendees' } = {},
) {
  const supabase: SupabaseMockOptions = {
    initialSession: makeSession(makeUser({ id: 'user-1' })),
    tables: { events: event },
    rpcs: { event_attendees: rpcResult },
  };
  const router = createMemoryRouter(
    [
      {
        path: '/orgs/:orgId/events/:eventId/attendees',
        element: <AttendeesPage notFound={<p>not found page</p>} />,
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...renderWithProviders(<RouterProvider router={router} />, { supabase }) };
}

describe('AttendeesPage', () => {
  it('shows a skeleton while the list loads', () => {
    setup(ok(ATTENDEES));

    expect(screen.getByRole('status', { name: 'Loading attendees' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('lists the names in the order the database returns them, with the total', async () => {
    const { mock } = setup(ok(ATTENDEES));

    const list = await screen.findByRole('list');
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(['Grace Hopper', 'Ada Lovelace', 'Alan Turing']);
    expect(screen.getByText('3 going')).toBeInTheDocument();
    expect(screen.getByText('Movie night')).toBeInTheDocument();
    expect(mock.rpcCalls).toContainEqual({ name: 'event_attendees', args: { event_id: 'e1' } });
  });

  it('links back to the organization events', async () => {
    setup(ok(ATTENDEES));

    expect(await screen.findByRole('link', { name: 'Back to events' })).toHaveAttribute(
      'href',
      '/orgs/org-1/events',
    );
  });

  it('filters by name, keeps the order, and shows how many match', async () => {
    setup(ok(ATTENDEES));
    const search = await screen.findByRole('searchbox', { name: 'Search by name' });

    fireEvent.change(search, { target: { value: 'LA' } });

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['Ada Lovelace', 'Alan Turing']);
    expect(screen.getByText('2 of 3 going')).toBeInTheDocument();
  });

  it('keeps the search in the address, so it survives a reload', async () => {
    const { router } = setup(ok(ATTENDEES));

    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'ada' } });

    await waitFor(() => expect(router.state.location.search).toBe('?q=ada'));
  });

  it('says so when nobody matches the search', async () => {
    setup(ok(ATTENDEES));

    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'zzz' } });

    expect(screen.getByText('No one going has that name')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('shows an empty state when nobody is going', async () => {
    setup(ok([]));

    expect(await screen.findByText('Nobody has marked going yet')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
  });

  it('shows an error with a retry that loads the list again', async () => {
    const { mock } = setup({ data: null, error: { message: 'Something broke' } });

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load who's going.");
    const callsBefore = mock.rpcCalls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => expect(mock.rpcCalls.length).toBeGreaterThan(callsBefore));
  });

  it('renders not-found when the database refuses the list', async () => {
    setup({ data: null, error: { message: 'permission denied', code: '42501' } });

    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('renders not-found for an event of another organization, without showing names', async () => {
    setup(ok(ATTENDEES), { event: ok(makeEventDetail({ organization_id: 'org-2' })) });

    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
  });

  it('renders not-found for an event that does not exist', async () => {
    setup(ok(ATTENDEES), { event: ok(null) });

    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });
});

describe('AttendeesPage check-in entry', () => {
  it('links hosts to the check-in screen', async () => {
    setup(ok(ATTENDEES), {
      event: ok(makeEventDetail({ hosts: [{ user_id: 'user-1', display_name: 'Me' }] })),
    });

    expect(await screen.findByRole('link', { name: 'Open check-in' })).toHaveAttribute(
      'href',
      '/orgs/org-1/events/e1/check-in',
    );
  });

  it('hides the entry from members who are not hosts', async () => {
    setup(ok(ATTENDEES));

    await screen.findByRole('list');
    expect(screen.queryByRole('link', { name: 'Open check-in' })).not.toBeInTheDocument();
  });
});
