import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail, makeEventListItem } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession } from '../../test/supabaseMock';
import type { SupabaseMockOptions, QueryResult } from '../../test/supabaseMock';
import { EventDialog } from './EventDialog';
import { queryKeys } from './queries';
import type { EventsInRange } from './types';

// Far enough ahead that the event has not ended, whatever day the tests run.
const UPCOMING = {
  starts_at: '2099-03-10T14:00:00Z',
  ends_at: '2099-03-10T15:30:00Z',
};

const NOT_GOING: QueryResult = { data: null, error: null };
const GOING: QueryResult = { data: { event_id: 'e1' }, error: null };

interface Held {
  release: (result?: QueryResult) => void;
  write: () => Promise<QueryResult>;
}

/** A write that stays open until the test releases it. */
function holdWrite(): Held {
  let release: Held['release'] = () => undefined;
  const write = () =>
    new Promise<QueryResult>((resolve) => {
      release = (result = { data: null, error: null }) => resolve(result);
    });
  return {
    write,
    release: (result) => {
      release(result);
    },
  };
}

function renderGoing(
  event: Record<string, unknown> = {},
  supabase: SupabaseMockOptions = {},
  signedIn = true,
) {
  return renderWithProviders(
    <MemoryRouter initialEntries={['/event/e1']}>
      <EventDialog id="e1" onClose={() => undefined} />
    </MemoryRouter>,
    {
      supabase: {
        initialSession: signedIn ? makeSession() : null,
        ...supabase,
        tables: {
          events: { data: makeEventDetail({ ...UPCOMING, ...event }), error: null },
          rsvps: NOT_GOING,
          ...supabase.tables,
        },
      },
    },
  );
}

