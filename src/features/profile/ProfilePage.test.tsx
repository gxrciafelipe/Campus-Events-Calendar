import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeEventListItem } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, SupabaseMockOptions } from '../../test/supabaseMock';
import { ProfilePage } from './ProfilePage';

// Sunday March 8, 2026, noon in Detroit (EDT, UTC-4).
const NOW = new Date('2026-03-08T16:00:00Z');

const PROFILE = {
  id: 'user-1',
  display_name: 'Ada Lovelace',
  email: 'student@example.com',
  role: 'user',
  show_attended: false,
  created_at: '2026-01-01T00:00:00Z',
};

const MOVIE = makeEventListItem({ id: 'movie', title: 'Movie night' });
const TRIVIA = makeEventListItem({
  id: 'trivia',
  title: 'Trivia',
  starts_at: '2026-03-12T23:00:00Z',
  ends_at: '2026-03-13T00:00:00Z',
  organization: { label: 'BSU event', color_key: 'purple' },
});
const DRAFT = makeEventListItem({ id: 'draft', title: 'Planning meeting', status: 'draft' });

const BADGES = [1, 5].map((threshold) => ({
  id: `b${threshold}`,
  name: `Badge ${threshold}`,
  threshold,
}));

const ok = (data: unknown): QueryResult => ({ data, error: null });
const failed: QueryResult = { data: null, error: { message: 'boom' } };

const GOING = ok([
  { event_id: 'trivia', events: TRIVIA },
  { event_id: 'movie', events: MOVIE },
]);
const MEMBERSHIPS = ok([
  { organization: { id: 'o2', label: 'RA event', color_key: 'teal' } },
  { organization: { id: 'o1', label: 'BSU event', color_key: 'purple' } },
]);

function renderProfile(tables: Record<string, QueryResult>, extra: SupabaseMockOptions = {}) {
  return renderWithProviders(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
    {
      supabase: {
        initialSession: makeSession(makeUser({ id: 'user-1' })),
        tables: {
          profiles: ok(PROFILE),
          rsvps: ok([]),
          memberships: ok([]),
          attendance_verifications: ok([]),
          badges: ok(BADGES),
          user_badges: ok([]),
          ...tables,
        },
        ...extra,
      },
    },
  );
}

function section(name: string) {
  return screen.getByRole('region', { name });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('ProfilePage attended events and badges', () => {
  it('lists verified events newest first with a total', async () => {
    renderProfile({
      attendance_verifications: ok([
        { event_id: 'movie', events: MOVIE },
        { event_id: 'trivia', events: TRIVIA },
      ]),
    });

    const attended = section('Attended');
    expect(await within(attended).findByText('2 events attended')).toBeInTheDocument();
    const links = within(attended).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/event/trivia',
      '/event/movie',
    ]);
  });

  it('asks only for the signed-in user’s verifications', async () => {
    const { mock } = renderProfile({});
    await within(section('Attended')).findByText(/checked you in/);

    expect(mock.fromCalls).toContain('attendance_verifications');
    expect(mock.eqCalls).toContainEqual(['user_id', 'user-1']);
  });

  it('shows earned badges with their date and the progress to the next', async () => {
    renderProfile({
      attendance_verifications: ok([{ event_id: 'movie', events: MOVIE }]),
      user_badges: ok([{ badge_id: 'b1', awarded_at: '2026-03-01T15:00:00Z' }]),
    });

    const badges = section('Badges');
    expect(await within(badges).findByText('Badge 1')).toBeInTheDocument();
    expect(within(badges).getByText('Earned Sunday, March 1, 2026')).toBeInTheDocument();
    expect(within(badges).getByText('4 more events to reach 5')).toBeInTheDocument();
    expect(within(badges).queryByText('Badge 5')).not.toBeInTheDocument();
  });

  it('invites the first check-in when nothing is earned', async () => {
    renderProfile({});

    expect(
      await within(section('Badges')).findByText(
        'Attend an event and have a host check you in to earn your first badge',
      ),
    ).toBeInTheDocument();
  });

  it('shows an error with retry for each section', async () => {
    renderProfile({ attendance_verifications: failed, badges: failed });

    expect(
      await within(section('Attended')).findByText("Couldn't load the events you attended."),
    ).toBeInTheDocument();
    expect(
      await within(section('Badges')).findByText("Couldn't load your badges."),
    ).toBeInTheDocument();
  });

  it('shows loading placeholders before the answers arrive', () => {
    renderProfile({});

    expect(within(section('Badges')).getByRole('status')).toBeInTheDocument();
  });
});

