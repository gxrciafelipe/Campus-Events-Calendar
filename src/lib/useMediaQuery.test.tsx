import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMediaQuery } from './useMediaQuery';

function Probe() {
  return <p>{useMediaQuery('(min-width: 768px)') ? 'wide' : 'narrow'}</p>;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useMediaQuery', () => {
  it('reflects the query and follows changes', () => {
    let listener: () => void = () => undefined;
    const list = {
      matches: false,
      addEventListener: (_type: string, callback: () => void) => {
        listener = callback;
      },
      removeEventListener: vi.fn(),
    };
    vi.stubGlobal('matchMedia', () => list);

    render(<Probe />);
    expect(screen.getByText('narrow')).toBeInTheDocument();

    list.matches = true;
    act(() => listener());
    expect(screen.getByText('wide')).toBeInTheDocument();
  });

  it('is false where matchMedia does not exist', () => {
    vi.stubGlobal('matchMedia', undefined);
    render(<Probe />);
    expect(screen.getByText('narrow')).toBeInTheDocument();
  });
});
