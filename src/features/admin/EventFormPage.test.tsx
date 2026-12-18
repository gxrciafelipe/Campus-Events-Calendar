import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { EventFormPage } from './EventFormPage';

function ok(data: unknown): QueryResult {
  return { data, error: null };
}

const ORGANIZATIONS = [
  {
    id: 'org-1',
    name: 'Residence Association',
    label: 'RA event',
    color_key: 'teal',
    is_archived: false,
    created_at: '2026-01-01T00:00:00Z',
    memberships: [{ count: 2 }],
  },
  {
    id: 'org-old',
    name: 'Old Choir',
    label: 'Choir event',
    color_key: 'slate',
    is_archived: true,
    created_at: '2026-01-01T00:00:00Z',
    memberships: [{ count: 0 }],
  },
];

function renderPage(path: string, supabase: SupabaseMockOptions = {}, state?: { notice: string }) {
  const router = createMemoryRouter(
    [
      { path: '/admin/events', element: <p>Event list page</p> },
      { path: '/admin/events/new', element: <EventFormPage /> },
      { path: '/admin/events/:id', element: <EventFormPage /> },
    ],
    { initialEntries: [state ? { pathname: path, state } : path] },
  );
  const view = renderWithProviders(<RouterProvider router={router} />, {
    supabase: {
      initialSession: null,
      ...supabase,
      tables: {
        organizations: ok(ORGANIZATIONS),
        categories: ok([{ id: 'c1', name: 'Social' }]),
        memberships: ok([{ user_id: 'ada', profile: { display_name: 'Ada Lovelace' } }]),
        ...supabase.tables,
      },
    },
  });
  return { ...view, router };
}

describe('EventFormPage for a new event', () => {
  it('shows the form with the organizations that are not archived', async () => {
    renderPage('/admin/events/new');
    expect(screen.getByRole('status', { name: 'Loading event' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'New event' })).toBeInTheDocument();
    const select = await screen.findByLabelText('Organization');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Choose an organization', 'Residence Association']);
  });

  it('links back to the event list', async () => {
    renderPage('/admin/events/new');
    expect(await screen.findByRole('link', { name: 'Back to events' })).toHaveAttribute(
      'href',
      '/admin/events',
    );
  });

  it('goes back to the list once a draft is saved', async () => {
    const { router } = renderPage('/admin/events/new', { inserts: { events: ok({ id: 'new1' }) } });
    await screen.findByLabelText('Title');
    fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'org-1' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Movie night' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'c1' } });
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'Hall' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/events');
    });
    expect(screen.getByText('Event list page')).toBeInTheDocument();
  });

  it('moves to the new draft, with a message, when the save stops after creating it', async () => {
    const { router } = renderPage('/admin/events/new', {
      inserts: {
        events: ok({ id: 'new1' }),
        event_hosts: { data: null, error: { message: 'boom' } },
      },
      rows: { events: ok(makeEventDetail({ id: 'new1', status: 'draft', hosts: [] })) },
      tables: { events: ok(makeEventDetail({ id: 'new1', status: 'draft', hosts: [] })) },
    });
    await screen.findByLabelText('Title');
    fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'org-1' } });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Movie night' } });
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'c1' } });
    fireEvent.change(screen.getByLabelText('Place'), { target: { value: 'Hall' } });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Ada Lovelace' }));
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/events/new1');
    });
    expect(await screen.findByRole('heading', { name: 'Edit event' })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Saved the event as a draft, but couldn't save its hosts. Try again.",
    );
  });

  it('shows an error with a Retry button when organizations cannot be loaded', async () => {
    const { mock } = renderPage('/admin/events/new', {
      tables: { organizations: { data: null, error: { message: 'boom' } } },
    });
    expect(await screen.findByText("Couldn't load organizations.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });
});

describe('EventFormPage for an existing event', () => {
  function withEvent(overrides: Record<string, unknown> = {}): SupabaseMockOptions {
    const detail = makeEventDetail(overrides);
    return { rows: { events: ok(detail) }, tables: { events: ok(detail) } };
  }

  it('loads the event into the form', async () => {
    renderPage('/admin/events/e1', withEvent());
    expect(await screen.findByRole('heading', { name: 'Edit event' })).toBeInTheDocument();
    expect(await screen.findByLabelText('Title')).toHaveValue('Movie night');
    expect(screen.getByLabelText('Start time')).toHaveValue('10:00');
  });

  it('offers permanent deletion, because only an admin reaches this page', async () => {
    renderPage('/admin/events/e1', withEvent());
    expect(await screen.findByRole('button', { name: 'Delete permanently' })).toBeInTheDocument();
  });

  it('shows a message that was passed along from the page before', async () => {
    renderPage('/admin/events/e1', withEvent(), {
      notice: 'Saved the event as a draft, but it is not live.',
    });
    await screen.findByLabelText('Title');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Saved the event as a draft, but it is not live.',
    );
  });

  it('says so when the event does not exist', async () => {
    renderPage('/admin/events/missing', {
      rows: { events: ok(null) },
      tables: { events: ok(null) },
    });
    expect(
      await screen.findByText("This event doesn't exist. It may have been deleted."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('shows an error with a Retry button when the event cannot be loaded', async () => {
    const failing = { data: null, error: { message: 'boom' } };
    const { mock } = renderPage('/admin/events/e1', {
      rows: { events: failing },
      tables: { events: failing },
    });
    expect(await screen.findByText("Couldn't load this event.")).toBeInTheDocument();
    const before = mock.fromCalls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(mock.fromCalls.length).toBeGreaterThan(before);
    });
  });

  it('goes back to the list after saving changes', async () => {
    const options = withEvent();
    const { router } = renderPage('/admin/events/e1', {
      ...options,
      tables: { ...options.tables, event_hosts: ok([{ user_id: 'h1' }, { user_id: 'h2' }]) },
    });
    await screen.findByLabelText('Title');
    fireEvent.change(screen.getByLabelText('Title'), {
      target: { value: 'Movie night, outdoors' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/events');
    });
  });
});
