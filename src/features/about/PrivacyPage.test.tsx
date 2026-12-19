import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { CONTACT_EMAIL } from '../../lib/config';
import { PrivacyPage } from './PrivacyPage';

describe('PrivacyPage', () => {
  it('points to self-service deletion on the profile, and to email for those who cannot sign in', () => {
    render(
      <MemoryRouter>
        <PrivacyPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'profile' })).toHaveAttribute('href', '/profile');
    expect(screen.getByText(/Kept, without your name: events you created/)).toBeInTheDocument();
    expect(screen.getByText(/only host of an upcoming event/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: CONTACT_EMAIL })).toHaveAttribute(
      'href',
      `mailto:${CONTACT_EMAIL}`,
    );
  });
});
