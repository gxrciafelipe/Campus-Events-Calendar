import { describe, expect, it } from 'vitest';
import { buildIcs, escapeIcsText, foldLine, formatUtcStamp, icsFileName } from './ics';
import type { CalendarEvent } from './ics';

const NOW = new Date('2026-03-01T12:00:00Z');
const URL = 'https://campus.example.test/event/e1';

const EVENT: CalendarEvent = {
  id: 'e1',
  title: 'Movie night',
  description: 'Popcorn provided.\nBring a blanket.',
  location: 'Student Center',
  starts_at: '2026-03-10T14:00:00Z',
  ends_at: '2026-03-10T15:30:00Z',
};

const octets = (text: string) => new TextEncoder().encode(text).length;
const unfold = (text: string) => text.replace(/\r\n /g, '');

describe('formatUtcStamp', () => {
  it.each([
    ['2026-03-10T14:00:00Z', '20260310T140000Z'],
    ['2026-03-10T14:00:00.000Z', '20260310T140000Z'],
    // Detroit springs forward on March 8, 2026 at 2:00 AM: -05:00 before, -04:00 after.
    ['2026-03-08T01:30:00-05:00', '20260308T063000Z'],
    ['2026-03-08T03:30:00-04:00', '20260308T073000Z'],
    // And falls back on November 1, 2026 at 2:00 AM.
    ['2026-11-01T00:30:00-04:00', '20261101T043000Z'],
    ['2026-11-01T01:30:00-05:00', '20261101T063000Z'],
    ['2026-12-31T23:59:59Z', '20261231T235959Z'],
  ])('writes %s as %s', (input, expected) => {
    expect(formatUtcStamp(input)).toBe(expected);
  });

  it('takes a Date as well', () => {
    expect(formatUtcStamp(new Date('2026-03-10T14:00:00Z'))).toBe('20260310T140000Z');
  });
});

describe('escapeIcsText', () => {
  it.each([
    ['plain text', 'plain text'],
    ['a, b', 'a\\, b'],
    ['a; b', 'a\\; b'],
    ['back\\slash', 'back\\\\slash'],
    ['line one\nline two', 'line one\\nline two'],
    ['windows\r\nbreak', 'windows\\nbreak'],
    ['old mac\rbreak', 'old mac\\nbreak'],
    ['all, of; it\\\n!', 'all\\, of\\; it\\\\\\n!'],
    ['Pizza 🍕 night', 'Pizza 🍕 night'],
    ['Café: résumé workshop', 'Café: résumé workshop'],
  ])('escapes %j', (input, expected) => {
    expect(escapeIcsText(input)).toBe(expected);
  });
});

describe('foldLine', () => {
  it('leaves a short line alone', () => {
    expect(foldLine('SUMMARY:Movie night')).toBe('SUMMARY:Movie night');
  });

  it('leaves a line of exactly 75 octets alone', () => {
    const line = `SUMMARY:${'a'.repeat(67)}`;
    expect(octets(line)).toBe(75);
    expect(foldLine(line)).toBe(line);
  });

  it('folds a line of 76 octets, continuing after CRLF and a space', () => {
    const line = `SUMMARY:${'a'.repeat(68)}`;
    expect(foldLine(line)).toBe(`${line.slice(0, 75)}\r\n ${line.slice(75)}`);
  });

  it.each([
    ['ASCII', 'DESCRIPTION:' + 'word '.repeat(80)],
    ['emoji', 'DESCRIPTION:' + '🍕'.repeat(60)],
    ['accents', 'DESCRIPTION:' + 'é'.repeat(100)],
    ['mixed', 'DESCRIPTION:' + 'a🍕é'.repeat(40)],
  ])('keeps every %s line within 75 octets and loses nothing', (_name, line) => {
    const folded = foldLine(line);

    for (const part of folded.split('\r\n')) expect(octets(part)).toBeLessThanOrEqual(75);
    expect(unfold(folded)).toBe(line);
    // No half characters: every piece is valid text on its own.
    expect(folded).not.toContain('\uFFFD');
  });
});

