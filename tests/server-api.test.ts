import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import { app } from '../server.ts';

describe('Server API Endpoints', () => {
  afterAll(async () => {
    // Clean the database after tests are performed
    await request(app).post('/api/reset-db');
  });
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
    beforeEach(async () => {
      await request(app).post('/api/folders').send({ folders: [] });
    });

    it('GET /api/folders should return empty folders list by default', async () => {
      const res = await request(app).get('/api/folders');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.folders)).toBe(true);
      expect(res.body.folders.length).toBe(0);
    });

    it('POST /api/folders should save new folders list and reject invalid payload', async () => {
      const invalidRes = await request(app)
        .post('/api/folders')
        .send({ folders: 'invalid-non-array' });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      const customFolders = [
        { id: 'custom-1', name: 'Outdoor Photos', path: '/library/outdoor', itemCount: 10, expanded: true, subfolders: [] },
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
      expect(getRes.body.folders[0].name).toBe('Outdoor Photos');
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
        { id: 'p-2', name: 'Landscapes', path: '/lib/landscapes', itemCount: 7, expanded: false, subfolders: [] },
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
    it('GET /api/images should return image list after uploading an image', async () => {
      const dummyData = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      
      await request(app)
        .post('/api/upload-images')
        .send({
          folder: 'TestUpload',
          files: [{ name: 'direct_photo.png', data: dummyData }]
        });

      await request(app)
        .post('/api/upload-images')
        .send({
          folder: 'TestUpload',
          subfolder: 'SubTest',
          files: [{ name: 'test_photo.png', data: dummyData, subfolder: 'SubTest' }]
        });

      const res = await request(app).get('/api/images');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.images)).toBe(true);
      expect(res.body.count).toBeGreaterThan(0);
      expect(res.body.images[0]).toHaveProperty('src');
      expect(res.body.images[0]).toHaveProperty('name');
      expect(res.body.images[0]).toHaveProperty('folderName');
    });

    it('GET /api/images?folder=TestUpload should return images in TestUpload folder', async () => {
      const res = await request(app).get('/api/images?folder=TestUpload');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.images.length).toBeGreaterThan(0);
      expect(res.body.images.every((img: any) => img.folderName.toLowerCase() === 'testupload')).toBe(true);
    });

    it('GET /api/images?folder=TestUpload&subfolder=SubTest should return images in subfolder', async () => {
      const res = await request(app).get('/api/images?folder=TestUpload&subfolder=SubTest');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.images.length).toBeGreaterThan(0);
      expect(res.body.images.some((img: any) => img.name === 'test_photo.png')).toBe(true);
    });

    it('POST /api/upload-images should accept and scan .jfif images correctly', async () => {
      const dummyJfifData = 'data:image/jpeg;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      
      const uploadRes = await request(app)
        .post('/api/upload-images')
        .send({
          folder: 'JfifFolder',
          files: [{ name: 'sample_photo.jfif', data: dummyJfifData }]
        });

      expect(uploadRes.status).toBe(200);
      expect(uploadRes.body.success).toBe(true);
      expect(uploadRes.body.images.some((img: any) => img.name === 'sample_photo.jfif')).toBe(true);

      const scanRes = await request(app).get('/api/images?folder=JfifFolder');
      expect(scanRes.status).toBe(200);
      const jfifImg = scanRes.body.images.find((img: any) => img.name === 'sample_photo.jfif');
      expect(jfifImg).toBeDefined();
      expect(jfifImg.format).toBe('JFIF');
    });
  });

  describe('Galleries Persistence API', () => {
    beforeEach(async () => {
      await request(app).post('/api/galleries').send({ galleries: [] });
    });

    it('GET /api/galleries should return default or saved galleries', async () => {
      const res = await request(app).get('/api/galleries');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(Array.isArray(res.body.galleries)).toBe(true);
    });

    it('POST /api/galleries should save galleries array and reject invalid payload', async () => {
      const invalidRes = await request(app)
        .post('/api/galleries')
        .send({ galleries: 'invalid-string' });
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      const customGalleries = [
        { id: 'gal-test-1', name: 'Nature Wonders', itemCount: 15, colorClass: 'text-emerald-400' },
        { id: 'gal-test-2', name: 'Abstract Visions', itemCount: 8, colorClass: 'text-purple-400' },
      ];

      const postRes = await request(app)
        .post('/api/galleries')
        .send({ galleries: customGalleries });
      expect(postRes.status).toBe(200);
      expect(postRes.body.success).toBe(true);

      const getRes = await request(app).get('/api/galleries');
      expect(getRes.status).toBe(200);
      expect(getRes.body.galleries).toHaveLength(2);
      expect(getRes.body.galleries[0].name).toBe('Nature Wonders');
      expect(getRes.body.galleries[1].name).toBe('Abstract Visions');
    });

    it('DELETE /api/galleries/:id should delete gallery by ID', async () => {
      const initialGalleries = [
        { id: 'gal-del-1', name: 'Gallery 1', itemCount: 2, colorClass: 'text-indigo-400' },
        { id: 'gal-del-2', name: 'Gallery 2', itemCount: 5, colorClass: 'text-amber-400' },
      ];

      await request(app).post('/api/galleries').send({ galleries: initialGalleries });

      const delRes = await request(app).delete('/api/galleries/gal-del-1');
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.galleries.some((g: any) => g.id === 'gal-del-1')).toBe(false);

      const checkRes = await request(app).get('/api/galleries');
      expect(checkRes.body.galleries.some((g: any) => g.id === 'gal-del-1')).toBe(false);
      expect(checkRes.body.galleries.some((g: any) => g.id === 'gal-del-2')).toBe(true);
    });

    it('POST /api/gallery-image-relation should store image relative path, associate folder and gallery in DB', async () => {
      const invalidRes = await request(app)
        .post('/api/gallery-image-relation')
        .send({ galleryName: 'Test Gallery' }); // missing image
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      const relationPayload = {
        galleryName: 'Cyberpunk Collection',
        image: {
          id: 'img-cyber-01',
          name: 'neon_city.jpg',
          folderName: 'SciFi',
          src: '/images/SciFi/neon_city.jpg',
        },
      };

      const res = await request(app)
        .post('/api/gallery-image-relation')
        .send(relationPayload);

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.relation).toHaveProperty('galleryId');
      expect(res.body.relation).toHaveProperty('folderId');
      expect(res.body.relation.imageId).toBe('img-cyber-01');

      const relationsRes = await request(app).get('/api/gallery-image-relations');
      expect(relationsRes.status).toBe(200);
      expect(relationsRes.body.success).toBe(true);
      expect(relationsRes.body.relations.length).toBeGreaterThan(0);
      
      const found = relationsRes.body.relations.find((r: any) => r.image_id === 'img-cyber-01');
      expect(found).toBeDefined();
      expect(found.relative_path).toBe('/images/SciFi/neon_city.jpg');

      // Test DELETE gallery image relation
      const delRelationRes = await request(app)
        .delete('/api/gallery-image-relation')
        .send({
          galleryName: 'Cyberpunk Collection',
          imageId: 'img-cyber-01',
        });
      expect(delRelationRes.status).toBe(200);
      expect(delRelationRes.body.success).toBe(true);

      const relationsAfterDel = await request(app).get('/api/gallery-image-relations');
      const foundAfterDel = relationsAfterDel.body.relations.find((r: any) => r.image_id === 'img-cyber-01');
      expect(foundAfterDel).toBeUndefined();

      // Test DELETE with missing parameters
      const delBadRes = await request(app)
        .delete('/api/gallery-image-relation')
        .send({ galleryName: 'Cyberpunk Collection' });
      expect(delBadRes.status).toBe(400);
    });

    it('POST, GET, and DELETE /api/image-tags should manage image tag relations in DB', async () => {
      // 1. Invalid payload
      const invalidRes = await request(app)
        .post('/api/image-tags')
        .send({ tagName: 'landscape' }); // missing image
      expect(invalidRes.status).toBe(400);
      expect(invalidRes.body.success).toBe(false);

      // 2. Add tag to image
      const addRes = await request(app)
        .post('/api/image-tags')
        .send({
          tagName: 'Cyberpunk',
          image: {
            id: 'img-tag-01',
            name: 'cyberpunk_city.jpg',
            folderName: 'SciFi',
            src: '/images/SciFi/cyberpunk_city.jpg',
          },
        });
      expect(addRes.status).toBe(200);
      expect(addRes.body.success).toBe(true);
      expect(addRes.body.tags).toContain('Cyberpunk');

      // 3. Get image tags for specific image
      const getImgTagsRes = await request(app).get('/api/image-tags/img-tag-01');
      expect(getImgTagsRes.status).toBe(200);
      expect(getImgTagsRes.body.tags).toContain('Cyberpunk');

      // 4. Get all image tag relations
      const getAllTagsRes = await request(app).get('/api/image-tags');
      expect(getAllTagsRes.status).toBe(200);
      expect(getAllTagsRes.body.relations.length).toBeGreaterThan(0);
      const foundRel = getAllTagsRes.body.relations.find((r: any) => r.image_id === 'img-tag-01');
      expect(foundRel).toBeDefined();
      expect(foundRel.tag_name).toBe('Cyberpunk');

      // 5. Delete tag from image
      const delRes = await request(app)
        .delete('/api/image-tags')
        .send({
          tagName: 'Cyberpunk',
          imageId: 'img-tag-01',
        });
      expect(delRes.status).toBe(200);
      expect(delRes.body.success).toBe(true);
      expect(delRes.body.tags).not.toContain('Cyberpunk');

      // 6. Delete missing payload
      const delBadRes = await request(app)
        .delete('/api/image-tags')
        .send({ tagName: 'Cyberpunk' });
      expect(delBadRes.status).toBe(400);

      // 7. Get tags for non-existent image returns empty array
      const emptyTagsRes = await request(app).get('/api/image-tags/non-existent-img');
      expect(emptyTagsRes.status).toBe(200);
      expect(emptyTagsRes.body.tags).toEqual([]);

      // 8. Strips leading hash # from tag names
      const addHashRes = await request(app)
        .post('/api/image-tags')
        .send({
          tagName: '#Futuristic',
          image: {
            id: 'img-tag-02',
            name: 'futuristic.jpg',
            folderName: 'SciFi',
          },
        });
      expect(addHashRes.status).toBe(200);
      expect(addHashRes.body.tags).toContain('Futuristic');
    });

    it('POST /api/reset-db should clean the database successfully', async () => {
      const res = await request(app).post('/api/reset-db');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.message).toBe('Database cleaned successfully');

      const galleriesRes = await request(app).get('/api/galleries');
      expect(galleriesRes.status).toBe(200);
      expect(galleriesRes.body.success).toBe(true);
      expect(galleriesRes.body.galleries).toBeDefined();

      const foldersRes = await request(app).get('/api/folders');
      expect(foldersRes.status).toBe(200);
      expect(foldersRes.body.folders).toEqual([]);
    });

    it('should persist uploaded folder images in SQLite across reload queries', async () => {
      await request(app).post('/api/reset-db');

      const folderPayload = [
        {
          id: 'f-reload-1',
          name: 'ReloadTrip',
          path: '/local/ReloadTrip',
          itemCount: 1,
          expanded: true,
          subfolders: [],
        },
      ];
      const saveRes = await request(app).post('/api/folders').send({ folders: folderPayload });
      expect(saveRes.status).toBe(200);

      const dummyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const uploadRes = await request(app)
        .post('/api/upload-images')
        .send({
          folder: 'ReloadTrip',
          files: [
            { name: 'beach.png', data: dummyPng },
            { name: 'sunset.png', subfolder: 'Day1\\Evening', data: dummyPng },
          ],
        });
      expect(uploadRes.status).toBe(200);
      expect(uploadRes.body.count).toBe(2);

      // Simulate full reload: query persisted folders and paginated images from SQLite
      const foldersAfterReload = await request(app).get('/api/folders');
      expect(foldersAfterReload.status).toBe(200);
      expect(foldersAfterReload.body.folders.some((f: any) => f.name === 'ReloadTrip')).toBe(true);

      const rootQuery = await request(app).post('/api/images/query').send({
        activeView: 'folder',
        folderId: 'f-reload-1',
        folderName: 'ReloadTrip',
        subfolderName: null,
        offset: 0,
        limit: 50,
      });
      expect(rootQuery.status).toBe(200);
      expect(rootQuery.body.items.map((i: any) => i.name)).toEqual(['beach.png']);

      const subQuery = await request(app).post('/api/images/query').send({
        activeView: 'folder',
        folderId: 'f-reload-1',
        folderName: 'ReloadTrip',
        subfolderName: 'Day1/Evening',
        offset: 0,
        limit: 50,
      });
      expect(subQuery.status).toBe(200);
      expect(subQuery.body.items.map((i: any) => i.name)).toEqual(['sunset.png']);
    });
  });
});
