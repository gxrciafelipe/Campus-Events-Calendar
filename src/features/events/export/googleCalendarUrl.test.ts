import { describe, expect, it } from 'vitest';
import { googleCalendarUrl } from './googleCalendarUrl';
import type { CalendarEvent } from './ics';

const EVENT: CalendarEvent = {
  id: 'e1',
  title: 'Movie night',
  description: 'Popcorn provided.\nBring a blanket.',
  location: 'Student Center',
  starts_at: '2026-03-10T14:00:00Z',
  ends_at: '2026-03-10T15:30:00Z',
};
const PAGE = 'https://campus.example.test/event/e1';

function parse(url: string) {
  const parsed = new URL(url);
  return { origin: parsed.origin + parsed.pathname, params: parsed.searchParams };
}

describe('googleCalendarUrl', () => {
  it('builds exactly this link for the fixture event', () => {
    expect(googleCalendarUrl(EVENT, PAGE)).toBe(
      'https://calendar.google.com/calendar/render' +
        '?action=TEMPLATE' +
        '&text=Movie%20night' +
        '&dates=20260310T140000Z%2F20260310T153000Z' +
        '&details=Popcorn%20provided.%0ABring%20a%20blanket.%0A%0Ahttps%3A%2F%2Fcampus.example.test%2Fevent%2Fe1' +
        '&location=Student%20Center',
    );
  });

  it('uses the template endpoint with the TEMPLATE action', () => {
    const { origin, params } = parse(googleCalendarUrl(EVENT, PAGE));

    expect(origin).toBe('https://calendar.google.com/calendar/render');
    expect(params.get('action')).toBe('TEMPLATE');
  });

  it.each([
    ['commas', 'Snacks, drinks, games'],
    ['semicolons', 'Games; food'],
    ['ampersands and equals', 'Q&A: a=b'],
    ['hashes and slashes', '#1 / #2'],
    ['percent signs', '100% free'],
    ['plus signs', 'A + B'],
    ['quotes', '"Open" mic\'s'],
    ['newlines', 'Two\nlines'],
    ['emoji', 'Pizza 🍕 party'],
    ['accents', 'Café résumé'],
    ['a link', 'https://example.test/a?b=c&d=e'],
  ])('round-trips %s in the title, place and description', (_name, text) => {
    const url = googleCalendarUrl(
      { ...EVENT, title: text, location: text, description: text },
      PAGE,
    );
    const { params } = parse(url);

    expect(params.get('text')).toBe(text);
    expect(params.get('location')).toBe(text);
    expect(params.get('details')).toBe(`${text}\n\n${PAGE}`);
    // Nothing that would end a parameter early survives unencoded.
    expect(url.split('?')[1]).not.toMatch(/[ ,;"#+]|%(?![0-9A-F]{2})/);
    expect(url.split('?')[1]?.split('&')).toHaveLength(5);
  });

  it.each([
    ['2026-03-10T14:00:00Z', '2026-03-10T15:30:00Z', '20260310T140000Z/20260310T153000Z'],
    // Detroit springs forward on March 8, 2026 at 2:00 AM.
    ['2026-03-08T01:30:00-05:00', '2026-03-08T03:30:00-04:00', '20260308T063000Z/20260308T073000Z'],
    // And falls back on November 1, 2026 at 2:00 AM.
    ['2026-11-01T00:30:00-04:00', '2026-11-01T01:30:00-05:00', '20261101T043000Z/20261101T063000Z'],
  ])('writes %s to %s as UTC dates %s', (starts_at, ends_at, dates) => {
    const { params } = parse(googleCalendarUrl({ ...EVENT, starts_at, ends_at }, PAGE));

    expect(params.get('dates')).toBe(dates);
  });

  it('links back to the event in the details, even without a description', () => {
    const { params } = parse(googleCalendarUrl({ ...EVENT, description: '' }, PAGE));

    expect(params.get('details')).toBe(PAGE);
  });

  it('leaves out an empty location', () => {
    const { params } = parse(googleCalendarUrl({ ...EVENT, location: '' }, PAGE));

    expect(params.has('location')).toBe(false);
  });
});
