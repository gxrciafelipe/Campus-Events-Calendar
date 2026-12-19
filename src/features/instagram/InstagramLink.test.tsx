import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { InstagramLink } from './InstagramLink';

describe('InstagramLink', () => {
  it('links the handle to the account in a new tab with safe rel attributes', () => {
    render(
      <InstagramLink
        account={{ handle: 'example.events', url: 'https://www.instagram.com/example.events/' }}
      />,
    );

    const link = screen.getByRole('link', { name: /@example\.events on Instagram/ });
    expect(link).toHaveAttribute('href', 'https://www.instagram.com/example.events/');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link).toHaveTextContent('@example.events on Instagram');
  });
});
