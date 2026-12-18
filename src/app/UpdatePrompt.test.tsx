import { act, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UpdatePrompt } from './UpdatePrompt';

const updateServiceWorker = vi.fn<(reload?: boolean) => Promise<void>>();
let notifyUpdate: () => void = () => undefined;

// A stand-in for the generated module. `notifyUpdate` plays the worker's "new version waiting" event.
vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => {
    const [needRefresh, setNeedRefresh] = useState(false);
    notifyUpdate = () => {
      setNeedRefresh(true);
    };
    return { needRefresh: [needRefresh, setNeedRefresh], updateServiceWorker };
  },
}));

beforeEach(() => {
  updateServiceWorker.mockReset().mockResolvedValue(undefined);
});

describe('UpdatePrompt', () => {
  it('shows nothing until a new version is waiting', () => {
    render(<UpdatePrompt />);
    expect(screen.queryByText('Update available.')).not.toBeInTheDocument();
  });

  it('asks to reload when the worker reports an update, without reloading by itself', () => {
    render(<UpdatePrompt />);

    act(() => {
      notifyUpdate();
    });

    expect(screen.getByText('Update available.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
    expect(updateServiceWorker).not.toHaveBeenCalled();
  });

  it('activates the new version only when the person chooses Reload', () => {
    render(<UpdatePrompt />);
    act(() => {
      notifyUpdate();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Reload' }));

    expect(updateServiceWorker).toHaveBeenCalledWith(true);
  });
});
