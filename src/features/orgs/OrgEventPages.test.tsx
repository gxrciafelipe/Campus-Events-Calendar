import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { OrgEventEditPage } from './OrgEventEditPage';
import { OrgEventNewPage } from './OrgEventNewPage';
import { OrgEventsPage } from './OrgEventsPage';
import { OrgsLayout } from './OrgsLayout';
import { RequireMember } from './RequireMember';

// Organization names are fixture data.
const COUNCIL = 'org-1';
const CHESS = 'org-2';
const ME = 'user-1';

const ok = (data: unknown): QueryResult => ({ data, error: null });
const denied = (): QueryResult => ({
  data: null,
  error: { message: 'row-level security', code: '42501' },
});

function membership(id: string, name: string, isArchived = false) {
  return {
    organization: { id, name, label: `${name} event`, color_key: 'teal', is_archived: isArchived },
  };
}

function member(overrides: SupabaseMockOptions = {}): SupabaseMockOptions {
  return {
    ...overrides,
    initialSession: makeSession(makeUser({ id: ME })),
    tables: {
      memberships: ok([membership(COUNCIL, 'Resident Council'), membership(CHESS, 'Chess Club')]),
      categories: ok([{ id: 'c1', name: 'Social' }]),
      events: ok([]),
      ...overrides.tables,
    },
  };
}

