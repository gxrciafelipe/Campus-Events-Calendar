import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { AboutPage } from './AboutPage';

const supabase = {
  initialSession: null,
  tables: { instagram_posts: { data: [], error: null } },
};

const config = vi.hoisted(() => ({ accounts: [] as { handle: string; url: string }[] }));

vi.mock('../../lib/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/config')>();
  return {
    ...actual,
    get INSTAGRAM_ACCOUNTS() {
      return config.accounts;
    },
  };
});

describe('AboutPage', () => {
  beforeEach(() => {
    config.accounts = [];
  });

  it('shows a link for every configured Instagram account', () => {
    config.accounts = [
      { handle: 'example.events', url: 'https://www.instagram.com/example.events/' },
      { handle: 'example.campus', url: 'https://www.instagram.com/example.campus/' },
    ];
    renderWithProviders(<AboutPage />, { supabase });

    expect(screen.getByRole('heading', { level: 2, name: 'Instagram' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@example\.events on Instagram/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@example\.campus on Instagram/ })).toBeInTheDocument();
  });

  it('has no Instagram section when no account is configured', () => {
    renderWithProviders(<AboutPage />, { supabase });
    expect(screen.queryByRole('heading', { name: 'Instagram' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Contact' })).toBeInTheDocument();
  });
});
