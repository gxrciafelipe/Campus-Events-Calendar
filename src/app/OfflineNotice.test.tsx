import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfflineNotice } from './OfflineNotice';

function setOnline(value: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(value);
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OfflineNotice', () => {
  it('shows nothing while online', () => {
    setOnline(true);
    render(<OfflineNotice />);
    expect(screen.queryByText('Offline. Showing saved events.')).not.toBeInTheDocument();
  });

  it('says it is showing saved events while offline', () => {
    setOnline(false);
    render(<OfflineNotice />);
    expect(screen.getByRole('status')).toHaveTextContent('Offline. Showing saved events.');
  });

  it('appears and disappears as the connection changes', () => {
    setOnline(true);
    render(<OfflineNotice />);

    setOnline(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText('Offline. Showing saved events.')).toBeInTheDocument();

    setOnline(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText('Offline. Showing saved events.')).not.toBeInTheDocument();
  });
});
