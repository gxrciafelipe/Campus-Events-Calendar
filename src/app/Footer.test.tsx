import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Footer } from './Footer';

const config = vi.hoisted(() => ({ accounts: [] as { handle: string; url: string }[] }));

vi.mock('../lib/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/config')>();
  return {
    ...actual,
    get INSTAGRAM_ACCOUNTS() {
      return config.accounts;
    },
  };
});

function renderFooter() {
  return render(
    <MemoryRouter>
      <Footer />
    </MemoryRouter>,
  );
}

describe('Footer', () => {
  beforeEach(() => {
    config.accounts = [];
  });

  it('links to every configured Instagram account in the footer navigation', () => {
    config.accounts = [
      { handle: 'example.events', url: 'https://www.instagram.com/example.events/' },
      { handle: 'example.campus', url: 'https://www.instagram.com/example.campus/' },
    ];
    renderFooter();

    const nav = within(screen.getByRole('contentinfo')).getByRole('navigation', {
      name: 'Footer',
    });
    const instagramLinks = within(nav).getAllByRole('link', { name: /on Instagram/ });
    expect(instagramLinks.map((link) => link.getAttribute('href'))).toEqual([
      'https://www.instagram.com/example.events/',
      'https://www.instagram.com/example.campus/',
    ]);
    instagramLinks.forEach((link) => {
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });
  });

  it('shows only About and Privacy when no Instagram account is configured', () => {
    renderFooter();
    const nav = screen.getByRole('navigation', { name: 'Footer' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['About', 'Privacy']);
  });
});
