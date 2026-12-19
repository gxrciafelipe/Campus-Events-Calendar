import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeEventDetail } from '../../test/eventFixtures';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult, WriteResult } from '../../test/supabaseMock';
import { RequestAttendance } from './RequestAttendance';

const ok = (data: unknown): QueryResult => ({ data, error: null });

// The fixture event runs 14:00 to 15:30 UTC on March 10, 2026. Hosts are h1 and h2.
const DURING = new Date('2026-03-10T14:30:00Z');
const AFTER_END = new Date('2026-03-12T12:00:00Z');
const BEFORE = new Date('2026-03-10T13:29:00Z');
const CLOSED = new Date('2026-03-17T15:31:00Z');

afterEach(() => {
  vi.useRealTimers();
});

function setup({
  now = DURING,
  userId = 'u1' as string | null,
  event = {},
  request = ok(null),
  verification = ok(null),
  insert,
}: {
  now?: Date;
  userId?: string | null;
  event?: Record<string, unknown>;
  request?: QueryResult;
  verification?: QueryResult;
  insert?: WriteResult;
} = {}) {
  vi.useFakeTimers({ toFake: ['Date'], now });
  return renderWithProviders(<RequestAttendance event={makeEventDetail(event)} />, {
    supabase: {
      initialSession: userId === null ? null : makeSession(makeUser({ id: userId })),
      tables: { attendance_requests: request, attendance_verifications: verification },
      inserts: insert ? { attendance_requests: insert } : {},
    },
  });
}

describe('RequestAttendance', () => {
  it('offers "I was there" during the window, and sends a request for the event', async () => {
    const { mock } = setup();

    fireEvent.click(await screen.findByRole('button', { name: 'I was there' }));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Request sent. Waiting for a host.',
    );
    expect(screen.queryByRole('button', { name: 'I was there' })).not.toBeInTheDocument();
    expect(mock.insertCalls).toContainEqual(['attendance_requests', { event_id: 'e1' }]);
  });

  it('is offered after the event ends, while the window is still open', async () => {
    setup({ now: AFTER_END });
    expect(await screen.findByRole('button', { name: 'I was there' })).toBeInTheDocument();
  });

  it('keeps the action and says so when sending fails', async () => {
    setup({ insert: { data: null, error: { message: 'denied', code: '42501' } } });

    fireEvent.click(await screen.findByRole('button', { name: 'I was there' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't send the request. Try again.",
    );
    expect(screen.getByRole('button', { name: 'I was there' })).toBeInTheDocument();
  });

  it('shows a pending request as waiting for a host', async () => {
    setup({ request: ok({ status: 'pending' }) });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Request sent. Waiting for a host.',
    );
  });

  it('shows a declined request, with no way to ask again', async () => {
    setup({ request: ok({ status: 'declined' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Request declined');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('confirms attendance once accepted', async () => {
    setup({ request: ok({ status: 'accepted' }), verification: ok({ event_id: 'e1' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Attendance confirmed');
  });

  it('confirms attendance for someone a host marked from the going list', async () => {
    setup({ verification: ok({ event_id: 'e1' }) });
    expect(await screen.findByRole('status')).toHaveTextContent('Attendance confirmed');
    expect(screen.queryByRole('button', { name: 'I was there' })).not.toBeInTheDocument();
  });

  it('offers a retry when the request cannot be checked', async () => {
    setup({ request: { data: null, error: { message: 'boom' } } });
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't check your attendance.");
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it.each([
    ['before the window opens', { now: BEFORE }],
    ['after the window closes', { now: CLOSED }],
    ['to a host of the event', { userId: 'h1' }],
    ['to a visitor', { userId: null }],
    ['at a cancelled event', { event: { status: 'cancelled' } }],
    ['at a draft event', { event: { status: 'draft' } }],
  ])('is absent %s, and asks nothing', async (_case, options) => {
    const { mock } = setup(options);

    // Let the session settle, so a query that was going to start has started.
    await waitFor(() => expect(mock.onAuthStateChange).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole('button', { name: 'I was there' })).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(mock.fromCalls).not.toContain('attendance_requests');
  });
});