describe('buildIcs', () => {
  it('writes exactly this file for the fixture event', () => {
    const expected = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Campus Events Calendar//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      'UID:e1@campus-events-calendar',
      'DTSTAMP:20260301T120000Z',
      'DTSTART:20260310T140000Z',
      'DTEND:20260310T153000Z',
      'SUMMARY:Movie night',
      'LOCATION:Student Center',
      'DESCRIPTION:Popcorn provided.\\nBring a blanket.',
      'URL:https://campus.example.test/event/e1',
      'END:VEVENT',
      'END:VCALENDAR',
      '',
    ].join('\r\n');

    expect(buildIcs(EVENT, { url: URL, now: NOW })).toBe(expected);
  });

  it('uses CRLF for every line break and ends with one', () => {
    const text = buildIcs(EVENT, { url: URL, now: NOW });

    expect(text.endsWith('\r\n')).toBe(true);
    expect(text.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/);
  });

  it('keeps one UID per event, however often it is built', () => {
    const first = buildIcs(EVENT, { url: URL, now: NOW });
    const later = buildIcs(EVENT, { url: URL, now: new Date('2026-06-01T00:00:00Z') });
    const uid = (text: string) => /^UID:(.*)$/m.exec(text)?.[1]?.trim();

    expect(uid(first)).toBe('e1@campus-events-calendar');
    expect(uid(later)).toBe(uid(first));
    expect(uid(buildIcs({ ...EVENT, id: 'e2' }, { url: URL, now: NOW }))).not.toBe(uid(first));
  });

  it('stamps the current time when none is given', () => {
    const text = buildIcs(EVENT, { url: URL });

    expect(text).toMatch(/^DTSTAMP:\d{8}T\d{6}Z\r$/m);
  });

  it('leaves out an empty location and description', () => {
    const text = buildIcs({ ...EVENT, location: '', description: '' }, { url: URL, now: NOW });

    expect(text).not.toContain('LOCATION');
    expect(text).not.toContain('DESCRIPTION');
    expect(text).toContain('SUMMARY:Movie night');
  });

  it.each([
    ['commas', 'Bring snacks, drinks, games', 'SUMMARY:Bring snacks\\, drinks\\, games'],
    ['semicolons', 'Games; food', 'SUMMARY:Games\\; food'],
    ['backslashes', 'A\\B', 'SUMMARY:A\\\\B'],
    ['emoji', 'Pizza 🍕 party', 'SUMMARY:Pizza 🍕 party'],
    ['newlines', 'Two\nlines', 'SUMMARY:Two\\nlines'],
  ])('escapes %s in the title', (_name, title, line) => {
    expect(buildIcs({ ...EVENT, title }, { url: URL, now: NOW }).split('\r\n')).toContain(line);
  });

  it('escapes the location and a multi-paragraph description', () => {
    const text = buildIcs(
      { ...EVENT, location: 'Hall A, Room 2; east wing', description: 'One.\n\nTwo, three; four.' },
      { url: URL, now: NOW },
    );
    const lines = text.split('\r\n');

    expect(lines).toContain('LOCATION:Hall A\\, Room 2\\; east wing');
    expect(lines).toContain('DESCRIPTION:One.\\n\\nTwo\\, three\\; four.');
  });

  it('folds a long description without breaking it', () => {
    const description = `${'Free pizza and a long talk. '.repeat(30)}🍕`;
    const text = buildIcs({ ...EVENT, description }, { url: URL, now: NOW });

    for (const line of text.split('\r\n')) expect(octets(line)).toBeLessThanOrEqual(75);
    expect(unfold(text)).toContain(`DESCRIPTION:${escapeIcsText(description)}`);
  });

  it('writes the dates in UTC across daylight saving changes', () => {
    const spring = buildIcs(
      { ...EVENT, starts_at: '2026-03-08T01:30:00-05:00', ends_at: '2026-03-08T03:30:00-04:00' },
      { url: URL, now: NOW },
    ).split('\r\n');
    const autumn = buildIcs(
      { ...EVENT, starts_at: '2026-11-01T00:30:00-04:00', ends_at: '2026-11-01T01:30:00-05:00' },
      { url: URL, now: NOW },
    ).split('\r\n');

    expect(spring).toContain('DTSTART:20260308T063000Z');
    expect(spring).toContain('DTEND:20260308T073000Z');
    expect(autumn).toContain('DTSTART:20261101T043000Z');
    expect(autumn).toContain('DTEND:20261101T063000Z');
  });

  it('folds a long URL too', () => {
    const url = `https://campus.example.test/event/${'x'.repeat(100)}`;
    const text = buildIcs(EVENT, { url, now: NOW });

    for (const line of text.split('\r\n')) expect(octets(line)).toBeLessThanOrEqual(75);
    expect(unfold(text)).toContain(`URL:${url}`);
  });
});

describe('icsFileName', () => {
  it.each([
    ['Movie night', 'movie-night.ics'],
    ['  Movie   night!!  ', 'movie-night.ics'],
    ['Café & résumé workshop', 'cafe-resume-workshop.ics'],
    ['BSU: Open mic / jam', 'bsu-open-mic-jam.ics'],
    ['🍕🍕🍕', 'event.ics'],
    ['', 'event.ics'],
    ['../../etc/passwd', 'etc-passwd.ics'],
    ['a'.repeat(100), `${'a'.repeat(60)}.ics`],
    [`${'a'.repeat(59)} b`, `${'a'.repeat(59)}.ics`],
  ])('turns %j into %s', (title, expected) => {
    expect(icsFileName(title)).toBe(expected);
  });
});
