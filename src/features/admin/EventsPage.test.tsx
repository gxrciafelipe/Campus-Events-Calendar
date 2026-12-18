import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult } from '../../test/supabaseMock';
import { EventsPage } from './EventsPage';

const COUNCIL = '00000000-0000-4000-8000-000000000001';
const CHESS = '00000000-0000-4000-8000-000000000002';

function organization(id: string, name: string) {
  return {
    id,
    name,
    label: `${name.slice(0, 4)} event`,
    color_key: 'teal',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    memberships: [{ count: 1 }],
  };
}

const ORGANIZATIONS = [
  organization(COUNCIL, 'Resident Council'),
  organization(CHESS, 'Chess Club'),
];

function event(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title,
    // Tuesday, March 10, 2026, 10:00 to 11:30 AM in Detroit.
    starts_at: '2026-03-10T14:00:00Z',
    ends_at: '2026-03-10T15:30:00Z',
    status: 'published',
    location: 'Student Center',
    organization: { name: 'Resident Council', label: 'Resi event', color_key: 'teal' },
    ...overrides,
  };
}

function ok(data: unknown, count?: number): QueryResult {
  return { data, error: null, count: count ?? (Array.isArray(data) ? data.length : null) };
}

function renderPage(events: QueryResult, path = '/admin/events') {
  const router = createMemoryRouter(
    [
      { path: '/admin/events', element: <EventsPage /> },
      { path: '/admin/events/new', element: <p>New event page</p> },
      { path: '/admin/events/:id', element: <p>Edit event page</p> },
    ],
    { initialEntries: [path] },
  );
  const view = renderWithProviders(<RouterProvider router={router} />, {
    supabase: { initialSession: null, tables: { events, organizations: ok(ORGANIZATIONS) } },
  });
  return { ...view, router };
}

