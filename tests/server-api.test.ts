import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { app } from '../server.ts';

describe('Server API Endpoints', () => {
  it('GET /api/health should return ok status', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      status: 'ok',
      app: 'Gallery Electron App',
    });
  });

  it('POST /api/window/minimize should return minimize success response', async () => {
    const res = await request(app).post('/api/window/minimize');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.action).toBe('minimize');
  });

  it('POST /api/window/maximize should return maximize success response', async () => {
    const res = await request(app).post('/api/window/maximize');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.action).toBe('maximize');
  });

  it('POST /api/window/close should return close success response', async () => {
    const res = await request(app).post('/api/window/close');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.action).toBe('close');
  });

  it('GET /api/window/status should return isElectron and isMaximized', async () => {
    const res = await request(app).get('/api/window/status');
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('isElectron');
    expect(res.body).toHaveProperty('isMaximized');
  });

  describe('Folders Persistence API', () => {
    it('GET /api/folders should return default folders list', async () => {
      const res = await request(app).get('/api/folders');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.folders)).toBe(true);
      expect(res.body.folders.length).toBeGreaterThan(0);
      expect(res.body.folders[0]).toHaveProperty('id');
      expect(res.body.folders[0]).toHaveProperty('name');
    });

    it('POST /api/folders should save new folders list and reject invalid payload', async () => {
      const invalidRes = await request(app)
        .post('/api/folders')
        .send({ folders: 'invalid-non-array' });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      const customFolders = [
        { id: 'custom-1', name: 'Nature Photos', path: '/library/nature', itemCount: 10, expanded: true, subfolders: [] },
        { id: 'custom-2', name: 'Urban Explorations', path: '/library/urban', itemCount: 5, expanded: false, subfolders: [] },
      ];

      const postRes = await request(app)
        .post('/api/folders')
        .send({ folders: customFolders });
      expect(postRes.status).toBe(200);
      expect(postRes.body.success).toBe(true);

      const getRes = await request(app).get('/api/folders');
      expect(getRes.status).toBe(200);
      expect(getRes.body.folders).toHaveLength(2);
      expect(getRes.body.folders[0].name).toBe('Nature Photos');
      expect(getRes.body.folders[1].name).toBe('Urban Explorations');
    });

    it('DELETE /api/folders/:id should delete top-level folder by ID', async () => {
      const initialFolders = [
        { id: 'del-1', name: 'Folder To Delete', path: '/library/delete-me', itemCount: 1, expanded: true, subfolders: [] },
        { id: 'del-2', name: 'Folder To Keep', path: '/library/keep-me', itemCount: 2, expanded: true, subfolders: [] },
      ];

      await request(app).post('/api/folders').send({ folders: initialFolders });

      const delRes = await request(app).delete('/api/folders/del-1');
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.folders.some((f: any) => f.id === 'del-1')).toBe(false);

      const verifyRes = await request(app).get('/api/folders');
      expect(verifyRes.body.folders.some((f: any) => f.id === 'del-1')).toBe(false);
      expect(verifyRes.body.folders.some((f: any) => f.id === 'del-2')).toBe(true);
    });

    it('should maintain persistence when multiple folder operations occur', async () => {
      const folderList = [
        { id: 'p-1', name: 'Architecture', path: '/lib/arch', itemCount: 3, expanded: true, subfolders: [] },
      ];
      await request(app).post('/api/folders').send({ folders: folderList });

      // Add second folder
      const updatedList = [
        ...folderList,
        { id: 'p-2', name: 'Portraits', path: '/lib/portraits', itemCount: 7, expanded: false, subfolders: [] },
      ];
      await request(app).post('/api/folders').send({ folders: updatedList });

      let checkRes = await request(app).get('/api/folders');
      expect(checkRes.body.folders).toHaveLength(2);

      // Delete first folder
      await request(app).delete('/api/folders/p-1');
      checkRes = await request(app).get('/api/folders');
      expect(checkRes.body.folders).toHaveLength(1);
      expect(checkRes.body.folders[0].id).toBe('p-2');
    });
  });

  describe('Images Disk Reader API', () => {
    it('GET /api/images should scan and return all images from disk', async () => {
      const res = await request(app).get('/api/images');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.images)).toBe(true);
      expect(res.body.count).toBeGreaterThan(0);
      expect(res.body.images[0]).toHaveProperty('src');
      expect(res.body.images[0]).toHaveProperty('name');
      expect(res.body.images[0]).toHaveProperty('folderName');
    });

    it('GET /api/images?folder=Abstract should return images in Abstract folder', async () => {
      const res = await request(app).get('/api/images?folder=Abstract');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.images.length).toBeGreaterThan(0);
      expect(res.body.images.every((img: any) => img.folderName.toLowerCase() === 'abstract')).toBe(true);
    });

    it('GET /api/images?folder=Abstract&subfolder=3D%20Renders should return images in subfolder', async () => {
      const res = await request(app).get('/api/images?folder=Abstract&subfolder=3D%20Renders');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.images.length).toBeGreaterThan(0);
      expect(res.body.images.some((img: any) => img.name === 'neon_cyber_city.svg')).toBe(true);
    });
  });
});
