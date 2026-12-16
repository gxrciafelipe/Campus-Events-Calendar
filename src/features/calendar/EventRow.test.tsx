import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { EventListItem } from '../events';
import { EventRow } from './EventRow';

function makeEvent(overrides: Partial<EventListItem> = {}): EventListItem {
  return {
    id: 'e1',
    title: 'Movie night',
    starts_at: '2026-03-10T23:00:00Z',
    ends_at: '2026-03-11T01:00:00Z',
    status: 'published',
    going_count: 3,
    location: 'Student Center',
    organization: { label: 'RA event', color_key: 'teal' },
    ...overrides,
  };
}

function renderRow(event: EventListItem, { going = false, past = false } = {}) {
  render(
    <MemoryRouter>
      <EventRow event={event} going={going} past={past} />
    </MemoryRouter>,
  );
  return screen.getByRole('link');
}

describe('EventRow', () => {
  it('links to the event and shows time range, title, organization and place', () => {
    const row = renderRow(makeEvent());
    expect(row).toHaveAttribute('href', '/event/e1');
    // 7:00 PM to 9:00 PM in Detroit (EDT, UTC-4).
    expect(within(row).getByText('7:00 PM – 9:00 PM')).toHaveClass('tabular-nums');
    expect(within(row).getByText('Movie night')).toBeInTheDocument();
    expect(row).toHaveTextContent('RA event · Student Center');
  });

  it('wraps the title balanced and clamped to two lines', () => {
    const row = renderRow(makeEvent());
    const title = within(row).getByText('Movie night');
    expect(title).toHaveClass('text-balance');
    expect(title).toHaveClass('line-clamp-2');
  });

  it.each([
    ['teal', 'text-label-teal'],
    ['purple', 'text-label-purple'],
    ['not-a-key', 'text-label-slate'],
  ])('colors the organization label for %s with %s', (colorKey, className) => {
    const row = renderRow(makeEvent({ organization: { label: 'RA event', color_key: colorKey } }));
    expect(within(row).getByText('RA event')).toHaveClass(className);
  });

  it('leaves out the place separator when there is no place', () => {
    const row = renderRow(makeEvent({ location: '' }));
    expect(row).toHaveTextContent(/RA event$/);
  });

  it('shows the going marker only when going', () => {
    const { unmount } = render(
      <MemoryRouter>
        <EventRow event={makeEvent()} going past={false} />
      </MemoryRouter>,
    );
    expect(screen.getByText('Going')).toBeInTheDocument();
    unmount();
    expect(renderRow(makeEvent())).not.toHaveTextContent('Going');
  });

  it('strikes the title, mutes the row and says "Cancelled" for a cancelled event', () => {
    const row = renderRow(makeEvent({ status: 'cancelled' }));
    expect(within(row).getByText('Movie night')).toHaveClass('line-through');
    expect(row).toHaveClass('text-text-muted');
    expect(row).toHaveTextContent('Cancelled');
  });

  it('does not strike or label a published event', () => {
    const row = renderRow(makeEvent());
    expect(within(row).getByText('Movie night')).not.toHaveClass('line-through');
    expect(row).not.toHaveTextContent('Cancelled');
    expect(row).toHaveClass('text-text');
  });

  it('mutes a past event without striking it', () => {
    const row = renderRow(makeEvent(), { past: true });
    expect(row).toHaveClass('text-text-muted');
    expect(within(row).getByText('Movie night')).not.toHaveClass('line-through');
  });
});