describe('EventsPage states', () => {
  it('shows a loading skeleton while events load', () => {
    renderPage(ok([event('e1', 'Movie night')]));
    expect(screen.getByRole('status', { name: 'Loading events' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });

  it('shows the empty state when there are no events, with the way forward', async () => {
    renderPage(ok([]));
    expect(await screen.findByText('No events yet. Create the first one.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New event' })).toHaveAttribute(
      'href',
      '/admin/events/new',
    );
  });

  it('says nothing matches when the filters leave no events', async () => {
    renderPage(ok([]), '/admin/events?status=draft');
    expect(await screen.findByText('No events match these filters.')).toBeInTheDocument();
  });

  it('shows an error with a Retry button that refetches', async () => {
    const { mock } = renderPage({ data: null, error: { message: 'boom' } });
    expect(await screen.findByText("Couldn't load events.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });
});

describe('EventsPage list', () => {
  it('shows title, organization label, status, campus date and time and place', async () => {
    renderPage(
      ok([
        event('e1', 'Movie night'),
        event('e2', 'Chess open', { status: 'draft', location: 'Library' }),
        event('e3', 'Bake sale', { status: 'cancelled' }),
      ]),
    );
    const list = await screen.findByRole('list');
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Movie night');
    expect(items[0]).toHaveTextContent('Resi event');
    expect(items[0]).toHaveTextContent('Published');
    expect(items[0]).toHaveTextContent('Tuesday, March 10, 2026, 10:00 AM – 11:30 AM');
    expect(items[0]).toHaveTextContent('Student Center');
    expect(items[1]).toHaveTextContent('Draft');
    expect(items[1]).toHaveTextContent('Library');
    expect(items[2]).toHaveTextContent('Cancelled');
  });

  it('links each event to its edit page', async () => {
    const { router } = renderPage(ok([event('e1', 'Movie night')]));
    const link = await screen.findByRole('link', { name: 'Edit Movie night' });
    expect(link).toHaveAttribute('href', '/admin/events/e1');
    fireEvent.click(link);
    expect(router.state.location.pathname).toBe('/admin/events/e1');
  });

  it('asks for every status, newest first, 50 to a page', async () => {
    const { mock } = renderPage(ok([event('e1', 'Movie night')]));
    await screen.findByRole('list');
    const events = mock.queryCalls.filter(({ table }) => table === 'events');
    expect(events).toContainEqual({
      table: 'events',
      method: 'order',
      args: ['starts_at', { ascending: false }],
    });
    expect(events).toContainEqual({ table: 'events', method: 'range', args: [0, 49] });
    expect(mock.eqCalls.filter(([column]) => column === 'status')).toEqual([]);
    expect(mock.eqCalls.filter(([column]) => column === 'organization_id')).toEqual([]);
  });
});

describe('EventsPage filters', () => {
  it('offers every organization and status, all selected at first', async () => {
    renderPage(ok([event('e1', 'Movie night')]));
    await screen.findByRole('list');
    await waitFor(() => {
      expect(within(screen.getByLabelText('Organization')).getAllByRole('option')).toHaveLength(3);
    });
    expect(screen.getByLabelText('Organization')).toHaveValue('');
    expect(
      within(screen.getByLabelText('Status'))
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['All statuses', 'Draft', 'Published', 'Cancelled']);
    expect(screen.getByLabelText('Status')).toHaveValue('');
  });

  it('filters by organization and keeps the choice in the address', async () => {
    const { mock, router } = renderPage(ok([event('e1', 'Movie night')]));
    await screen.findByRole('list');
    await waitFor(() => {
      expect(within(screen.getByLabelText('Organization')).getAllByRole('option')).toHaveLength(3);
    });
    fireEvent.change(screen.getByLabelText('Organization'), { target: { value: CHESS } });
    await waitFor(() => {
      expect(mock.eqCalls).toContainEqual(['organization_id', CHESS]);
    });
    expect(router.state.location.search).toBe(`?org=${CHESS}`);
  });

  it('filters by status and goes back to the first page', async () => {
    const { mock, router } = renderPage(
      ok([event('e1', 'Movie night')], 120),
      '/admin/events?page=2',
    );
    await screen.findByRole('list');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'draft' } });
    await waitFor(() => {
      expect(mock.eqCalls).toContainEqual(['status', 'draft']);
    });
    expect(router.state.location.search).toBe('?status=draft');
  });

  it('reads the filters from the address', async () => {
    const { mock } = renderPage(
      ok([event('e1', 'Movie night')]),
      `/admin/events?org=${COUNCIL}&status=cancelled`,
    );
    await screen.findByRole('list');
    expect(mock.eqCalls).toContainEqual(['organization_id', COUNCIL]);
    expect(mock.eqCalls).toContainEqual(['status', 'cancelled']);
    expect(screen.getByLabelText('Status')).toHaveValue('cancelled');
  });

  it('ignores an organization or status in the address that is not valid', async () => {
    const { mock } = renderPage(
      ok([event('e1', 'Movie night')]),
      '/admin/events?org=nope&status=bogus',
    );
    await screen.findByRole('list');
    expect(mock.eqCalls).toEqual([]);
  });

  it('clears a filter when All is chosen again', async () => {
    const { router } = renderPage(ok([event('e1', 'Movie night')]), '/admin/events?status=draft');
    await screen.findByRole('list');
    fireEvent.change(screen.getByLabelText('Status'), { target: { value: '' } });
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
  });
});

describe('EventsPage pagination', () => {
  it('has no page controls when everything fits on one page', async () => {
    renderPage(ok([event('e1', 'Movie night')], 50));
    await screen.findByRole('list');
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
  });

  it('pages through the events 50 at a time', async () => {
    const { mock, router } = renderPage(ok([event('e1', 'Movie night')], 120));
    await screen.findByRole('list');
    expect(screen.getByText('Page 1 of 3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => {
      expect(mock.queryCalls).toContainEqual({ table: 'events', method: 'range', args: [50, 99] });
    });
    expect(router.state.location.search).toBe('?page=2');
    expect(await screen.findByText('Page 2 of 3')).toBeInTheDocument();
  });

  it('says so when the page is past the end', async () => {
    renderPage(ok([], 120), '/admin/events?page=9');
    expect(await screen.findByText('There are no events on this page.')).toBeInTheDocument();
  });
});
