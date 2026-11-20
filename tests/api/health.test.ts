import mongoose from 'mongoose';
import request from 'supertest';
import { createApp } from '../../src/app';

describe('GET /health', () => {
  const app = createApp();

  it('returns 200 and { status: "ok" }', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('is public and works without a database connection', async () => {
    // No Authorization header is sent, and no connection was opened in this test file
    // (readyState 0 means disconnected).
    expect(mongoose.connection.readyState).toBe(0);

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  it('returns the standard 404 for another method on /health', async () => {
    // SPEC has no 405: a route that exists with another method is treated like an unknown route.
    const res = await request(app).post('/health');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });
});
