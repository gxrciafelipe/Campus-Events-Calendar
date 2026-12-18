import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { OrgEventsPage } from './OrgEventsPage';
import { OrgsLayout } from './OrgsLayout';
import { RequireMember } from './RequireMember';

// Monday March 9, 2026, noon in Detroit (EDT, UTC-4).
const NOW = new Date('2026-03-09T16:00:00Z');

const COUNCIL = '00000000-0000-4000-8000-000000000001';
const CHESS = '00000000-0000-4000-8000-000000000002';
const STRANGER = '00000000-0000-4000-8000-000000000003';

function membership(id: string, name: string) {
  return {
    organization: {
      id,
      name,
      label: `${name.slice(0, 4)} event`,
      color_key: 'teal',
      is_archived: false,
    },
  };
}

function event(id: string, title: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title,
    // Tuesday, March 10, 2026, 10:00 to 11:30 AM in Detroit.
    starts_at: '2026-03-10T14:00:00Z',
    ends_at: '2026-03-10T15:30:00Z',
    status: 'published',
    location: 'Student Center',
    ...overrides,
  };
}

const ok = (data: unknown): QueryResult => ({ data, error: null });

const EVENTS = [
  event('e1', 'Movie night'),
  event('e2', 'Planning meeting', {
    status: 'draft',
    starts_at: '2026-03-20T14:00:00Z',
    ends_at: '2026-03-20T15:00:00Z',
  }),
  event('e3', 'Welcome back', {
    starts_at: '2026-03-01T14:00:00Z',
    ends_at: '2026-03-01T15:00:00Z',
  }),
  event('e4', 'Trivia', { status: 'cancelled' }),
];

