import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrgLabel } from './OrgLabel';

describe('OrgLabel', () => {
  it('shows the label text in the organization color', () => {
    render(<OrgLabel organization={{ label: 'RA event', color_key: 'purple' }} />);

    expect(screen.getByText('RA event')).toHaveClass('text-label-purple');
  });

  it('falls back to slate for an unknown color key', () => {
    render(<OrgLabel organization={{ label: 'RA event', color_key: 'nope' }} />);

    expect(screen.getByText('RA event')).toHaveClass('text-label-slate');
  });
});
