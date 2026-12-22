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

  it('should render centered search bar without title text or app icon', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    expect(element).toBeInstanceOf(TitleBar);
    expect(element.querySelector('img')).toBeNull();
    expect(element.textContent).not.toContain('All Images');
    expect(element.querySelector('#search-input')).not.toBeNull();
    expect(element.querySelector('#minimize-btn')).not.toBeNull();
    expect(element.querySelector('#maximize-btn')).not.toBeNull();
    expect(element.querySelector('#close-btn')).not.toBeNull();
    expect(element.querySelector('#theme-toggle-btn')).not.toBeNull();
  });

  it('should emit search-query-changed event and update uiStore when search input changes', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const searchInput = element.querySelector('#search-input') as HTMLInputElement;
    const spy = vi.fn();
    window.addEventListener('search-query-changed', spy as EventListener);

    searchInput.value = 'cyberpunk';
    searchInput.dispatchEvent(new Event('input', { bubbles: true }));

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].detail.query).toBe('cyberpunk');
    expect(uiStore.getState().searchQuery).toBe('cyberpunk');

    window.removeEventListener('search-query-changed', spy as EventListener);
  });

  it('should focus search input when Ctrl+F is pressed', async () => {
    element = document.createElement('title-bar') as TitleBar;
    document.body.appendChild(element);
    await element.updateComplete;

    const searchInput = element.querySelector('#search-input') as HTMLInputElement;
    const focusSpy = vi.spyOn(searchInput, 'focus');

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    expect(focusSpy).toHaveBeenCalledTimes(1);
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

  it('should open SettingsModal from settings button with all grid overlay toggles disabled by default', async () => {
    await import('../src/renderer/features/settings/SettingsModal.js');
    element = document.createElement('title-bar') as TitleBar;
    const modalEl = document.createElement('settings-modal') as HTMLElement & {
      updateComplete: Promise<boolean>;
    };
    document.body.appendChild(element);
    document.body.appendChild(modalEl);
    await element.updateComplete;
    await modalEl.updateComplete;

    expect(modalEl.querySelector('#settings-modal')).toBeNull();

    const settingsBtn = element.querySelector('#settings-btn') as HTMLButtonElement;
    expect(settingsBtn).not.toBeNull();
    settingsBtn.click();
    await modalEl.updateComplete;

    expect(modalEl.querySelector('#settings-modal')).not.toBeNull();
    const sizeCheckbox = modalEl.querySelector('#setting-overlay-size') as HTMLInputElement;
    const nameCheckbox = modalEl.querySelector('#setting-overlay-name') as HTMLInputElement;
    const folderCheckbox = modalEl.querySelector('#setting-overlay-folder') as HTMLInputElement;
    const tagsCheckbox = modalEl.querySelector('#setting-overlay-tags') as HTMLInputElement;

    expect(sizeCheckbox.checked).toBe(false);
    expect(nameCheckbox.checked).toBe(false);
    expect(folderCheckbox.checked).toBe(false);
    expect(tagsCheckbox.checked).toBe(false);

    nameCheckbox.checked = true;
    nameCheckbox.dispatchEvent(new Event('change'));
    expect(uiStore.getState().gridOverlaySettings.name).toBe(true);

    const closeSettingsBtn = modalEl.querySelector('#close-settings-btn') as HTMLButtonElement;
    closeSettingsBtn.click();
    await modalEl.updateComplete;
    expect(modalEl.querySelector('#settings-modal')).toBeNull();
  });

  it('should keep top-left and top-right empty titlebar regions draggable while controls stay no-drag', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const css = fs.readFileSync(
      path.resolve(process.cwd(), 'src/renderer/features/title-bar/TitleBar.module.css'),
      'utf8'
    );

    const getBlock = (selector: string) => {
      const match = css.match(new RegExp(`\\.${selector}\\s*\\{([^}]*)\\}`));
      return match ? match[1] : '';
    };

    expect(getBlock('titlebar')).toContain('-webkit-app-region: drag');
    expect(getBlock('leftSpacer')).not.toContain('-webkit-app-region: no-drag');
    expect(getBlock('centerSearch')).toContain('-webkit-app-region: no-drag');
    expect(getBlock('rightGroup')).toContain('-webkit-app-region: drag');
    expect(getBlock('rightGroup')).not.toContain('-webkit-app-region: no-drag');
    expect(getBlock('controls')).toContain('-webkit-app-region: no-drag');
  });
});
