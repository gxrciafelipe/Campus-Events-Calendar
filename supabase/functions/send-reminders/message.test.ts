import assert from 'node:assert/strict';
import { campusDayKey, campusHour, formatCampusTime } from './campus.ts';
import { buildDigest, type DigestEvent } from './message.ts';

const DAY = '2026-12-18';

function event(id: string, title: string, startsAt: string): DigestEvent {
  return { id, title, startsAt };
}

Deno.test('one event: its title, its time and the day view', () => {
  // 19:30 campus time in December (UTC-5).
  const message = buildDigest([event('e1', 'Movie night', '2026-12-19T00:30:00Z')], DAY);

  assert.deepStrictEqual(message, {
    title: 'Today: Movie night',
    body: 'Starts at 7:30 PM',
    day: DAY,
    eventId: 'e1',
  });
});

Deno.test('several events: the earliest one first, then how many more', () => {
  const message = buildDigest(
    [
      event('late', 'Open mic', '2026-12-19T01:00:00Z'),
      event('early', 'Career fair', '2026-12-18T15:00:00Z'),
      event('noon', 'Lunch talk', '2026-12-18T17:00:00Z'),
    ],
    DAY,
  );

  assert.equal(message.title, 'Today: Career fair');
  assert.equal(message.body, 'Starts at 10:00 AM · +2 more');
  assert.equal(message.eventId, 'early');
  assert.equal(message.day, DAY);
});

Deno.test('events starting together are ordered the same way every time', () => {
  const at = '2026-12-18T17:00:00Z';
  const a = buildDigest([event('b', 'Second', at), event('a', 'First', at)], DAY);
  const b = buildDigest([event('a', 'First', at), event('b', 'Second', at)], DAY);

  assert.deepStrictEqual(a, b);
  assert.equal(a.title, 'Today: First');
  assert.equal(a.body, 'Starts at 12:00 PM · +1 more');
});

Deno.test('a digest without events is a mistake', () => {
  assert.throws(() => buildDigest([], DAY), RangeError);
});

Deno.test('campus clock follows daylight saving time', () => {
  const cases: Array<[string, string, number, string]> = [
    // instant, campus day, campus hour, campus time
    ['2026-12-18T13:00:00Z', '2026-12-18', 8, '8:00 AM'], // EST, UTC-5
    ['2026-07-01T12:00:00Z', '2026-07-01', 8, '8:00 AM'], // EDT, UTC-4
    ['2026-12-19T04:59:00Z', '2026-12-18', 23, '11:59 PM'], // still the 18th on campus
    ['2026-12-19T05:00:00Z', '2026-12-19', 0, '12:00 AM'],
  ];
  for (const [instant, day, hour, time] of cases) {
    const at = new Date(instant);
    assert.equal(campusDayKey(at), day, instant);
    assert.equal(campusHour(at), hour, instant);
    assert.equal(formatCampusTime(at), time, instant);
  }
});
