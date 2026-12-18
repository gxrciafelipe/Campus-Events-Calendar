import { describe, expect, it } from 'vitest';
import { groupOrgEvents } from './groupOrgEvents';
import type { OrgEvent } from './types';

// Monday March 9, 2026, noon in Detroit (EDT, UTC-4).
const NOW = new Date('2026-03-09T16:00:00Z');

function event(id: string, status: string, startsAt: string, endsAt: string): OrgEvent {
  return { id, title: id, status, starts_at: startsAt, ends_at: endsAt, location: 'Hall' };
}

const ids = (events: readonly OrgEvent[]) => events.map((item) => item.id);

describe('groupOrgEvents', () => {
  it.each([
    ['a published event that has not started', 'published', '2026-03-10T14:00:00Z', 'upcoming'],
    ['a published event still in progress', 'published', '2026-03-09T15:00:00Z', 'upcoming'],
    ['a published event that already ended', 'published', '2026-03-08T14:00:00Z', 'past'],
    ['a draft in the future', 'draft', '2026-03-10T14:00:00Z', 'drafts'],
    ['a draft in the past', 'draft', '2026-03-01T14:00:00Z', 'drafts'],
    ['a cancelled event in the future', 'cancelled', '2026-03-10T14:00:00Z', 'cancelled'],
    ['a cancelled event in the past', 'cancelled', '2026-03-01T14:00:00Z', 'cancelled'],
  ] as const)('puts %s in %s', (_name, status, startsAt, group) => {
    // Every event runs two hours.
    const endsAt = new Date(new Date(startsAt).getTime() + 2 * 60 * 60 * 1000).toISOString();
    const groups = groupOrgEvents([event('e', status, startsAt, endsAt)], NOW);
    expect(ids(groups[group])).toEqual(['e']);
    const others = Object.values(groups).flat();
    expect(others).toHaveLength(1);
  });

  it('treats an event that ends exactly now as past', () => {
    const groups = groupOrgEvents(
      [event('e', 'published', '2026-03-09T15:00:00Z', '2026-03-09T16:00:00Z')],
      NOW,
    );
    expect(ids(groups.past)).toEqual(['e']);
  });

  it('orders upcoming and drafts soonest first, past and cancelled most recent first', () => {
    const later = '2026-03-20T14:00:00Z';
    const sooner = '2026-03-12T14:00:00Z';
    const earlier = '2026-02-01T14:00:00Z';
    const earliest = '2026-01-01T14:00:00Z';
    const end = (iso: string) => new Date(new Date(iso).getTime() + 3_600_000).toISOString();
    const make = (id: string, status: string, start: string) =>
      event(id, status, start, end(start));

    const groups = groupOrgEvents(
      [
        make('up-later', 'published', later),
        make('up-sooner', 'published', sooner),
        make('draft-later', 'draft', later),
        make('draft-sooner', 'draft', sooner),
        make('past-earliest', 'published', earliest),
        make('past-earlier', 'published', earlier),
        make('cancelled-earliest', 'cancelled', earliest),
        make('cancelled-later', 'cancelled', later),
      ],
      NOW,
    );

    expect(ids(groups.upcoming)).toEqual(['up-sooner', 'up-later']);
    expect(ids(groups.drafts)).toEqual(['draft-sooner', 'draft-later']);
    expect(ids(groups.past)).toEqual(['past-earlier', 'past-earliest']);
    expect(ids(groups.cancelled)).toEqual(['cancelled-later', 'cancelled-earliest']);
  });

  it('returns four empty groups for no events', () => {
    expect(groupOrgEvents([], NOW)).toEqual({
      upcoming: [],
      drafts: [],
      past: [],
      cancelled: [],
    });
  });
});
