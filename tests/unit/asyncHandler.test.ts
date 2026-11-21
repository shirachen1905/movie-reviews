import express from 'express';
import request from 'supertest';
import { NotFoundError } from '../../src/errors';
import { errorHandler } from '../../src/middlewares/errorHandler';
import { asyncHandler } from '../../src/utils/asyncHandler';

describe('asyncHandler', () => {
  const app = express();
  app.get(
    '/ok',
    asyncHandler(async (_req, res) => {
      res.json({ ok: true });
    }),
  );
  app.get(
    '/fail',
    asyncHandler(async () => {
      throw new NotFoundError('Thing not found');
    }),
  );
  app.use(errorHandler);

  it('leaves a normal response unchanged', async () => {
    const res = await request(app).get('/ok');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it('sends a rejected promise to the error handler', async () => {
    const res = await request(app).get('/fail');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: { code: 'NOT_FOUND', message: 'Thing not found' } });
  });
});
