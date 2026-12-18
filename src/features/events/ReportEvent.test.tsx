import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { WriteResult } from '../../test/supabaseMock';
import { ReportEvent } from './ReportEvent';

const REASON = 'The time on this event is wrong.';

function renderReport({
  signedIn = true,
  insert,
}: { signedIn?: boolean; insert?: WriteResult } = {}) {
  return renderWithProviders(<ReportEvent eventId="e1" />, {
    supabase: {
      initialSession: signedIn ? makeSession(makeUser({ id: 'user-1' })) : null,
      inserts: insert ? { event_reports: insert } : {},
    },
  });
}

async function openForm() {
  fireEvent.click(await screen.findByRole('button', { name: 'Report' }));
  return screen.getByRole('textbox', { name: "What's wrong with this event?" });
}

function send() {
  fireEvent.click(screen.getByRole('button', { name: 'Send report' }));
}

describe('ReportEvent', () => {
  it('is absent for a signed-out visitor', async () => {
    renderReport({ signedIn: false });
    // Let the session settle, then check nothing appeared.
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('is a quiet action that opens the form in place, ready to type', async () => {
    renderReport();
    const opener = await screen.findByRole('button', { name: 'Report' });
    expect(opener.className).toContain('text-primary');
    expect(opener.className).not.toContain('bg-primary');

    const reason = await openForm();

    expect(screen.getByRole('form', { name: 'Report this event' })).toBeInTheDocument();
    expect(reason).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
  });

  it('sends the trimmed reason for this event and confirms in place', async () => {
    const { mock } = renderReport();
    const reason = await openForm();

    fireEvent.change(reason, { target: { value: `  ${REASON}\n` } });
    send();

    const confirmation = await screen.findByRole('status');
    expect(confirmation).toHaveTextContent('Report sent');
    expect(confirmation).toHaveFocus();
    expect(mock.insertCalls).toEqual([['event_reports', { event_id: 'e1', reason: REASON }]]);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Report' })).not.toBeInTheDocument();
  });

  it.each([
    ['', "Say what's wrong with this event."],
    ['Too short', 'Use at least 10 characters.'],
    ['x'.repeat(501), 'Use 500 characters or fewer.'],
  ])('refuses %j before sending, with "%s" under the field', async (value, message) => {
    const { mock } = renderReport();
    const reason = await openForm();

    fireEvent.change(reason, { target: { value } });
    send();

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason).toHaveAccessibleDescription(message);
    expect(reason).toHaveFocus();
    expect(mock.insertCalls).toEqual([]);
  });

  it('clears the field error once the reason changes', async () => {
    renderReport();
    const reason = await openForm();
    send();
    expect(await screen.findByText("Say what's wrong with this event.")).toBeInTheDocument();

    fireEvent.change(reason, { target: { value: 'T' } });

    expect(screen.queryByText("Say what's wrong with this event.")).not.toBeInTheDocument();
    expect(reason).not.toHaveAttribute('aria-invalid');
  });

  it('says so when the person already has an open report about the event', async () => {
    renderReport({
      insert: { data: null, error: { message: 'duplicate key value', code: '23505' } },
    });
    fireEvent.change(await openForm(), { target: { value: REASON } });
    send();

    expect(await screen.findByRole('status')).toHaveTextContent(
      "You've already reported this event. The admin will review it.",
    );
  });

  it('keeps the form and the text when sending fails, and can send again', async () => {
    let attempts = 0;
    const { mock } = renderReport({
      insert: () => {
        attempts += 1;
        return Promise.resolve(
          attempts === 1
            ? { data: null, error: { message: 'Failed to fetch' } }
            : { data: null, error: null },
        );
      },
    });
    const reason = await openForm();
    fireEvent.change(reason, { target: { value: REASON } });
    send();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't send the report. Try again.",
    );
    expect(reason).toHaveValue(REASON);

    send();

    expect(await screen.findByRole('status')).toHaveTextContent('Report sent');
    expect(mock.insertCalls).toHaveLength(2);
  });

  it('closes on Cancel without sending, and returns focus to Report', async () => {
    const { mock } = renderReport();
    fireEvent.change(await openForm(), { target: { value: REASON } });

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    const opener = await screen.findByRole('button', { name: 'Report' });
    expect(opener).toHaveFocus();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(mock.insertCalls).toEqual([]);

    // Opening again starts from an empty reason.
    expect(await openForm()).toHaveValue('');
  });
});
