import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/renderWithProviders';
import { InstagramSection } from './InstagramSection';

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

const ACCOUNTS = [
  { handle: 'example.events', url: 'https://www.instagram.com/example.events/' },
  { handle: 'example.campus', url: 'https://www.instagram.com/example.campus/' },
];

describe('InstagramSection', () => {
  beforeEach(() => {
    config.accounts = [];
  });

  it('shows the heading, the ownership sentence and one link per account in order', () => {
    config.accounts = ACCOUNTS;
    renderWithProviders(<InstagramSection />, { supabase });

    expect(screen.getByRole('heading', { level: 2, name: 'Instagram' })).toBeInTheDocument();
    expect(
      screen.getByText('These accounts belong to their owners, not to this app.'),
    ).toBeInTheDocument();

    const links = within(screen.getByRole('list')).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://www.instagram.com/example.events/',
      'https://www.instagram.com/example.campus/',
    ]);
    links.forEach((link) => {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  it('is hidden entirely when no account is configured', () => {
    const { container } = renderWithProviders(<InstagramSection />, { supabase });
    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('heading', { name: 'Instagram' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});