describe('ProfilePage as a plain user', () => {
  it('shows the name and the upcoming events they are going to, soonest first', async () => {
    renderProfile({ rsvps: GOING });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    const going = section('Going');
    const links = await within(going).findAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/event/movie',
      '/event/trivia',
    ]);
    expect(within(going).getByRole('heading', { name: 'Tuesday, March 10' })).toBeInTheDocument();
    expect(within(going).getByRole('heading', { name: 'Thursday, March 12' })).toBeInTheDocument();
  });

  it('shows no organization or hosting sections', async () => {
    renderProfile({ rsvps: GOING });
    await screen.findByText('Movie night');

    expect(screen.queryByRole('region', { name: 'Hosting and created' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your organizations' })).not.toBeInTheDocument();
  });

  it('never queries event_hosts or events for a plain user', async () => {
    const { mock } = renderProfile({ rsvps: GOING });
    await screen.findByText('Movie night');

    expect(mock.fromCalls).not.toContain('event_hosts');
    expect(mock.fromCalls).not.toContain('events');
  });

  it('asks only for the signed-in user’s RSVPs that have not ended', async () => {
    const { mock } = renderProfile({ rsvps: GOING });
    await screen.findByText('Movie night');

    expect(mock.eqCalls).toContainEqual(['user_id', 'user-1']);
    const gt = mock.queryCalls.find(({ table, method }) => table === 'rsvps' && method === 'gt');
    expect(gt?.args).toEqual(['events.ends_at', NOW.toISOString()]);
  });

  it('says so when no upcoming events are marked', async () => {
    renderProfile({});

    expect(
      await within(section('Going')).findByText("You haven't marked any upcoming events"),
    ).toBeInTheDocument();
  });

  it('shows a loading state, then the list', async () => {
    renderProfile({ rsvps: GOING });

    expect(within(section('Going')).getByRole('status')).toHaveAccessibleName('Loading events');
    expect(await screen.findByText('Movie night')).toBeInTheDocument();
    expect(within(section('Going')).queryByRole('status')).not.toBeInTheDocument();
  });

  it('shows an error with Retry, and Retry loads the list', async () => {
    const { mock, queryClient } = renderProfile({ rsvps: failed });

    const going = section('Going');
    const alert = await within(going).findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load the events you're going to.");

    // The mock answers the same way each time; prove Retry asks again.
    const before = mock.fromCalls.filter((table) => table === 'rsvps').length;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() =>
      expect(mock.fromCalls.filter((table) => table === 'rsvps').length).toBeGreaterThan(before),
    );
    queryClient.clear();
  });

  it('shows the name error and Retry when the profile cannot load', async () => {
    renderProfile({ profiles: failed });

    expect(await screen.findByText("Couldn't load your profile.")).toBeInTheDocument();
  });

  it('keeps the name loading state apart from the lists', async () => {
    renderProfile({ rsvps: GOING });

    expect(screen.getByRole('status', { name: 'Loading your name' })).toBeInTheDocument();
    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
  });

  it('signs out from the page', async () => {
    const { mock } = renderProfile({});

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    await waitFor(() => expect(mock.signOut).toHaveBeenCalledTimes(1));
  });

  it('says so when signing out fails', async () => {
    renderProfile({}, { authErrors: { signOut: { message: 'nope' } } });

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));

    expect(await screen.findByText("Couldn't sign you out. Try again.")).toBeInTheDocument();
  });
});

describe('ProfilePage as an organization member', () => {
  const hosted = ok([{ event_id: 'movie', events: MOVIE }]);
  // The movie is also created by this user: it must be listed once.
  const created = ok([MOVIE, DRAFT]);

  it('shows the organizations as labels, by name order', async () => {
    renderProfile({ rsvps: GOING, memberships: MEMBERSHIPS, event_hosts: hosted, events: created });

    const orgs = await screen.findByRole('region', { name: 'Your organizations' });
    const items = await within(orgs).findAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['BSU event', 'RA event']);
  });

  it('lists what they host or created once each, soonest first', async () => {
    renderProfile({ rsvps: GOING, memberships: MEMBERSHIPS, event_hosts: hosted, events: created });

    const hosting = await screen.findByRole('region', { name: 'Hosting and created' });
    const links = await within(hosting).findAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/event/movie',
      '/event/draft',
    ]);
  });

  it('asks for events created by the user that have not ended', async () => {
    const { mock } = renderProfile({
      memberships: MEMBERSHIPS,
      event_hosts: hosted,
      events: created,
    });
    await screen.findByText('Planning meeting');

    expect(mock.eqCalls).toContainEqual(['created_by', 'user-1']);
    const gt = mock.queryCalls.find(({ table, method }) => table === 'events' && method === 'gt');
    expect(gt?.args).toEqual(['ends_at', NOW.toISOString()]);
  });

  it('says so when they host and created nothing upcoming', async () => {
    renderProfile({ memberships: MEMBERSHIPS, event_hosts: ok([]), events: ok([]) });

    expect(
      await within(await screen.findByRole('region', { name: 'Hosting and created' })).findByText(
        "You aren't hosting or haven't created any upcoming events",
      ),
    ).toBeInTheDocument();
  });

  it('shows a failed hosting list on its own, leaving the going list intact', async () => {
    renderProfile({ rsvps: GOING, memberships: MEMBERSHIPS, event_hosts: failed, events: created });

    const hosting = await screen.findByRole('region', { name: 'Hosting and created' });
    expect(await within(hosting).findByRole('alert')).toHaveTextContent(
      "Couldn't load the events you host or created.",
    );
    expect(await within(section('Going')).findByText('Movie night')).toBeInTheDocument();
  });

  it('shows a failed organizations lookup as an error with Retry', async () => {
    renderProfile({ memberships: failed });

    const orgs = await screen.findByRole('region', { name: 'Your organizations' });
    expect(await within(orgs).findByRole('alert')).toHaveTextContent(
      "Couldn't load your organizations.",
    );
    expect(screen.queryByRole('region', { name: 'Hosting and created' })).not.toBeInTheDocument();
  });
});
