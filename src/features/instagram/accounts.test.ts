import { beforeEach, describe, expect, it, vi } from 'vitest';
import { configuredInstagramAccounts } from './accounts';

const config = vi.hoisted(() => ({ accounts: [] as { handle: string; url: string }[] }));

vi.mock('../../lib/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/config')>();
  return {
    ...actual,
    get INSTAGRAM_ACCOUNTS() {
      return config.accounts;
    },
  };
});

const COMPLETE = { handle: 'example.events', url: 'https://www.instagram.com/example.events/' };

describe('configuredInstagramAccounts', () => {
  beforeEach(() => {
    config.accounts = [];
  });

  it('keeps complete entries in config order', () => {
    const second = { handle: 'example.campus', url: 'https://www.instagram.com/example.campus/' };
    config.accounts = [second, COMPLETE];
    expect(configuredInstagramAccounts()).toEqual([second, COMPLETE]);
  });

  it.each([
    ['an empty handle', { handle: '', url: COMPLETE.url }],
    ['an empty URL', { handle: COMPLETE.handle, url: '' }],
  ])('skips an entry with %s', (_label, incomplete) => {
    config.accounts = [incomplete, COMPLETE];
    expect(configuredInstagramAccounts()).toEqual([COMPLETE]);
  });

  it('returns nothing when no accounts are configured', () => {
    expect(configuredInstagramAccounts()).toEqual([]);
  });
});
