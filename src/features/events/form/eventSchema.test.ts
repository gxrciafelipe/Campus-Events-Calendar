import { describe, expect, it } from 'vitest';
import { validateEvent } from './eventSchema';
import type { EventFormValues } from './eventSchema';

const VALID: EventFormValues = {
  organization_id: 'org-1',
  title: 'Movie night',
  description: 'Popcorn provided.',
  category_id: 'cat-1',
  date: '2026-03-10',
  start_time: '10:00',
  end_time: '11:30',
  location: 'Student Center',
  host_ids: ['host-1'],
};

function check(overrides: Partial<EventFormValues>, requireHost = false) {
  return validateEvent({ ...VALID, ...overrides }, { requireHost });
}

function errorsOf(overrides: Partial<EventFormValues>, requireHost = false) {
  const result = check(overrides, requireHost);
  if (result.ok) throw new Error('Expected the event to be rejected');
  return result.errors;
}

describe('validateEvent', () => {
  it('accepts a complete event and turns campus time into instants', () => {
    const result = check({});
    expect(result).toEqual({
      ok: true,
      value: {
        content: {
          organization_id: 'org-1',
          title: 'Movie night',
          description: 'Popcorn provided.',
          category_id: 'cat-1',
          location: 'Student Center',
          // 10:00 and 11:30 in Detroit on March 10, 2026 (EDT, UTC-4).
          starts_at: '2026-03-10T14:00:00.000Z',
          ends_at: '2026-03-10T15:30:00.000Z',
        },
        host_ids: ['host-1'],
      },
    });
  });

  it('uses standard time in winter', () => {
    const result = check({ date: '2026-01-15' });
    expect(result.ok && result.value.content.starts_at).toBe('2026-01-15T15:00:00.000Z');
  });

  it('trims the text fields', () => {
    const result = check({
      title: '  Movie night  ',
      description: '\n Fun \n',
      location: ' Hall ',
    });
    expect(result.ok && result.value.content).toMatchObject({
      title: 'Movie night',
      description: 'Fun',
      location: 'Hall',
    });
  });

  it('keeps line breaks inside the description', () => {
    const result = check({ description: 'Line one.\nLine two.' });
    expect(result.ok && result.value.content.description).toBe('Line one.\nLine two.');
  });

  it('accepts an empty description', () => {
    expect(check({ description: '' }).ok).toBe(true);
  });

  it.each([
    ['organization_id', '', 'Choose an organization.'],
    ['category_id', '', 'Choose a category.'],
    ['title', '', 'Use at least 3 characters.'],
    ['title', 'ab', 'Use at least 3 characters.'],
    ['title', '   ab   ', 'Use at least 3 characters.'],
    ['title', 'a'.repeat(101), 'Use 100 characters or fewer.'],
    ['title', 'Two\nlines', 'Remove line breaks and tabs.'],
    ['description', 'a'.repeat(4001), 'Use 4,000 characters or fewer.'],
    ['location', '', 'Enter a place.'],
    ['location', '   ', 'Enter a place.'],
    ['location', 'a'.repeat(121), 'Use 120 characters or fewer.'],
    ['location', 'Tab\there', 'Remove line breaks and tabs.'],
    ['date', '', 'Enter a date.'],
    ['date', '2026-02-30', 'Enter a date.'],
    ['start_time', '', 'Enter a start time.'],
    ['start_time', '25:00', 'Enter a start time.'],
    ['end_time', '', 'Enter an end time.'],
    ['end_time', '9:00', 'Enter an end time.'],
  ] as const)('rejects %s = %j with "%s"', (field, value, message) => {
    expect(errorsOf({ [field]: value })[field]).toBe(message);
  });

  it.each([
    ['100 characters', 'a'.repeat(100)],
    ['3 characters', 'abc'],
  ])('accepts a title of %s', (_label, title) => {
    expect(check({ title }).ok).toBe(true);
  });

  it('accepts a place and description at their limits', () => {
    expect(check({ location: 'a'.repeat(120), description: 'a'.repeat(4000) }).ok).toBe(true);
  });

  it.each([
    ['ends before it starts', '10:00', '09:00'],
    ['ends when it starts', '10:00', '10:00'],
    ['ends a minute earlier', '10:30', '10:29'],
  ])('rejects an event that %s', (_label, start_time, end_time) => {
    expect(errorsOf({ start_time, end_time }).end_time).toBe(
      'End time must be after the start time.',
    );
  });

  it.each([
    ['one minute', '10:00', '10:01'],
    ['one hour', '10:00', '11:00'],
    ['until the last minute of the day', '00:00', '23:59'],
  ])('accepts an event lasting %s', (_label, start_time, end_time) => {
    expect(check({ start_time, end_time }).ok).toBe(true);
  });

  it('does not complain about the order of times that are not times yet', () => {
    const errors = errorsOf({ start_time: '', end_time: '09:00' });
    expect(errors.start_time).toBe('Enter a start time.');
    expect(errors.end_time).toBeUndefined();
  });

  it('reports every problem at once, one message per field', () => {
    const errors = errorsOf({ title: '', location: '', category_id: '', organization_id: '' });
    expect(Object.keys(errors).sort()).toEqual([
      'category_id',
      'location',
      'organization_id',
      'title',
    ]);
  });

  describe('hosts', () => {
    it('lets a draft have no host', () => {
      expect(check({ host_ids: [] }, false).ok).toBe(true);
    });

    it('blocks publishing without a host', () => {
      expect(errorsOf({ host_ids: [] }, true).host_ids).toBe(
        'Choose at least one host to publish.',
      );
    });

    it('accepts publishing with a host', () => {
      expect(check({ host_ids: ['host-1', 'host-2'] }, true)).toMatchObject({
        ok: true,
        value: { host_ids: ['host-1', 'host-2'] },
      });
    });

    it('still reports the other problems when the host is missing too', () => {
      const errors = errorsOf({ host_ids: [], title: '' }, true);
      expect(errors.host_ids).toBeDefined();
      expect(errors.title).toBeDefined();
    });
  });
});
