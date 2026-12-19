import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { InstallPrompt } from './InstallPrompt';

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1';

function setUserAgent(value: string) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(value);
}

function setStandalone(matches: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({ matches, addEventListener: vi.fn(), removeEventListener: vi.fn() }),
  );
}

function fireInstallEvent() {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
  act(() => {
    window.dispatchEvent(event);
  });
  return prompt;
}

describe('InstallPrompt', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setStandalone(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the Share steps on iPhone Safari', () => {
    setUserAgent(IPHONE);
    render(<InstallPrompt ready />);
    expect(screen.getByText(/tap Share, then Add to Home Screen/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Install' })).not.toBeInTheDocument();
  });

  it('shows an Install button that triggers the browser prompt on Chromium', () => {
    render(<InstallPrompt ready />);
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();
    const prompt = fireInstallEvent();
    fireEvent.click(screen.getByRole('button', { name: 'Install' }));
    expect(prompt).toHaveBeenCalledOnce();
  });

  it('shows nothing where the browser cannot install the app', () => {
    render(<InstallPrompt ready />);
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();
  });

  it('stays hidden when the app is already installed', () => {
    setUserAgent(IPHONE);
    setStandalone(true);
    render(<InstallPrompt ready />);
    fireInstallEvent();
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();
  });

  it('stays hidden while the independence notice is showing', () => {
    setUserAgent(IPHONE);
    const view = render(<InstallPrompt ready={false} />);
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();
    view.rerender(<InstallPrompt ready />);
    expect(screen.getByRole('region', { name: 'Install the app' })).toBeInTheDocument();
  });

  it('remembers a dismissal across a reload', () => {
    setUserAgent(IPHONE);
    const first = render(<InstallPrompt ready />);
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();

    first.unmount();
    render(<InstallPrompt ready />);
    expect(screen.queryByRole('region', { name: 'Install the app' })).not.toBeInTheDocument();
  });
});