function member(
  organizations: Array<[string, string]>,
  events: QueryResult = ok(EVENTS),
): SupabaseMockOptions {
  return {
    initialSession: makeSession(makeUser({ id: 'user-1' })),
    tables: {
      memberships: ok(organizations.map(([id, name]) => membership(id, name))),
      events,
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
            children: [{ index: true }, { path: ':orgId/events', element: <OrgEventsPage /> }],
          },
        ],
      },
    ],
    { initialEntries: [path] },
  );
  return { router, ...renderWithProviders(<RouterProvider router={router} />, { supabase }) };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OrgEventsPage', () => {
  it('shows a skeleton while the events load', async () => {
    // A thenable that never settles keeps the events query pending.
    const pending = { then: () => undefined } as unknown as QueryResult;
    renderArea(`/orgs/${COUNCIL}/events`, member([[COUNCIL, 'Resident Council']], pending));
    expect(await screen.findByLabelText('Loading events')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('lists upcoming, draft, past and cancelled events under their own headings', async () => {
    renderArea(`/orgs/${COUNCIL}/events`, member([[COUNCIL, 'Resident Council']]));

    await screen.findByRole('heading', { level: 3, name: 'Upcoming' });
    expect(screen.getByRole('heading', { level: 2, name: 'Resident Council' })).toBeInTheDocument();
    const groupOf = (title: string) =>
      screen.getByRole('heading', { level: 3, name: title }).closest('section') as HTMLElement;

    expect(within(groupOf('Upcoming')).getByText('Movie night')).toBeInTheDocument();
    expect(within(groupOf('Drafts')).getByText('Planning meeting')).toBeInTheDocument();
    expect(within(groupOf('Past')).getByText('Welcome back')).toBeInTheDocument();
    expect(within(groupOf('Cancelled')).getByText('Trivia')).toBeInTheDocument();
    expect(within(groupOf('Cancelled')).getByText('Trivia')).toHaveClass('line-through');
  });

  it('gives each row an edit link, and shows the date, time and place', async () => {
    renderArea(`/orgs/${COUNCIL}/events`, member([[COUNCIL, 'Resident Council']]));

    const edit = await screen.findByRole('link', { name: 'Edit Movie night' });
    expect(edit).toHaveAttribute('href', `/orgs/${COUNCIL}/events/e1`);
    expect(screen.getAllByRole('link', { name: /^Edit / })).toHaveLength(EVENTS.length);
    const row = edit.closest('li') as HTMLElement;
    expect(row).toHaveTextContent('Tuesday, March 10, 2026, 10:00 AM \u2013 11:30 AM');
    expect(row).toHaveTextContent('Student Center');
  });

  it('leaves out groups that have no events', async () => {
    renderArea(
      `/orgs/${COUNCIL}/events`,
      member([[COUNCIL, 'Resident Council']], ok([event('e1', 'Movie night')])),
    );

    await screen.findByText('Movie night');
    expect(screen.getByRole('heading', { level: 3, name: 'Upcoming' })).toBeInTheDocument();
    for (const title of ['Drafts', 'Past', 'Cancelled']) {
      expect(screen.queryByRole('heading', { level: 3, name: title })).not.toBeInTheDocument();
    }
  });

  it('asks for only this organization’s events, drafts included', async () => {
    const { mock } = renderArea(
      `/orgs/${CHESS}/events`,
      member([
        [COUNCIL, 'Resident Council'],
        [CHESS, 'Chess Club'],
      ]),
    );

    await screen.findByText('Movie night');
    expect(mock.eqCalls).toContainEqual(['organization_id', CHESS]);
    expect(mock.eqCalls).not.toContainEqual(['organization_id', COUNCIL]);
    expect(mock.eqCalls).not.toContainEqual(['status', 'published']);
  });

  it('says there are no events yet when the organization has none', async () => {
    renderArea(`/orgs/${COUNCIL}/events`, member([[COUNCIL, 'Resident Council']], ok([])));
    expect(await screen.findByText('No events yet. Create one.')).toBeInTheDocument();
  });

  it('says the events could not load, and retries', async () => {
    const { mock } = renderArea(
      `/orgs/${COUNCIL}/events`,
      member([[COUNCIL, 'Resident Council']], { data: null, error: { message: 'down' } }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load events.");
    const callsBefore = mock.fromCalls.filter((table) => table === 'events').length;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(mock.fromCalls.filter((table) => table === 'events').length).toBeGreaterThan(
        callsBefore,
      ),
    );
  });
});

describe('the member area', () => {
  it('shows no switcher to a member of one organization', async () => {
    renderArea(`/orgs/${COUNCIL}/events`, member([[COUNCIL, 'Resident Council']]));
    await screen.findByText('Movie night');
    expect(screen.getByRole('heading', { level: 1, name: 'My organizations' })).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Your organizations' }),
    ).not.toBeInTheDocument();
  });

  it('lets a member of several organizations switch between them', async () => {
    const { router } = renderArea(
      `/orgs/${COUNCIL}/events`,
      member([
        [COUNCIL, 'Resident Council'],
        [CHESS, 'Chess Club'],
      ]),
    );

    const switcher = await screen.findByRole('navigation', { name: 'Your organizations' });
    const links = within(switcher).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(['Chess Club', 'Resident Council']);
    expect(within(switcher).getByRole('link', { name: 'Resident Council' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    fireEvent.click(within(switcher).getByRole('link', { name: 'Chess Club' }));
    expect(router.state.location.pathname).toBe(`/orgs/${CHESS}/events`);
    expect(
      await screen.findByRole('heading', { level: 2, name: 'Chess Club' }),
    ).toBeInTheDocument();
  });

  it('opens the first organization from /orgs', async () => {
    const { router } = renderArea(
      '/orgs',
      member([
        [COUNCIL, 'Resident Council'],
        [CHESS, 'Chess Club'],
      ]),
    );

    await screen.findByText('Movie night');
    // Organizations are listed by name, so Chess Club comes first.
    expect(router.state.location.pathname).toBe(`/orgs/${CHESS}/events`);
  });

  it('renders not-found for an organization the user is not in, and asks for none of its events', async () => {
    const { mock } = renderArea(
      `/orgs/${STRANGER}/events`,
      member([[COUNCIL, 'Resident Council']]),
    );

    expect(await screen.findByText('not found page')).toBeInTheDocument();
    expect(screen.queryByText('Movie night')).not.toBeInTheDocument();
    expect(mock.fromCalls).not.toContain('events');
  });

  it('renders not-found for something that is not an organization id', async () => {
    renderArea('/orgs/not-an-id/events', member([[COUNCIL, 'Resident Council']]));
    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });
});
