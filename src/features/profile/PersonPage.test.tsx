import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult } from '../../test/supabaseMock';
import { PersonPage } from './PersonPage';

const ok = (data: unknown): QueryResult => ({ data, error: null });
const failed: QueryResult = { data: null, error: { message: 'boom' } };

const GRACE = { id: 'p1', display_name: 'Grace Hopper', show_attended: true };
const HIDDEN = { ...GRACE, show_attended: false };

const ATTENDED = ok([
  {
    event_id: 'trivia',
    title: 'Trivia',
    starts_at: '2026-03-12T23:00:00Z',
    ends_at: '2026-03-13T00:00:00Z',
  },
  {
    event_id: 'movie',
    title: 'Movie night',
    starts_at: '2026-03-01T15:00:00Z',
    ends_at: '2026-03-01T17:00:00Z',
  },
]);
const BADGES = ok([
  { badge_id: 'b1', name: 'First event', threshold: 1, awarded_at: '2026-03-01T18:00:00Z' },
]);

function renderPerson(rpcs: Record<string, QueryResult>, path = '/people/p1') {
  return renderWithProviders(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/people/:id" element={<PersonPage />} />
      </Routes>
    </MemoryRouter>,
    {
      supabase: {
        initialSession: makeSession(makeUser({ id: 'user-1' })),
        rpcs: { person_attended_events: ok([]), person_badges: ok([]), ...rpcs },
      },
    },
  );
}

function section(name: string) {
  return screen.getByRole('region', { name });
}

describe('PersonPage', () => {
  it('shows a loading placeholder, then the name', async () => {
    renderPerson({ person_profile: ok([GRACE]) });

    expect(screen.getByRole('status', { name: 'Loading profile' })).toBeInTheDocument();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Grace Hopper' }),
    ).toBeInTheDocument();
  });

  it('asks for that one person by id', async () => {
    const { mock } = renderPerson({ person_profile: ok([GRACE]) });
    await screen.findByRole('heading', { level: 1, name: 'Grace Hopper' });

    expect(mock.rpcCalls).toContainEqual({ name: 'person_profile', args: { person_id: 'p1' } });
  });

  it('lists attended events newest first, with their dates, and the badges, when shown', async () => {
    renderPerson({
      person_profile: ok([GRACE]),
      person_attended_events: ATTENDED,
      person_badges: BADGES,
    });

    const attended = await screen.findByRole('region', { name: 'Attended' });
    expect(await within(attended).findByText('2 events attended')).toBeInTheDocument();
    const links = within(attended).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/event/trivia',
      '/event/movie',
    ]);
    expect(within(attended).getByText('Thursday, March 12, 2026')).toBeInTheDocument();

    const badges = section('Badges');
    expect(await within(badges).findByText('First event')).toBeInTheDocument();
    expect(within(badges).getByText('Earned Sunday, March 1, 2026')).toBeInTheDocument();
  });

  it('says so when the person hides attended events, and never asks for them', async () => {
    const { mock } = renderPerson({ person_profile: ok([HIDDEN]) });

    expect(
      await screen.findByText('Grace Hopper does not show attended events'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Attended' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Badges' })).not.toBeInTheDocument();
    expect(mock.rpcCalls.map(({ name }) => name)).toEqual(['person_profile']);
  });

  it('never reads email or RSVPs', async () => {
    const { mock } = renderPerson({
      person_profile: ok([GRACE]),
      person_attended_events: ATTENDED,
      person_badges: BADGES,
    });
    await within(await screen.findByRole('region', { name: 'Attended' })).findByText('Trivia');

    expect(mock.fromCalls).not.toContain('profiles');
    expect(mock.fromCalls).not.toContain('rsvps');
    expect(screen.queryByText(/@/)).not.toBeInTheDocument();
    expect(screen.queryByText(/going/i)).not.toBeInTheDocument();
  });

  it('says so when nothing is attended or earned yet', async () => {
    renderPerson({ person_profile: ok([GRACE]) });

    expect(
      await within(await screen.findByRole('region', { name: 'Attended' })).findByText(
        "Grace Hopper hasn't been checked in to any events yet",
      ),
    ).toBeInTheDocument();
    expect(
      await within(section('Badges')).findByText("Grace Hopper hasn't earned a badge yet"),
    ).toBeInTheDocument();
  });

  it('shows an error with Retry for each list on its own', async () => {
    renderPerson({
      person_profile: ok([GRACE]),
      person_attended_events: failed,
      person_badges: failed,
    });

    expect(
      await within(await screen.findByRole('region', { name: 'Attended' })).findByText(
        "Couldn't load the events Grace Hopper attended.",
      ),
    ).toBeInTheDocument();
    expect(
      await within(section('Badges')).findByText("Couldn't load Grace Hopper's badges."),
    ).toBeInTheDocument();
  });

  it('says the profile was not found for an unknown id', async () => {
    renderPerson({ person_profile: ok([]) });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Profile not found' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the calendar' })).toHaveAttribute('href', '/');
  });

  it('says the profile was not found for an id that is not one', async () => {
    renderPerson(
      { person_profile: { data: null, error: { message: 'invalid input syntax', code: '22P02' } } },
      '/people/nonsense',
    );

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Profile not found' }),
    ).toBeInTheDocument();
  });

  it('shows an error with Retry when the profile cannot load, and Retry asks again', async () => {
    const { mock } = renderPerson({ person_profile: failed });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Couldn't load this profile.");

    const before = mock.rpcCalls.length;
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(mock.rpcCalls.length).toBeGreaterThan(before));
  });
});