async function findEnabled(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  return button;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GoingButton', () => {
  describe('not going', () => {
    it('shows "I\'m going" with the count', async () => {
      renderGoing();

      expect(await findEnabled("I'm going")).toBeInTheDocument();
      expect(screen.getByText('3 going')).toBeInTheDocument();
    });
  });

  describe('going', () => {
    it('shows "Going" for someone who already is', async () => {
      renderGoing({}, { tables: { rsvps: GOING } });

      expect(await findEnabled('Going')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: "I'm going" })).not.toBeInTheDocument();
    });
  });

  describe('marking going', () => {
    it('changes the button and the count at once, before the write finishes', async () => {
      const held = holdWrite();
      const { mock } = renderGoing({}, { inserts: { rsvps: held.write } });

      fireEvent.click(await findEnabled("I'm going"));

      // Views hear about cache changes on the next tick; the write is still held open here.
      expect(await screen.findByRole('button', { name: 'Going' })).toBeInTheDocument();
      expect(screen.getByText('4 going')).toBeInTheDocument();
      expect(mock.insertCalls).toEqual([['rsvps', { event_id: 'e1', user_id: 'user-1' }]]);

      held.release();
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Going' })).toBeInTheDocument();
      });
      expect(screen.getByText('4 going')).toBeInTheDocument();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('treats an RSVP that already exists as done', async () => {
      renderGoing(
        {},
        { inserts: { rsvps: { data: null, error: { message: 'duplicate', code: '23505' } } } },
      );

      fireEvent.click(await findEnabled("I'm going"));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Going' })).toBeInTheDocument();
      });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('fails with the standard inline error while offline, instead of waiting to be sent', async () => {
      renderGoing(
        {},
        { inserts: { rsvps: { data: null, error: { message: 'TypeError: Failed to fetch' } } } },
      );
      const button = await findEnabled("I'm going");

      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      act(() => {
        window.dispatchEvent(new Event('offline'));
      });
      fireEvent.click(button);

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
      expect(screen.getByRole('button', { name: "I'm going" })).toBeInTheDocument();
      expect(screen.getByText('3 going')).toBeInTheDocument();
    });

    it('rolls back and says so when the write fails', async () => {
      renderGoing({}, { inserts: { rsvps: { data: null, error: { message: 'boom' } } } });

      fireEvent.click(await findEnabled("I'm going"));

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
      expect(screen.getByRole('button', { name: "I'm going" })).toBeInTheDocument();
      expect(screen.getByText('3 going')).toBeInTheDocument();
    });

    it('clears the message when the next try starts', async () => {
      const held = holdWrite();
      renderGoing(
        {},
        {
          inserts: {
            rsvps: (() => {
              let calls = 0;
              return () => {
                calls += 1;
                return calls === 1
                  ? Promise.resolve({ data: null, error: { message: 'boom' } })
                  : held.write();
              };
            })(),
          },
        },
      );

      fireEvent.click(await findEnabled("I'm going"));
      await screen.findByRole('alert');
      fireEvent.click(screen.getByRole('button', { name: "I'm going" }));

      await waitFor(() => {
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      });
      held.release();
    });

    it('says "1 going" for the first person and "Be the first to go" at zero', async () => {
      renderGoing({ going_count: 0 });

      expect(await screen.findByText('Be the first to go')).toBeInTheDocument();
      fireEvent.click(await findEnabled("I'm going"));

      expect(await screen.findByText('1 going')).toBeInTheDocument();
      expect(screen.queryByText('Be the first to go')).not.toBeInTheDocument();
    });
  });

  describe('taking it back', () => {
    it('changes the button and the count at once', async () => {
      const held = holdWrite();
      const { mock } = renderGoing(
        {},
        { tables: { rsvps: GOING }, deletes: { rsvps: held.write } },
      );

      fireEvent.click(await findEnabled('Going'));

      expect(await screen.findByRole('button', { name: "I'm going" })).toBeInTheDocument();
      expect(screen.getByText('2 going')).toBeInTheDocument();
      expect(mock.deleteCalls).toEqual([
        {
          table: 'rsvps',
          filters: [
            ['event_id', 'e1'],
            ['user_id', 'user-1'],
          ],
        },
      ]);
      held.release();
    });

    it('rolls back when the write fails', async () => {
      renderGoing(
        {},
        {
          tables: { rsvps: GOING },
          deletes: { rsvps: { data: null, error: { message: 'boom' } } },
        },
      );

      fireEvent.click(await findEnabled('Going'));

      expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
      expect(screen.getByRole('button', { name: 'Going' })).toBeInTheDocument();
      expect(screen.getByText('3 going')).toBeInTheDocument();
    });

    it('never shows a negative count', async () => {
      renderGoing({ going_count: 0 }, { tables: { rsvps: GOING } });

      fireEvent.click(await findEnabled('Going'));

      expect(screen.getByText('Be the first to go')).toBeInTheDocument();
    });
  });

  describe('double tap', () => {
    it('sends one request and ends in the state of the first tap', async () => {
      const held = holdWrite();
      const { mock } = renderGoing({}, { inserts: { rsvps: held.write } });
      const button = await findEnabled("I'm going");

      fireEvent.click(button);
      fireEvent.click(button);
      fireEvent.click(await screen.findByRole('button', { name: 'Going' }));
      fireEvent.click(screen.getByRole('button', { name: 'Going' }));

      expect(mock.insertCalls).toHaveLength(1);
      expect(mock.deleteCalls).toHaveLength(0);
      held.release();

      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Going' })).toBeInTheDocument();
      });
      expect(screen.getByText('4 going')).toBeInTheDocument();
    });

    it('accepts a tap again once the request has finished', async () => {
      const { mock } = renderGoing({});

      fireEvent.click(await findEnabled("I'm going"));
      // Settling is asynchronous; keep tapping until the next tap is accepted.
      await waitFor(() => {
        const going = screen.queryByRole('button', { name: 'Going' });
        if (going) fireEvent.click(going);
        expect(mock.deleteCalls).toHaveLength(1);
      });

      expect(mock.insertCalls).toHaveLength(1);
      expect(await screen.findByRole('button', { name: "I'm going" })).toBeInTheDocument();
    });
  });

  describe('the calendar behind', () => {
    const range = {
      start: new Date('2099-03-01T05:00:00Z'),
      end: new Date('2099-04-01T04:00:00Z'),
    };

    function seed(client: ReturnType<typeof renderGoing>['queryClient'], going: boolean) {
      const key = queryKeys.range('user-1', range);
      const data: EventsInRange = {
        events: [
          {
            ...makeEventListItem(UPCOMING),
            organization: { label: 'RA event', color_key: 'teal' },
          },
          { ...makeEventListItem({ id: 'e2', ...UPCOMING, going_count: 9 }) },
        ] as EventsInRange['events'],
        goingIds: going ? ['e1'] : [],
      };
      client.setQueryData(key, data);
      return key;
    }

    it('updates the range query at once for the event, and only that event', async () => {
      const held = holdWrite();
      const { queryClient } = renderGoing({}, { inserts: { rsvps: held.write } });
      const key = seed(queryClient, false);

      fireEvent.click(await findEnabled("I'm going"));

      const cached = queryClient.getQueryData<EventsInRange>(key);
      expect(cached?.goingIds).toEqual(['e1']);
      expect(cached?.events.map((event) => event.going_count)).toEqual([4, 9]);
      held.release();
    });

    it('removes the marker when going is taken back', async () => {
      const held = holdWrite();
      const { queryClient } = renderGoing(
        {},
        { tables: { rsvps: GOING }, deletes: { rsvps: held.write } },
      );
      const key = seed(queryClient, true);

      fireEvent.click(await findEnabled('Going'));

      const cached = queryClient.getQueryData<EventsInRange>(key);
      expect(cached?.goingIds).toEqual([]);
      expect(cached?.events.map((event) => event.going_count)).toEqual([2, 9]);
      held.release();
    });

    it('puts the range query back when the write fails', async () => {
      const { queryClient } = renderGoing(
        {},
        { inserts: { rsvps: { data: null, error: { message: 'boom' } } } },
      );
      const key = seed(queryClient, false);
      const before = queryClient.getQueryData<EventsInRange>(key);

      fireEvent.click(await findEnabled("I'm going"));
      await screen.findByRole('alert');

      expect(queryClient.getQueryData<EventsInRange>(key)).toEqual(before);
    });
  });

  describe('signed out', () => {
    it('offers to sign in, remembering the event to come back to', async () => {
      const router = createMemoryRouter(
        [
          {
            path: '/event/:id',
            element: <EventDialog id="e1" onClose={() => undefined} />,
          },
          { path: '/sign-in', element: <p>Sign in page</p> },
        ],
        { initialEntries: ['/event/e1'] },
      );
      renderWithProviders(<RouterProvider router={router} />, {
        supabase: {
          initialSession: null,
          tables: { events: { data: makeEventDetail(UPCOMING), error: null } },
        },
      });

      const link = await screen.findByRole('link', { name: 'Sign in to mark going' });
      expect(link).toHaveAttribute('href', '/sign-in');
      fireEvent.click(link);

      await waitFor(() => {
        expect(router.state.location.pathname).toBe('/sign-in');
      });
      expect(router.state.location.state).toEqual({ from: '/event/e1' });
    });

    it('never writes', async () => {
      const { mock } = renderGoing({}, {}, false);

      await screen.findByRole('link', { name: 'Sign in to mark going' });

      expect(mock.fromCalls).not.toContain('rsvps');
      expect(mock.insertCalls).toHaveLength(0);
    });
  });

  describe('closed events', () => {
    it('is disabled once the event has ended', async () => {
      renderGoing({ starts_at: '2020-03-10T14:00:00Z', ends_at: '2020-03-10T15:30:00Z' });

      const button = await screen.findByRole('button', { name: 'Event ended' });

      expect(button).toBeDisabled();
    });

    it('is disabled for a cancelled event', async () => {
      const { mock } = renderGoing({ status: 'cancelled' });

      const button = await screen.findByRole('button', { name: 'Cancelled' });
      fireEvent.click(button);

      expect(button).toBeDisabled();
      expect(mock.insertCalls).toHaveLength(0);
    });

    it('is disabled, and not a sign-in link, for a signed-out visitor to an ended event', async () => {
      renderGoing(
        { ends_at: '2020-03-10T15:30:00Z', starts_at: '2020-03-10T14:00:00Z' },
        {},
        false,
      );

      expect(await screen.findByRole('button', { name: 'Event ended' })).toBeDisabled();
      expect(screen.queryByRole('link', { name: 'Sign in to mark going' })).not.toBeInTheDocument();
    });

    it('keeps showing "Going" for someone who was going', async () => {
      renderGoing({ status: 'cancelled' }, { tables: { rsvps: GOING } });

      const button = await screen.findByRole('button', { name: 'Going' });

      expect(button).toBeDisabled();
    });
  });

  describe('loading and failure of the RSVP lookup', () => {
    it('offers Retry when it cannot tell whether you are going', async () => {
      const { mock } = renderGoing(
        {},
        { tables: { rsvps: { data: null, error: { message: 'boom' } } } },
      );

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent("Couldn't check your RSVP.");
      const before = mock.fromCalls.filter((table) => table === 'rsvps').length;
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));

      await waitFor(() => {
        expect(mock.fromCalls.filter((table) => table === 'rsvps').length).toBeGreaterThan(before);
      });
    });
  });

  describe('attendee count', () => {
    it('is a polite live region', async () => {
      renderGoing();
      const count = await screen.findByText('3 going');

      const region = count.closest('[aria-live]');
      expect(region).toHaveAttribute('aria-live', 'polite');
      expect(region).toHaveAttribute('aria-atomic', 'true');
    });
  });
});
