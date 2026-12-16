import { screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import { useProfile } from './useProfile';

function ProfileView() {
  const profile = useProfile();
  if (profile.isError) return <p>error: {profile.error.message}</p>;
  if (profile.data) return <p>{`${profile.data.display_name} (${profile.data.role})`}</p>;
  return <p>{profile.fetchStatus === 'idle' ? 'idle' : 'loading'}</p>;
}

const signedIn = makeSession(makeUser({ id: 'user-42' }));

describe('useProfile', () => {
  it('returns the profile row, including role, for the signed-in user', async () => {
    const row = {
      id: 'user-42',
      email: 'ada@example.com',
      display_name: 'Ada',
      role: 'admin',
      created_at: '2026-01-01T00:00:00Z',
    };
    const { mock } = renderWithProviders(<ProfileView />, {
      supabase: { initialSession: signedIn, tables: { profiles: { data: row, error: null } } },
    });

    expect(await screen.findByText('Ada (admin)')).toBeInTheDocument();
    expect(mock.fromCalls).toEqual(['profiles']);
    expect(mock.eqCalls).toEqual([['id', 'user-42']]);
  });

  it('surfaces the error when the profile cannot be loaded', async () => {
    renderWithProviders(<ProfileView />, {
      supabase: {
        initialSession: signedIn,
        tables: { profiles: { data: null, error: { message: 'permission denied' } } },
      },
    });

    expect(await screen.findByText('error: permission denied')).toBeInTheDocument();
  });

  it('does not query while signed out', async () => {
    const { mock } = renderWithProviders(<ProfileView />, { supabase: { initialSession: null } });

    expect(await screen.findByText('idle')).toBeInTheDocument();
    expect(mock.fromCalls).toEqual([]);
  });
});
