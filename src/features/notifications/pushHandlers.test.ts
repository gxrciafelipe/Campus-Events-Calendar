import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const SOURCE = readFileSync(resolve(process.cwd(), 'public/push-handlers.js'), 'utf8');
const ID = '123e4567-e89b-12d3-a456-426614174000';

type Listener = (event: unknown) => void;

/** Runs the worker script against a fake worker scope. */
function loadWorker(windows: Array<Record<string, unknown>> = []) {
  const listeners = new Map<string, Listener>();
  const showNotification = vi.fn(() => Promise.resolve());
  const openWindow = vi.fn(() => Promise.resolve(null));
  const scope = {
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: { showNotification },
    clients: { matchAll: () => Promise.resolve(windows), openWindow },
    location: { origin: 'https://calendar.example.test' },
  };
  runInNewContext(SOURCE, { self: scope, URL });
  return { listeners, showNotification, openWindow };
}

async function click(listeners: Map<string, Listener>, data: unknown) {
  const waits: Array<Promise<unknown>> = [];
  const close = vi.fn();
  listeners.get('notificationclick')?.({
    notification: { data, close },
    waitUntil: (promise: Promise<unknown>) => waits.push(promise),
  });
  await Promise.all(waits);
  return close;
}

describe('push handlers', () => {
  it('shows the notification the push carries', async () => {
    const { listeners, showNotification } = loadWorker();
    const waits: Array<Promise<unknown>> = [];

    listeners.get('push')?.({
      data: { json: () => ({ title: 'Movie night', body: 'Starts at 7 PM', eventId: ID }) },
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    await Promise.all(waits);

    expect(showNotification).toHaveBeenCalledWith(
      'Movie night',
      expect.objectContaining({ body: 'Starts at 7 PM', data: { eventId: ID } }),
    );
  });

  it('still shows something when the payload is not JSON', async () => {
    const { listeners, showNotification } = loadWorker();
    const waits: Array<Promise<unknown>> = [];

    listeners.get('push')?.({
      data: {
        json: () => {
          throw new Error('not json');
        },
      },
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    await Promise.all(waits);

    expect(showNotification).toHaveBeenCalledWith('Event today', expect.any(Object));
  });

  it('opens the event when no window is open', async () => {
    const { listeners, openWindow } = loadWorker();

    const close = await click(listeners, { eventId: ID });

    expect(close).toHaveBeenCalled();
    expect(openWindow).toHaveBeenCalledWith(`https://calendar.example.test/event/${ID}`);
  });

  it('reuses an open window', async () => {
    const focus = vi.fn(() => Promise.resolve());
    const navigate = vi.fn(() => Promise.resolve({ focus }));
    const { listeners, openWindow } = loadWorker([{ focus, navigate }]);

    await click(listeners, { eventId: ID });

    expect(navigate).toHaveBeenCalledWith(`https://calendar.example.test/event/${ID}`);
    expect(focus).toHaveBeenCalled();
    expect(openWindow).not.toHaveBeenCalled();
  });

  it('keeps the day of a digest on the notification', async () => {
    const { listeners, showNotification } = loadWorker();
    const waits: Array<Promise<unknown>> = [];

    listeners.get('push')?.({
      data: {
        json: () => ({
          title: 'Today: Career fair',
          body: 'Starts at 10:00 AM · +2 more',
          day: '2026-12-18',
          eventId: ID,
        }),
      },
      waitUntil: (promise: Promise<unknown>) => waits.push(promise),
    });
    await Promise.all(waits);

    expect(showNotification).toHaveBeenCalledWith(
      'Today: Career fair',
      expect.objectContaining({ data: { day: '2026-12-18', eventId: ID } }),
    );
  });

  it('opens the day view for a digest, even when it also names an event', async () => {
    const { listeners, openWindow } = loadWorker();

    await click(listeners, { day: '2026-12-18', eventId: ID });

    expect(openWindow).toHaveBeenCalledWith('https://calendar.example.test/day/2026-12-18');
  });

  it('ignores a day that is not a day key', async () => {
    const { listeners, openWindow } = loadWorker();

    await click(listeners, { day: '../admin', eventId: ID });
    await click(listeners, { day: '18/12/2026' });

    expect(openWindow).toHaveBeenNthCalledWith(1, `https://calendar.example.test/event/${ID}`);
    expect(openWindow).toHaveBeenNthCalledWith(2, 'https://calendar.example.test/');
  });

  it('falls back to the calendar for an id that is not an event id', async () => {
    const { listeners, openWindow } = loadWorker();

    await click(listeners, { eventId: '../admin' });

    expect(openWindow).toHaveBeenCalledWith('https://calendar.example.test/');
  });
});
