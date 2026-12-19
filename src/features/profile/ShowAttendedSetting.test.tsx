import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import type { QueryResult } from '../../test/supabaseMock';
import { ProfilePage } from './ProfilePage';

const ok = (data: unknown): QueryResult => ({ data, error: null });

const PROFILE = {
  id: 'user-1',
  display_name: 'Ada Lovelace',
  email: 'student@example.com',
  role: 'user',
  show_attended: false,
  created_at: '2026-01-01T00:00:00Z',
};

const LABEL = 'Show my attended events on my profile';

function renderProfile(profile: Record<string, unknown> = PROFILE, update: QueryResult = ok(null)) {
  return renderWithProviders(
    <MemoryRouter>
      <ProfilePage />
    </MemoryRouter>,
    {
      supabase: {
        initialSession: makeSession(makeUser({ id: 'user-1' })),
        tables: {
          profiles: ok(profile),
          rsvps: ok([]),
          memberships: ok([]),
          attendance_verifications: ok([]),
          badges: ok([]),
          user_badges: ok([]),
        },
        updates: { profiles: update },
      },
    },
  );
}

describe('ShowAttendedSetting', () => {
  it('is off by default and says who will see attended events and badges', async () => {
    renderProfile();

    const section = await screen.findByRole('region', { name: 'Profile visibility' });
    const box = within(section).getByRole('checkbox', { name: LABEL });
    expect(box).not.toBeChecked();
    expect(box).toHaveAccessibleDescription(
      'When this is on, anyone signed in who opens your profile sees the events you attended and your badges.',
    );
  });

  it('shows the saved setting', async () => {
    renderProfile({ ...PROFILE, show_attended: true });

    expect(await screen.findByRole('checkbox', { name: LABEL })).toBeChecked();
  });

  it('saves the change for the signed-in user only, and stays on', async () => {
    const { mock } = renderProfile();

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    await waitFor(() => expect(mock.updateCalls).toEqual([['profiles', { show_attended: true }]]));
    expect(mock.eqCalls).toContainEqual(['id', 'user-1']);
    expect(screen.getByRole('checkbox', { name: LABEL })).toBeChecked();
    expect(screen.queryByText("Couldn't save. Try again.")).not.toBeInTheDocument();
  });

  it('turns it off again', async () => {
    const { mock } = renderProfile({ ...PROFILE, show_attended: true });

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    await waitFor(() => expect(mock.updateCalls).toEqual([['profiles', { show_attended: false }]]));
    expect(screen.getByRole('checkbox', { name: LABEL })).not.toBeChecked();
  });

  it('moves back and says so when saving fails', async () => {
    renderProfile(PROFILE, { data: null, error: { message: 'boom' } });

    fireEvent.click(await screen.findByRole('checkbox', { name: LABEL }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't save. Try again.");
    expect(screen.getByRole('checkbox', { name: LABEL })).not.toBeChecked();
  });
});
