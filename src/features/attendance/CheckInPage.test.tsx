import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, WriteResult } from '../../test/supabaseMock';
import { CheckInPage } from './CheckInPage';

const ok = (data: unknown): QueryResult => ({ data, error: null });

// The fixture event runs 14:00 to 15:30 UTC on March 10, 2026. Hosts are h1 and h2.
const DURING = new Date('2026-03-10T14:30:00Z');
const BEFORE = new Date('2026-03-10T12:00:00Z');
const CLOSED = new Date('2026-03-20T12:00:00Z');

const ATTENDEES = [
  {
    user_id: 'u1',
    display_name: 'Grace Hopper',
    created_at: '2026-03-01T10:00:00Z',
    verified: true,
  },
  {
    user_id: 'u2',
    display_name: 'Ada Lovelace',
    created_at: '2026-03-01T11:00:00Z',
    verified: false,
  },
  {
    user_id: 'h1',
    display_name: 'Host Person',
    created_at: '2026-03-01T12:00:00Z',
    verified: false,
  },
];

afterEach(() => {
  vi.useRealTimers();
});

function setup({
  now = DURING,
  userId = 'h1',
  attendees = ok(ATTENDEES),
  event = {},
  insert,
  del,
}: {
  now?: Date;
  userId?: string;
  attendees?: QueryResult;
  event?: Record<string, unknown>;
  insert?: WriteResult;
  del?: WriteResult;
} = {}) {
  vi.useFakeTimers({ toFake: ['Date'], now });
  const router = createMemoryRouter(
    [
      {
        path: '/orgs/:orgId/events/:eventId/check-in',
        element: <CheckInPage notFound={<p>not found page</p>} />,
      },
    ],
    { initialEntries: ['/orgs/org-1/events/e1/check-in'] },
  );
  return renderWithProviders(<RouterProvider router={router} />, {
    supabase: {
      initialSession: makeSession(makeUser({ id: userId })),
      tables: { events: ok(makeEventDetail(event)) },
      rpcs: { event_attendees: attendees },
      inserts: insert ? { attendance_verifications: insert } : {},
      deletes: del ? { attendance_verifications: del } : {},
    },
  });
}

async function row(name: string) {
  const item = (await screen.findByText(name)).closest('li');
  if (!item) throw new Error(`No row for ${name}`);
  return within(item);
}

describe('CheckInPage', () => {
  it('lists who is going with the attended count', async () => {
    setup();

    expect(await screen.findByText('1 of 3 attended')).toBeInTheDocument();
    expect(await screen.findByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search by name' })).toBeInTheDocument();
  });

  it('marks someone attended at once, then keeps it once saved', async () => {
    let release: (result: QueryResult) => void = () => undefined;
    const held = new Promise<QueryResult>((resolve) => {
      release = resolve;
    });
    const { mock } = setup({ insert: () => held });
    const ada = await row('Ada Lovelace');

    fireEvent.click(ada.getByRole('button', { name: 'Mark attended, Ada Lovelace' }));

    // Optimistic: shown before the write answers.
    expect(await screen.findByText('2 of 3 attended')).toBeInTheDocument();
    expect(ada.getByText('Attended')).toBeInTheDocument();
    expect(mock.insertCalls).toContainEqual([
      'attendance_verifications',
      { event_id: 'e1', user_id: 'u2' },
    ]);
    await act(async () => {
      release(ok(null));
      await held;
    });
    expect(screen.getByText('2 of 3 attended')).toBeInTheDocument();
  });

  it('undoes an attended mark', async () => {
    const { mock } = setup();
    const grace = await row('Grace Hopper');

    fireEvent.click(grace.getByRole('button', { name: 'Undo attended, Grace Hopper' }));

    expect(await screen.findByText('0 of 3 attended')).toBeInTheDocument();
    expect(grace.getByRole('button', { name: 'Mark attended, Grace Hopper' })).toBeInTheDocument();
    expect(mock.deleteCalls).toContainEqual({
      table: 'attendance_verifications',
      filters: [
        ['event_id', 'e1'],
        ['user_id', 'u1'],
      ],
    });
  });

  it('rolls a mark back and says so when the write fails', async () => {
    setup({ insert: { data: null, error: { message: 'denied', code: '42501' } } });
    const ada = await row('Ada Lovelace');

    fireEvent.click(ada.getByRole('button', { name: 'Mark attended, Ada Lovelace' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    await waitFor(() => {
      expect(screen.getByText('1 of 3 attended')).toBeInTheDocument();
    });
    expect(ada.getByRole('button', { name: 'Mark attended, Ada Lovelace' })).toBeInTheDocument();
  });

  it('rolls an undo back when the write fails', async () => {
    setup({ del: { data: null, error: { message: 'denied', code: '42501' } } });
    const grace = await row('Grace Hopper');

    fireEvent.click(grace.getByRole('button', { name: 'Undo attended, Grace Hopper' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText('1 of 3 attended')).toBeInTheDocument();
    });
    expect(grace.getByText('Attended')).toBeInTheDocument();
  });

  it('filters by name without changing the count', async () => {
    setup();
    fireEvent.change(await screen.findByRole('searchbox'), { target: { value: 'ada' } });

    expect(screen.queryByText('Grace Hopper')).not.toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('1 of 3 attended')).toBeInTheDocument();
  });

  it('gives the host no control on their own row', async () => {
    setup();
    const own = await row('Host Person');

    expect(own.queryByRole('button')).not.toBeInTheDocument();
    expect(own.getByText('You')).toBeInTheDocument();
  });

  it('says when check-in opens, and offers no controls, before the window', async () => {
    setup({ now: BEFORE });

    expect(
      await screen.findByText('Check-in opens 30 minutes before the event'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark attended|Undo attended/ }),
    ).not.toBeInTheDocument();
  });

  it('is read-only after the window closes, still showing who attended', async () => {
    setup({ now: CLOSED });

    expect(await screen.findByText(/Check-in is closed/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark attended|Undo attended/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Attended')).toBeInTheDocument();
  });

  it('shows no controls to a member who is not a host', async () => {
    setup({ userId: 'member-1' });

    expect(await screen.findByText('Ada Lovelace')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Mark attended|Undo attended/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Attended')).toBeInTheDocument();
  });

  it('allows undo but not new marks at a cancelled event', async () => {
    setup({ event: { status: 'cancelled' } });
    await screen.findByText('Ada Lovelace');

    expect(screen.getByRole('button', { name: 'Undo attended, Grace Hopper' })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Mark attended, Ada Lovelace' }),
    ).not.toBeInTheDocument();
  });

  it('shows an empty state when nobody is going', async () => {
    setup({ attendees: ok([]) });
    expect(await screen.findByText('Nobody has marked going yet')).toBeInTheDocument();
  });

  it('renders not-found when the database refuses the list', async () => {
    setup({ attendees: { data: null, error: { message: 'no', code: '42501' } } });
    expect(await screen.findByText('not found page')).toBeInTheDocument();
  });
});
