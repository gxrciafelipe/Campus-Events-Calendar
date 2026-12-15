import { act, render, screen } from '@testing-library/react';
import { renderWithProviders } from '../../test/renderWithProviders';
import { makeSession, makeUser } from '../../test/supabaseMock';
import { useSession } from './useSession';

function SessionStatus() {
  const session = useSession();
  return (
    <p>{session.status === 'signed-in' ? `signed in as ${session.user.email}` : session.status}</p>
  );
}

describe('useSession', () => {
  it('reports loading until the first auth event arrives', () => {
    renderWithProviders(<SessionStatus />, { supabase: {} });
    expect(screen.getByText('loading')).toBeInTheDocument();
  });

  it('reports signed out when there is no session', async () => {
    renderWithProviders(<SessionStatus />, { supabase: { initialSession: null } });
    expect(await screen.findByText('signed-out')).toBeInTheDocument();
  });

  it('reports signed in with the user when a session exists', async () => {
    const session = makeSession(makeUser({ email: 'ada@example.com' }));
    renderWithProviders(<SessionStatus />, { supabase: { initialSession: session } });
    expect(await screen.findByText('signed in as ada@example.com')).toBeInTheDocument();
  });

  it('follows later sign-in and sign-out events', async () => {
    const { mock } = renderWithProviders(<SessionStatus />, { supabase: { initialSession: null } });
    await screen.findByText('signed-out');

    act(() => mock.emit('SIGNED_IN', makeSession(makeUser({ email: 'ada@example.com' }))));
    expect(screen.getByText('signed in as ada@example.com')).toBeInTheDocument();

    act(() => mock.emit('SIGNED_OUT', null));
    expect(screen.getByText('signed-out')).toBeInTheDocument();
  });

  it('stops listening when it unmounts', () => {
    const { mock, unmount } = renderWithProviders(<SessionStatus />, {
      supabase: { initialSession: null },
    });
    unmount();
    expect(mock.unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('throws a clear error outside a provider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(() => render(<SessionStatus />)).toThrow(
      'useSession must be used inside a SessionProvider',
    );
    spy.mockRestore();
  });
});
