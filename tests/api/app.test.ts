import request from 'supertest';
import { createApp } from '../../src/app';

describe('createApp()', () => {
  const app = createApp();

  it('returns 404 in the standard error format for an unknown route', async () => {
    const res = await request(app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: { code: 'NOT_FOUND', message: 'Route not found' },
    });
  });

  it('returns 400 for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send('{"title": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' },
    });
  });

  it('returns 400 for a body over the size limit', async () => {
    const res = await request(app)
      .post('/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'a'.repeat(150_000) }));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Request body too large' },
    });
  });

  it('does not reveal the framework in the X-Powered-By header', async () => {
    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.headers).not.toHaveProperty('x-powered-by');
  });

  it('never exposes a stack trace in an error response', async () => {
    const responses = await Promise.all([
      request(app).get('/does-not-exist'),
      request(app).post('/anything').set('Content-Type', 'application/json').send('{"a":'),
    ]);

    for (const res of responses) {
      expect(JSON.stringify(res.body)).not.toContain('stack');
      expect(res.text).not.toMatch(/\bat\s.+\(.+:\d+:\d+\)/);
    }
  });
});
