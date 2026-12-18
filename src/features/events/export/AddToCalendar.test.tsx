import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddToCalendar } from './AddToCalendar';
import type { CalendarEvent } from './ics';

const EVENT: CalendarEvent = {
  id: 'e1',
  title: 'Movie night',
  description: 'Popcorn provided.',
  location: 'Student Center',
  starts_at: '2026-03-10T14:00:00Z',
  ends_at: '2026-03-10T15:30:00Z',
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('AddToCalendar', () => {
  it('offers Google Calendar as a link that opens in a new tab', () => {
    render(<AddToCalendar event={EVENT} />);

    const link = screen.getByRole('link', { name: /^Google Calendar/ });

    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
    const url = new URL(link.getAttribute('href') ?? '');
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('text')).toBe('Movie night');
    expect(url.searchParams.get('details')).toContain(`${window.location.origin}/event/e1`);
  });

  it('downloads an .ics file named after the title', async () => {
    const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:fake');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
    const downloads: Array<{ name: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloads.push({ name: this.download, href: this.href });
    });
    render(<AddToCalendar event={EVENT} />);

    fireEvent.click(screen.getByRole('button', { name: 'Apple Calendar (.ics)' }));

    expect(downloads).toEqual([{ name: 'movie-night.ics', href: 'blob:fake' }]);
    const blob = createObjectURL.mock.calls[0]?.[0];
    expect(blob?.type).toBe('text/calendar;charset=utf-8');
    const text = await blob?.text();
    expect(text).toContain('BEGIN:VCALENDAR');
    expect(text).toContain('SUMMARY:Movie night');
    expect(text).toContain(`URL:${window.location.origin}/event/e1`);
    await vi.waitFor(() => {
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:fake');
    });
    expect(document.querySelector('a[download]')).toBeNull();
  });
});
