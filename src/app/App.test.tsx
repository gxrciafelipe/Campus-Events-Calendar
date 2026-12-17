import { render, screen } from '@testing-library/react';
import { APP_NAME } from '../lib/config';
import { formatMonthTitle } from '../lib/dates';
import { createSupabaseMock } from '../test/supabaseMock';
import { App } from './App';

describe('App', () => {
  it('renders the shell with the app name and the current month', () => {
    render(<App client={createSupabaseMock({ initialSession: null }).client} />);
    expect(screen.getByRole('link', { name: APP_NAME })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: formatMonthTitle(new Date()) }),
    ).toBeInTheDocument();
  });
});
