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
});
