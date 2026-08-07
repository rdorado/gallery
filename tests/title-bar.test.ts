import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import '../src/components/title-bar/title-bar.ts';
import { TitleBar } from '../src/components/title-bar/title-bar.ts';

describe('TitleBar Component', () => {
  let element: TitleBar;

  beforeEach(() => {
    // Clear DOM and mocks before each test
    document.body.innerHTML = '';
    document.documentElement.className = '';
    delete (window as any).electronAPI;
    global.fetch = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ isMaximized: false, success: true }),
    });
    vi.restoreAllMocks();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('should be defined and render correctly', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    expect(element).toBeInstanceOf(TitleBar);
    expect(element.querySelector('#minimize-btn')).not.toBeNull();
    expect(element.querySelector('#maximize-btn')).not.toBeNull();
    expect(element.querySelector('#close-btn')).not.toBeNull();
    expect(element.querySelector('#theme-toggle-btn')).not.toBeNull();
  });

  it('should display app icon with /icon.png source', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const img = element.querySelector('img') as HTMLImageElement;
    expect(img).not.toBeNull();
    expect(img.getAttribute('src')).toBe('/icon.png');
  });

  it('should toggle dark class on html document when theme button is clicked', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const themeBtn = element.querySelector('#theme-toggle-btn') as HTMLButtonElement;
    expect(themeBtn).not.toBeNull();

    // First click -> turns dark mode off
    themeBtn.click();
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // Second click -> turns dark mode on
    themeBtn.click();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('should call window.electronAPI.minimize when minimize button is clicked in Electron mode', async () => {
    const minimizeMock = vi.fn();
    (window as any).electronAPI = {
      minimize: minimizeMock,
      maximize: vi.fn(),
      close: vi.fn(),
      isMaximized: vi.fn().mockResolvedValue(false),
    };

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const minBtn = element.querySelector('#minimize-btn') as HTMLButtonElement;
    minBtn.click();

    expect(minimizeMock).toHaveBeenCalledTimes(1);
  });

  it('should fallback to fetch /api/window/minimize when minimize button is clicked in Web mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ success: true, action: 'minimize' }),
    });
    global.fetch = fetchMock;

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const minBtn = element.querySelector('#minimize-btn') as HTMLButtonElement;
    minBtn.click();

    expect(fetchMock).toHaveBeenCalledWith('/api/window/minimize', { method: 'POST' });
  });

  it('should call window.electronAPI.maximize and update maximize icon when maximize button is clicked', async () => {
    const maximizeMock = vi.fn();
    (window as any).electronAPI = {
      minimize: vi.fn(),
      maximize: maximizeMock,
      close: vi.fn(),
      isMaximized: vi.fn().mockResolvedValue(false),
    };

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const maxBtn = element.querySelector('#maximize-btn') as HTMLButtonElement;
    maxBtn.click();

    expect(maximizeMock).toHaveBeenCalledTimes(1);
    expect(maxBtn.getAttribute('title')).toBe('Restore Window');
  });

  it('should call window.electronAPI.close when close button is clicked in Electron mode', async () => {
    const closeMock = vi.fn();
    (window as any).electronAPI = {
      minimize: vi.fn(),
      maximize: vi.fn(),
      close: closeMock,
      isMaximized: vi.fn().mockResolvedValue(false),
    };

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const closeBtn = element.querySelector('#close-btn') as HTMLButtonElement;
    closeBtn.click();

    expect(closeMock).toHaveBeenCalledTimes(1);
  });

  it('should fallback to fetch /api/window/close when close button is clicked in Web mode', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ success: true, action: 'close' }),
    });
    global.fetch = fetchMock;

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const closeBtn = element.querySelector('#close-btn') as HTMLButtonElement;
    closeBtn.click();

    expect(fetchMock).toHaveBeenCalledWith('/api/window/close', { method: 'POST' });
  });
});
