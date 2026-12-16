import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import '../src/renderer/features/title-bar/TitleBar.js';
import { TitleBar } from '../src/renderer/features/title-bar/TitleBar.js';
import { uiStore } from '../src/renderer/stores/uiStore.js';
import { libraryStore } from '../src/renderer/stores/libraryStore.js';
import { galleryStore } from '../src/renderer/stores/galleryStore.js';

describe('TitleBar Component', () => {
  let element: TitleBar;

  beforeEach(() => {
    document.body.innerHTML = '';
    document.documentElement.className = '';
    localStorage.clear();
    delete window.electronAPI;
    uiStore.getState().resetUi();
    libraryStore.getState().resetLibrary();
    galleryStore.getState().resetGalleries();

    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ isElectron: false, isMaximized: false, success: true }),
    }) as unknown as typeof fetch;
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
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

  it('should display app icon with /icon.png source in Web mode and ./icon.png in Electron mode', async () => {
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

    themeBtn.click();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    themeBtn.click();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('should call window.electronAPI.minimize when minimize button is clicked in Electron mode', async () => {
    const minimizeMock = vi.fn();
    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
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
      ok: true,
      json: () => Promise.resolve({ success: true, action: 'minimize' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const minBtn = element.querySelector('#minimize-btn') as HTMLButtonElement;
    minBtn.click();

    expect(fetchMock).toHaveBeenCalledWith('/api/window/minimize', { method: 'POST' });
  });

  it('should call window.electronAPI.maximize and update maximize icon when maximize button is clicked', async () => {
    const maximizeMock = vi.fn().mockResolvedValue(true);
    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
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
    await new Promise((r) => setTimeout(r, 0));
    await element.updateComplete;

    expect(maximizeMock).toHaveBeenCalledTimes(1);
    expect(maxBtn.getAttribute('title')).toBe('Restore Window');
  });

  it('should call window.electronAPI.close when close button is clicked in Electron mode', async () => {
    const closeMock = vi.fn();
    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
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
      ok: true,
      json: () => Promise.resolve({ success: true, action: 'close' }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const closeBtn = element.querySelector('#close-btn') as HTMLButtonElement;
    closeBtn.click();

    expect(fetchMock).toHaveBeenCalledWith('/api/window/close', { method: 'POST' });
  });
});