function renderArea(path: string, supabase: SupabaseMockOptions) {
  const router = createMemoryRouter(
    [
      {
        path: '/orgs',
        element: <RequireMember fallback={<p>not found page</p>} />,
        children: [
          {
            element: <OrgsLayout />,
            children: [
              { path: ':orgId/events', element: <OrgEventsPage /> },
              { path: ':orgId/events/new', element: <OrgEventNewPage /> },
              { path: ':orgId/events/:eventId', element: <OrgEventEditPage /> },
            ],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...renderWithProviders(<RouterProvider router={router} />, { supabase }) };
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function fillNewEvent() {
  await screen.findByLabelText('Title');
  type('Title', 'Movie night');
  type('Category', 'c1');
  type('Date', '2026-03-10');
  type('Start time', '10:00');
  type('End time', '11:30');
  type('Place', 'Student Center');
}

/** The mock answers one list for `memberships` and the picker reads the same table, so this serves both. */
function newEventSupabase(overrides: SupabaseMockOptions = {}) {
  return member({
    ...overrides,
    tables: { memberships: ok(MEMBERS_AND_ORGS), ...overrides.tables },
  });
}
// The membership list of the user (organizations) and of an organization (members) share a table
// in the mock, so one row carries both shapes.
const MEMBERS_AND_ORGS = [
  {
    ...membership(COUNCIL, 'Resident Council'),
    user_id: ME,
    profile: { display_name: 'Me Myself' },
  },
  {
    ...membership(CHESS, 'Chess Club'),
    user_id: 'grace',
    profile: { display_name: 'Grace Hopper' },
  },
];

describe('New event link', () => {
  it('opens the new event page from the organization list', async () => {
    const { router } = renderArea(`/orgs/${COUNCIL}/events`, member());
    fireEvent.click(await screen.findByRole('link', { name: 'New event' }));
    expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events/new`);
    expect(await screen.findByRole('heading', { level: 2, name: 'New event' })).toBeInTheDocument();
  });

  it('is left out for an archived organization', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events`,
      member({ tables: { memberships: ok([membership(COUNCIL, 'Resident Council', true)]) } }),
    );
    await screen.findByText('No events yet. Create one.');
    expect(screen.queryByRole('link', { name: 'New event' })).not.toBeInTheDocument();
  });
});

describe('OrgEventNewPage', () => {
  it('fixes the organization, with no way to choose another', async () => {
    renderArea(`/orgs/${COUNCIL}/events/new`, newEventSupabase());
    await screen.findByLabelText('Title');
    expect(screen.queryByLabelText('Organization')).not.toBeInTheDocument();
    expect(screen.getByText('Organization').parentElement).toHaveTextContent('Resident Council');
  });

  it('offers only the organization’s members as hosts, with the creator ticked', async () => {
    renderArea(`/orgs/${COUNCIL}/events/new`, newEventSupabase());
    expect(await screen.findByRole('checkbox', { name: 'Me Myself' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Grace Hopper' })).not.toBeChecked();
  });

  it('starts an admin who is not in the organization with no host ticked', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events/new`,
      newEventSupabase({
        tables: {
          profiles: ok({ id: ME, display_name: 'Me', email: 'me@example.com', role: 'admin' }),
          organizations: ok([
            membership(COUNCIL, 'Resident Council').organization,
            membership(CHESS, 'Chess Club').organization,
          ]),
          // The mock serves one list for both reads: here nobody belongs to the Resident Council.
          memberships: ok([MEMBERS_AND_ORGS[1]]),
        },
      }),
    );
    expect(await screen.findByRole('checkbox', { name: 'Grace Hopper' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { checked: true })).not.toBeInTheDocument();
  });

  it('leaves out Delete, and offers no move', async () => {
    renderArea(`/orgs/${COUNCIL}/events/new`, newEventSupabase());
    await screen.findByLabelText('Title');
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Organization' })).not.toBeInTheDocument();
  });

  it('saves the draft, then the creator as host, then publishes, and returns to the list', async () => {
    const { mock, router } = renderArea(
      `/orgs/${COUNCIL}/events/new`,
      newEventSupabase({ inserts: { events: ok({ id: 'new1' }) } }),
    );
    await fillNewEvent();
    await screen.findByRole('checkbox', { name: 'Me Myself' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events`);
    });
    expect(mock.insertCalls.map(([table]) => table)).toEqual(['events', 'event_hosts']);
    expect(mock.insertCalls[0]?.[1]).toMatchObject({
      organization_id: COUNCIL,
      title: 'Movie night',
      status: 'draft',
    });
    expect(mock.insertCalls[1]).toEqual(['event_hosts', [{ event_id: 'new1', user_id: ME }]]);
    expect(mock.updateCalls).toEqual([['events', { status: 'published' }]]);
  });

  it('saves a draft without publishing', async () => {
    const { mock, router } = renderArea(
      `/orgs/${COUNCIL}/events/new`,
      newEventSupabase({ inserts: { events: ok({ id: 'new1' }) } }),
    );
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events`);
    });
    expect(mock.updateCalls).toEqual([]);
  });

  it('says the access is gone when the database refuses the write', async () => {
    const { router } = renderArea(
      `/orgs/${COUNCIL}/events/new`,
      newEventSupabase({ inserts: { events: denied() } }),
    );
    await fillNewEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You no longer have access to this organization',
    );
    expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events/new`);
  });

  it('moves to editing, with the message, when the hosts fail after the draft was created', async () => {
    const { router } = renderArea(
      `/orgs/${COUNCIL}/events/new`,
      newEventSupabase({
        inserts: { events: ok({ id: 'new1' }), event_hosts: denied() },
        rows: { events: ok(makeEventDetail({ id: 'new1', status: 'draft', hosts: [] })) },
      }),
    );
    await fillNewEvent();
    await screen.findByRole('checkbox', { name: 'Me Myself' });
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events/new1`);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You no longer have access to this organization',
    );
  });

  it('refuses a new event for an archived organization', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events/new`,
      member({ tables: { memberships: ok([membership(COUNCIL, 'Resident Council', true)]) } }),
    );
    expect(
      await screen.findByText("This organization is archived, so it can't get new events."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('renders not-found for an organization the user is not in', async () => {
    renderArea(`/orgs/org-9/events/new`, newEventSupabase());
    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });
});

describe('OrgEventEditPage', () => {
  function editing(status = 'published', overrides: SupabaseMockOptions = {}) {
    const event = makeEventDetail({
      status,
      hosts: [{ user_id: ME, display_name: 'Me Myself' }],
      organization: { id: COUNCIL, name: 'Resident Council', label: 'x', color_key: 'teal' },
      organization_id: COUNCIL,
    });
    return newEventSupabase({
      ...overrides,
      // The event detail and the save's look at the current row both read a single `events` row.
      rows: { events: ok(event), ...overrides.rows },
      tables: { event_hosts: ok([{ user_id: ME }]), ...overrides.tables },
    });
  }

  it('fills the form with the organization fixed', async () => {
    renderArea(`/orgs/${COUNCIL}/events/e1`, editing());
    expect(await screen.findByLabelText('Title')).toHaveValue('Movie night');
    expect(screen.queryByLabelText('Organization')).not.toBeInTheDocument();
    expect(screen.getByText('Organization').parentElement).toHaveTextContent('Resident Council');
    expect(screen.getByRole('heading', { level: 2, name: 'Edit event' })).toBeInTheDocument();
  });

  it('shows Cancel event for a published event but never Delete', async () => {
    renderArea(`/orgs/${COUNCIL}/events/e1`, editing('published'));
    await screen.findByLabelText('Title');
    expect(screen.getByRole('button', { name: 'Cancel event' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('shows no Delete for a draft either', async () => {
    renderArea(`/orgs/${COUNCIL}/events/e1`, editing('draft'));
    await screen.findByLabelText('Title');
    expect(screen.getByRole('button', { name: 'Publish' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });

  it('saves without writing the organization, so the event is never moved', async () => {
    const { mock, router } = renderArea(`/orgs/${COUNCIL}/events/e1`, editing());
    await screen.findByLabelText('Title');
    type('Title', 'Movie night, outdoors');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events`);
    });
    expect(mock.updateCalls).toHaveLength(1);
    expect(mock.updateCalls[0]?.[1]).toMatchObject({ title: 'Movie night, outdoors' });
    expect(mock.updateCalls[0]?.[1]).not.toHaveProperty('organization_id');
  });

  it('says the access is gone when a save is refused', async () => {
    const { router } = renderArea(
      `/orgs/${COUNCIL}/events/e1`,
      editing('published', { updates: { events: denied() } }),
    );
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'You no longer have access to this organization',
    );
    expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events/e1`);
  });

  it('says the access is gone when cancelling is refused', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events/e1`,
      editing('published', { updates: { events: denied() } }),
    );
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'You no longer have access to this organization',
    );
  });

  it('cancels the event and returns to the list', async () => {
    const { mock, router } = renderArea(`/orgs/${COUNCIL}/events/e1`, editing());
    await screen.findByLabelText('Title');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel event' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel event' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/orgs/${COUNCIL}/events`);
    });
    expect(mock.updateCalls).toEqual([['events', { status: 'cancelled' }]]);
  });

  it('does not show an event of another organization, even to a member of both', async () => {
    renderArea(`/orgs/${CHESS}/events/e1`, editing());
    expect(
      await screen.findByText("This event doesn't exist. It may have been deleted."),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Title')).not.toBeInTheDocument();
  });

  it('says so when the event does not exist', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events/missing`,
      editing('published', { rows: { events: ok(null) } }),
    );
    expect(
      await screen.findByText("This event doesn't exist. It may have been deleted."),
    ).toBeInTheDocument();
  });

  it('shows an error with Retry when the event cannot be loaded', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events/e1`,
      editing('published', { rows: { events: { data: null, error: { message: 'boom' } } } }),
    );
    expect(await screen.findByText("Couldn't load this event.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('shows a skeleton while the event loads', async () => {
    const pending = { then: () => undefined } as unknown as QueryResult;
    renderArea(`/orgs/${COUNCIL}/events/e1`, editing('published', { rows: { events: pending } }));
    expect(await screen.findByLabelText('Loading event')).toHaveAttribute('aria-busy', 'true');
  });
});
