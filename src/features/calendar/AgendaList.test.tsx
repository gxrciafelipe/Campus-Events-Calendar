import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { EventListItem } from '../events';
import { AgendaList } from './AgendaList';

const NOW = new Date('2026-03-10T18:00:00Z');

function makeEvent(id: string, starts: string, ends: string): EventListItem {
  return {
    id,
    title: `Event ${id}`,
    starts_at: starts,
    ends_at: ends,
    status: 'published',
    going_count: 0,
    location: '',
    organization: { label: 'RA event', color_key: 'teal' },
  };
}

function renderList(events: EventListItem[], goingIds: string[] = []) {
  render(
    <MemoryRouter>
      <AgendaList events={events} goingIds={new Set(goingIds)} now={NOW} />
    </MemoryRouter>,
  );
}

describe('AgendaList', () => {
  it('renders one row per event in the order given', () => {
    renderList([
      makeEvent('a', '2026-03-10T14:00:00Z', '2026-03-10T15:00:00Z'),
      makeEvent('b', '2026-03-10T16:00:00Z', '2026-03-10T17:00:00Z'),
      makeEvent('c', '2026-03-10T20:00:00Z', '2026-03-10T21:00:00Z'),
    ]);
    const hrefs = within(screen.getByRole('list'))
      .getAllByRole('link')
      .map((link) => link.getAttribute('href'));
    expect(hrefs).toEqual(['/event/a', '/event/b', '/event/c']);
  });

  it('mutes events that have ended and leaves upcoming ones at full contrast', () => {
    renderList([
      makeEvent('past', '2026-03-10T14:00:00Z', '2026-03-10T15:00:00Z'),
      makeEvent('soon', '2026-03-10T20:00:00Z', '2026-03-10T21:00:00Z'),
    ]);
    expect(screen.getByRole('link', { name: /Event past/ })).toHaveClass('text-text-muted');
    expect(screen.getByRole('link', { name: /Event soon/ })).toHaveClass('text-text');
  });

  it('marks only the events the user is going to', () => {
    renderList(
      [
        makeEvent('a', '2026-03-10T14:00:00Z', '2026-03-10T15:00:00Z'),
        makeEvent('b', '2026-03-10T16:00:00Z', '2026-03-10T17:00:00Z'),
      ],
      ['b'],
    );
    expect(within(screen.getByRole('link', { name: /Event b/ })).getByText('Going')).toBeVisible();
    expect(
      within(screen.getByRole('link', { name: /Event a/ })).queryByText('Going'),
    ).not.toBeInTheDocument();
  });

  it('says so when the day has no events', () => {
    renderList([]);
    expect(screen.getByText('Nothing scheduled for this day')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
