import { describe, expect, it } from 'vitest';
import { filterAttendees } from './filterAttendees';
import type { Attendee } from './types';

function person(id: string, name: string): Attendee {
  return { user_id: id, display_name: name, created_at: '2026-03-01T00:00:00Z', verified: false };
}

const PEOPLE = [
  person('1', 'José Álvarez'),
  person('2', 'Ada Lovelace'),
  person('3', 'Grace Hopper'),
  person('4', 'adaeze Obi'),
];

describe('filterAttendees', () => {
  it.each([
    ['an empty query keeps everyone, in order', '', ['1', '2', '3', '4']],
    ['spaces alone keep everyone', '   ', ['1', '2', '3', '4']],
    ['matches part of a name, ignoring case', 'LOVE', ['2']],
    ['keeps the given order for several matches', 'ada', ['2', '4']],
    ['ignores accents in the query', 'jose', ['1']],
    ['ignores accents in the name', 'alvarez', ['1']],
    ['matches across the space between names', 'ce hop', ['3']],
    ['trims the query', '  grace ', ['3']],
    ['returns nothing when no name matches', 'zzz', []],
  ])('%s', (_label, query, expected) => {
    expect(filterAttendees(PEOPLE, query).map((attendee) => attendee.user_id)).toEqual(expected);
  });
});
