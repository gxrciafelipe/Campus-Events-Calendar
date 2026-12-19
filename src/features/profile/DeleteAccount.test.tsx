import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { FunctionAnswer, FunctionResult } from '../../test/supabaseMock';
import { DeleteAccount } from './DeleteAccount';

const CONFIRM_LABEL = 'Type “delete” to confirm';

const MOVIE = { id: 'movie', title: 'Movie night', startsAt: '2026-12-20T23:00:00Z' };
const TRIVIA = { id: 'trivia', title: 'Trivia', startsAt: '2026-12-22T15:30:00Z' };

function renderSection(answer?: FunctionResult) {
  return renderWithProviders(
    <MemoryRouter initialEntries={['/profile']}>
      <Routes>
        <Route path="/profile" element={<DeleteAccount />} />
        <Route path="/" element={<p>Calendar home</p>} />
        <Route path="/event/:id" element={<p>Event page</p>} />
      </Routes>
    </MemoryRouter>,
    {
      supabase: {
        initialSession: makeSession(makeUser({ id: 'user-1' })),
        functions: answer === undefined ? {} : { 'delete-account': answer },
      },
      seedCache: (queryClient) => queryClient.setQueryData(['profile', 'badges', 'user-1'], []),
    },
  );
}

function openDialog() {
  fireEvent.click(screen.getByRole('button', { name: 'Delete account' }));
  return screen.getByRole('alertdialog', { name: 'Delete your account?' });
}

function type(value: string) {
  fireEvent.change(screen.getByLabelText(CONFIRM_LABEL), { target: { value } });
}

function confirmButton(dialog: HTMLElement) {
  return within(dialog).getByRole('button', { name: 'Delete account' });
}

describe('DeleteAccount', () => {
  it('opens a confirmation that says what goes and what stays, with the field focused', () => {
    renderSection();

    const dialog = openDialog();
    expect(dialog).toHaveAccessibleDescription(
      /deletes your profile, email, going marks, attended events, badges.*Events you created stay.*can't be undone/,
    );
    expect(screen.getByLabelText(CONFIRM_LABEL)).toHaveFocus();
  });

  it.each([
    ['nothing', '', true],
    ['another word', 'remove', true],
    ['part of the word', 'delet', true],
    ['more than the word', 'delete it', true],
    ['the word', 'delete', false],
    ['the word with a capital and spaces', '  Delete ', false],
  ])('with %s typed, Delete account is disabled: %s', (_label, value, disabled) => {
    renderSection();
    const dialog = openDialog();

    type(value);

    if (disabled) expect(confirmButton(dialog)).toBeDisabled();
    else expect(confirmButton(dialog)).toBeEnabled();
  });

  it('calls nothing until the word is typed, even when the form is submitted', () => {
    const { mock } = renderSection();
    const dialog = openDialog();

    type('nope');
    fireEvent.submit(within(dialog).getByLabelText(CONFIRM_LABEL));

    expect(mock.functionCalls).toEqual([]);
  });

  it('deletes through the function, then leaves the profile and signs out on this device only', async () => {
    const { mock, queryClient } = renderSection({ status: 200, body: { status: 'deleted' } });
    const dialog = openDialog();

    type('delete');
    fireEvent.click(confirmButton(dialog));

    expect(await screen.findByText('Calendar home')).toBeInTheDocument();
    // The account comes from the session's token alone: nothing names it in the call.
    expect(mock.functionCalls).toEqual([{ name: 'delete-account', options: { method: 'POST' } }]);
    await waitFor(() => expect(mock.signOut).toHaveBeenCalledWith({ scope: 'local' }));
    await waitFor(() => expect(queryClient.getQueryCache().getAll()).toEqual([]));
  });

  it('lists the events the person hosts alone and keeps the account', async () => {
    const { mock } = renderSection({
      status: 409,
      body: { error: 'only_host', message: 'From the server', events: [MOVIE, TRIVIA] },
    });
    const dialog = openDialog();

    type('delete');
    fireEvent.click(confirmButton(dialog));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent(
      "You're the only host of 2 upcoming events. Add another host or cancel them first, then delete your account.",
    );
    // Campus time: 23:00 UTC on December 20 is 6:00 PM in Detroit.
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([
      'Movie night · Sunday, December 20, 2026, 6:00 PM',
      'Trivia · Tuesday, December 22, 2026, 10:30 AM',
    ]);
    expect(within(alert).getByRole('link', { name: 'Movie night' })).toHaveAttribute(
      'href',
      '/event/movie',
    );
    expect(mock.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText('Calendar home')).not.toBeInTheDocument();
  });

  it('says it once for a single event', async () => {
    renderSection({ status: 409, body: { error: 'only_host', events: [MOVIE] } });
    const dialog = openDialog();

    type('delete');
    fireEvent.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      "You're the only host of an upcoming event. Add another host or cancel it first, then delete your account.",
    );
  });

  it.each<[string, FunctionAnswer, string]>([
    [
      'an expired session',
      { status: 401, body: { error: 'unauthorized' } },
      'Your sign-in has expired. Sign in again, then delete your account.',
    ],
    [
      'a server error',
      { status: 500, body: { error: 'delete failed' } },
      "Couldn't delete your account. Nothing was deleted. Try again.",
    ],
    ['no connection', 'network', "Couldn't delete your account. Nothing was deleted. Try again."],
    [
      'a 409 without events',
      { status: 409, body: { error: 'only_host', events: [] } },
      "Couldn't delete your account. Nothing was deleted. Try again.",
    ],
  ])('on %s, says so and stays signed in', async (_label, answer, message) => {
    const { mock } = renderSection(answer);
    const dialog = openDialog();

    type('delete');
    fireEvent.click(confirmButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(mock.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText('Calendar home')).not.toBeInTheDocument();
  });

  it('cannot be closed while the deletion runs', async () => {
    let answer: (value: FunctionAnswer) => void = () => {};
    renderSection(
      () =>
        new Promise<FunctionAnswer>((resolve) => {
          answer = resolve;
        }),
    );
    const dialog = openDialog();

    type('delete');
    fireEvent.click(confirmButton(dialog));

    const keep = within(dialog).getByRole('button', { name: 'Keep account' });
    await waitFor(() => expect(keep).toBeDisabled());
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    answer({ status: 200, body: { status: 'deleted' } });
    expect(await screen.findByText('Calendar home')).toBeInTheDocument();
  });

  it('Keep account closes the dialog without deleting anything', () => {
    const { mock } = renderSection();
    const dialog = openDialog();

    type('delete');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep account' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mock.functionCalls).toEqual([]);
  });
});
