import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isElectronRuntime,
  platformBridge,
  resolveIconSrc,
  resolveImageSrc,
} from '../src/renderer/services/bridge.js';

describe('Platform Bridge (Electron IPC vs HTTP Fallback)', () => {
  const realFetch = global.fetch;

  beforeEach(() => {
    delete window.electronAPI;
    vi.restoreAllMocks();
  });

  afterEach(() => {
    delete window.electronAPI;
    global.fetch = realFetch;
  });

  it('resolves image and icon URLs differently in Electron vs Web runtime', () => {
    expect(isElectronRuntime()).toBe(false);
    expect(resolveIconSrc()).toBe('/icon.png');
    expect(resolveImageSrc('/images/Nature/sky.png')).toBe('/images/Nature/sky.png');

    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
      getFolders: vi.fn(),
    };

    expect(isElectronRuntime()).toBe(true);
    expect(resolveIconSrc()).toBe('./icon.png');
    expect(resolveImageSrc('/images/Nature/sky.png')).toBe('media://local/Nature/sky.png');
    expect(resolveImageSrc('media://external/foo.png')).toBe('media://external/foo.png');
  });

  it('routes calls through window.electronAPI when running in Electron', async () => {
    const getFolders = vi.fn().mockResolvedValue([{ id: 'f-1', name: 'Desktop', itemCount: 3 }]);
    const addImageTag = vi.fn().mockResolvedValue(['design', 'vector']);

    (window as unknown as { electronAPI: Record<string, unknown> }).electronAPI = {
      getFolders,
      addImageTag,
    };

    const folders = await platformBridge.getFolders();
    expect(getFolders).toHaveBeenCalledTimes(1);
    expect(folders[0].name).toBe('Desktop');

    const tags = await platformBridge.addImageTag('vector', {
      id: 'img-1',
      name: 'logo.svg',
      folderName: 'Brand',
      src: '/images/Brand/logo.svg',
    });
    expect(addImageTag).toHaveBeenCalledTimes(1);
    expect(tags).toEqual(['design', 'vector']);
  });

  it('falls back to HTTP endpoints when electronAPI is absent', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, folders: [{ id: 'web-f', name: 'Web Photos', itemCount: 2 }] }),
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const folders = await platformBridge.getFolders();
    expect(fetchMock).toHaveBeenCalledWith('http://localhost:3000/api/folders', undefined);
    expect(folders).toHaveLength(1);
    expect(folders[0].name).toBe('Web Photos');
  });
});
