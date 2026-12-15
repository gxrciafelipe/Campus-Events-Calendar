import { createQueryClient } from './queryClient';

describe('createQueryClient', () => {
  it('uses a 60 second stale time, one retry and refetch on window focus', () => {
    const defaults = createQueryClient().getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(60_000);
    expect(defaults?.retry).toBe(1);
    expect(defaults?.refetchOnWindowFocus).toBe(true);
  });
});
