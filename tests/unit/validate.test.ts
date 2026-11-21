import express, { type Express, type RequestHandler } from 'express';
import request from 'supertest';
import { z } from 'zod';
import { errorHandler } from '../../src/middlewares/errorHandler';
import { validate } from '../../src/middlewares/validate';

const buildApp = (
  schemas: Parameters<typeof validate>[0],
  handler: RequestHandler = (req, res) => {
    res.status(200).json({ body: req.body, params: req.params, query: req.query });
  },
): Express => {
  const app = express();
  app.use(express.json());
  app.all('/items/:id', validate(schemas), handler);
  app.use(errorHandler);
  return app;
};

const bodySchema = z.strictObject({
  title: z.string().trim().min(1),
  year: z.number().int(),
});

describe('validate', () => {
  describe('body', () => {
    it('passes a valid body and gives the handler the parsed value', async () => {
      const app = buildApp({ body: bodySchema });

      const res = await request(app).post('/items/1').send({ title: '  Heat  ', year: 1995 });

      expect(res.status).toBe(200);
      expect(res.body.body).toEqual({ title: 'Heat', year: 1995 });
    });

    it('rejects a missing required field with 400 and details', async () => {
      const res = await request(buildApp({ body: bodySchema })).post('/items/1').send({ year: 1995 });

      expect(res.status).toBe(400);
      expect(res.body).toEqual({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Validation failed',
          details: [{ field: 'title', message: expect.any(String) }],
        },
      });
    });

    it('rejects an unknown field, naming the field', async () => {
      const res = await request(buildApp({ body: bodySchema }))
        .post('/items/1')
        .send({ title: 'Heat', year: 1995, role: 'admin' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual([{ field: 'role', message: 'Unknown field' }]);
    });

    it('reports one detail per unknown field', async () => {
      const res = await request(buildApp({ body: bodySchema }))
        .post('/items/1')
        .send({ title: 'Heat', year: 1995, role: 'admin', ratingSum: 99 });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([
        { field: 'role', message: 'Unknown field' },
        { field: 'ratingSum', message: 'Unknown field' },
      ]);
    });

    it('rejects a wrong type', async () => {
      const res = await request(buildApp({ body: bodySchema }))
        .post('/items/1')
        .send({ title: 'Heat', year: '1995' });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'year', message: expect.any(String) }]);
    });

    it('uses the dotted path for nested fields and array items', async () => {
      const schema = z.strictObject({
        meta: z.strictObject({ rating: z.number() }),
        genres: z.array(z.string()),
      });

      const res = await request(buildApp({ body: schema }))
        .post('/items/1')
        .send({ meta: { rating: 'high' }, genres: ['Drama', 7] });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([
        { field: 'meta.rating', message: expect.any(String) },
        { field: 'genres.1', message: expect.any(String) },
      ]);
    });

    it('names the source when the whole value is invalid', async () => {
      const res = await request(buildApp({ body: bodySchema })).post('/items/1').send([1, 2]);

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'body', message: expect.any(String) }]);
    });
  });

  describe('params', () => {
    const params = z.object({ id: z.string().regex(/^\d+$/, 'Must be a number') });

    it('passes valid params', async () => {
      const res = await request(buildApp({ params })).get('/items/42');

      expect(res.status).toBe(200);
      expect(res.body.params).toEqual({ id: '42' });
    });

    it('rejects invalid params with 400', async () => {
      const res = await request(buildApp({ params })).get('/items/abc');

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'id', message: 'Must be a number' }]);
    });
  });

  describe('query', () => {
    const query = z.object({ page: z.coerce.number().int().min(1).default(1) });

    it('passes a valid query and gives the handler the parsed (coerced) value', async () => {
      const res = await request(buildApp({ query })).get('/items/1?page=3');

      expect(res.status).toBe(200);
      expect(res.body.query).toEqual({ page: 3 });
    });

    it('applies defaults', async () => {
      const res = await request(buildApp({ query })).get('/items/1');

      expect(res.status).toBe(200);
      expect(res.body.query).toEqual({ page: 1 });
    });

    it('rejects an invalid query value with 400', async () => {
      const res = await request(buildApp({ query })).get('/items/1?page=0');

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'page', message: expect.any(String) }]);
    });

    it('does not reject an extra unknown query parameter', async () => {
      const res = await request(buildApp({ query })).get('/items/1?page=2&unknown=yes');

      expect(res.status).toBe(200);
      expect(res.body.query).toEqual({ page: 2 });
    });
  });

  describe('several sources', () => {
    it('reports the problems of all sources together', async () => {
      const app = buildApp({
        body: bodySchema,
        params: z.object({ id: z.string().regex(/^\d+$/, 'Must be a number') }),
      });

      const res = await request(app).post('/items/abc').send({ year: 1995 });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([
          { field: 'title', message: expect.any(String) },
          { field: 'id', message: 'Must be a number' },
        ]),
      );
      expect(res.body.error.details).toHaveLength(2);
    });

    it('does not call the handler when validation fails', async () => {
      const handler = jest.fn((_req, res) => res.sendStatus(200));
      const app = buildApp({ body: bodySchema }, handler);

      await request(app).post('/items/1').send({});

      expect(handler).not.toHaveBeenCalled();
    });

    it('lets everything through when no schema is given', async () => {
      const res = await request(buildApp({})).post('/items/1').send({ anything: true });

      expect(res.status).toBe(200);
      expect(res.body.body).toEqual({ anything: true });
    });
  });
});
