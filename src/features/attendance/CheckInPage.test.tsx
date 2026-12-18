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

// Two walk-ins waiting, one already declined, and the admin's own request.
const REQUESTS = [
  {
    user_id: 'w1',
    display_name: 'Wes Walkin',
    status: 'pending',
    created_at: '2026-03-10T14:10:00Z',
  },
  {
    user_id: 'w2',
    display_name: 'Kim Late',
    status: 'pending',
    created_at: '2026-03-10T14:20:00Z',
  },
  {
    user_id: 'w3',
    display_name: 'Lou Declined',
    status: 'declined',
    created_at: '2026-03-10T14:05:00Z',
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
  requests = ok([]),
  accept = ok('accepted'),
  decline = ok('declined'),
}: {
  now?: Date;
  userId?: string;
  attendees?: QueryResult;
  event?: Record<string, unknown>;
  insert?: WriteResult;
  del?: WriteResult;
  requests?: QueryResult;
  accept?: WriteResult;
  decline?: WriteResult;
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
      rpcs: {
        event_attendees: attendees,
        event_attendance_requests: requests,
        accept_attendance_request: accept,
        decline_attendance_request: decline,
      },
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

  describe('attendance requests', () => {
    async function requestRow(name: string) {
      const section = await screen.findByRole('region', { name: /^Requests/ });
      const item = within(section).getByText(name).closest('li');
      if (!item) throw new Error(`No request row for ${name}`);
      return within(item);
    }

    it('lists pending requests above the going list, each with Accept and Decline', async () => {
      setup({ requests: ok(REQUESTS) });

      const heading = await screen.findByRole('heading', { name: 'Requests (2)' });
      expect(follows(heading, screen.getByRole('searchbox', { name: 'Search by name' }))).toBe(
        true,
      );
      const wes = await requestRow('Wes Walkin');
      expect(wes.getByRole('button', { name: 'Accept, Wes Walkin' })).toBeInTheDocument();
      expect(wes.getByRole('button', { name: 'Decline, Wes Walkin' })).toBeInTheDocument();
      expect(screen.queryByText('Lou Declined')).not.toBeInTheDocument();
    });

    it('accepts at once, then keeps it once saved, and refreshes who attended', async () => {
      let release: (result: QueryResult) => void = () => undefined;
      const held = new Promise<QueryResult>((resolve) => {
        release = resolve;
      });
      const { mock } = setup({ requests: ok(REQUESTS), accept: () => held });
      const wes = await requestRow('Wes Walkin');

      fireEvent.click(wes.getByRole('button', { name: 'Accept, Wes Walkin' }));

      // Optimistic: gone before the database answers.
      expect(await screen.findByRole('heading', { name: 'Requests (1)' })).toBeInTheDocument();
      expect(screen.queryByText('Wes Walkin')).not.toBeInTheDocument();
      expect(mock.rpcCalls).toContainEqual({
        name: 'accept_attendance_request',
        args: { event_id: 'e1', user_id: 'w1' },
      });
      const listsBefore = mock.rpcCalls.filter((call) => call.name === 'event_attendees').length;

      await act(async () => {
        release(ok('accepted'));
        await held;
      });
      expect(screen.getByRole('heading', { name: 'Requests (1)' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      await waitFor(() => {
        expect(
          mock.rpcCalls.filter((call) => call.name === 'event_attendees').length,
        ).toBeGreaterThan(listsBefore);
      });
    });

    it('declines, and the section goes when no request is left', async () => {
      const { mock } = setup({ requests: ok(REQUESTS.slice(0, 1)) });
      const wes = await requestRow('Wes Walkin');

      fireEvent.click(wes.getByRole('button', { name: 'Decline, Wes Walkin' }));

      await waitFor(() => {
        expect(screen.queryByRole('heading', { name: /^Requests/ })).not.toBeInTheDocument();
      });
      expect(mock.rpcCalls).toContainEqual({
        name: 'decline_attendance_request',
        args: { event_id: 'e1', user_id: 'w1' },
      });
    });

    it('puts an accepted request back and says so when the write fails', async () => {
      setup({
        requests: ok(REQUESTS),
        accept: { data: null, error: { message: 'denied', code: '42501' } },
      });
      const wes = await requestRow('Wes Walkin');

      fireEvent.click(wes.getByRole('button', { name: 'Accept, Wes Walkin' }));

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
      expect(await screen.findByRole('heading', { name: 'Requests (2)' })).toBeInTheDocument();
      expect(
        (await requestRow('Wes Walkin')).getByRole('button', { name: 'Accept, Wes Walkin' }),
      ).toBeInTheDocument();
    });

    it('puts a declined request back when the write fails', async () => {
      setup({
        requests: ok(REQUESTS),
        decline: { data: null, error: { message: 'offline', code: '08006' } },
      });
      const kim = await requestRow('Kim Late');

      fireEvent.click(kim.getByRole('button', { name: 'Decline, Kim Late' }));

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(await screen.findByRole('heading', { name: 'Requests (2)' })).toBeInTheDocument();
    });

    it('drops a request the person withdrew meanwhile, without an error', async () => {
      setup({
        requests: ok(REQUESTS),
        accept: { data: null, error: { message: 'gone', code: 'P0002' } },
      });
      const wes = await requestRow('Wes Walkin');

      fireEvent.click(wes.getByRole('button', { name: 'Accept, Wes Walkin' }));

      expect(await screen.findByRole('heading', { name: 'Requests (1)' })).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('has no section at all when nothing is pending', async () => {
      setup({ requests: ok(REQUESTS.slice(2)) });
      await screen.findByText('Ada Lovelace');

      expect(screen.queryByRole('heading', { name: /^Requests/ })).not.toBeInTheDocument();
    });

    it('shows walk-in requests even when nobody is going', async () => {
      setup({ attendees: ok([]), requests: ok(REQUESTS) });

      expect(await screen.findByRole('heading', { name: 'Requests (2)' })).toBeInTheDocument();
      expect(await screen.findByText('Nobody has marked going yet')).toBeInTheDocument();
    });

    it('offers decline but not accept at a cancelled event', async () => {
      setup({ requests: ok(REQUESTS), event: { status: 'cancelled' } });
      const wes = await requestRow('Wes Walkin');

      expect(wes.getByRole('button', { name: 'Decline, Wes Walkin' })).toBeInTheDocument();
      expect(wes.queryByRole('button', { name: 'Accept, Wes Walkin' })).not.toBeInTheDocument();
    });

    // In practice the admin's: a host cannot request at their own event.
    it("gives no control on the signed-in person's own request", async () => {
      setup({
        userId: 'w2',
        requests: ok(REQUESTS),
        event: { hosts: [{ user_id: 'w2', display_name: 'Kim Late' }] },
      });
      const own = await requestRow('Kim Late');

      expect(own.queryByRole('button')).not.toBeInTheDocument();
      expect(own.getByText('You')).toBeInTheDocument();
    });

    it.each([
      ['to a member who is not a host', { userId: 'member-1' }],
      ['before the window opens', { now: BEFORE }],
      ['after the window closes', { now: CLOSED }],
    ])('is not shown %s, and the requests are never asked for', async (_case, options) => {
      const { mock } = setup({ requests: ok(REQUESTS), ...options });
      await screen.findByText('Ada Lovelace');

      expect(screen.queryByRole('heading', { name: /^Requests/ })).not.toBeInTheDocument();
      expect(mock.rpcCalls.map((call) => call.name)).not.toContain('event_attendance_requests');
    });
  });
});

function follows(first: Element, second: Element) {
  return Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
}
