import express, { type Express, type Request, type Response } from 'express';
import request from 'supertest';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../src/errors';
import { errorHandler } from '../../src/middlewares/errorHandler';

const appThatThrows = (error: unknown): Express => {
  const app = express();
  app.use(express.json());
  app.post('/boom', () => {
    throw error;
  });
  app.use(errorHandler);
  return app;
};

describe('errorHandler', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it.each([
    ['ConflictError', new ConflictError('Movie already exists'), 409, 'CONFLICT', 'Movie already exists'],
    ['ForbiddenError', new ForbiddenError('Not allowed'), 403, 'FORBIDDEN', 'Not allowed'],
    ['NotFoundError', new NotFoundError('Movie not found'), 404, 'NOT_FOUND', 'Movie not found'],
    ['UnauthorizedError', new UnauthorizedError('Invalid token'), 401, 'UNAUTHORIZED', 'Invalid token'],
  ])('converts %s to the standard format without details', async (_n, error, status, code, message) => {
    const res = await request(appThatThrows(error)).post('/boom');

    expect(res.status).toBe(status);
    expect(res.body).toEqual({ error: { code, message } });
    expect(res.body.error).not.toHaveProperty('details');
  });

  it('includes details for a ValidationError', async () => {
    const details = [{ field: 'title', message: 'Required' }];
    const res = await request(appThatThrows(new ValidationError(details))).post('/boom');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details },
    });
  });

  it('converts an unexpected error to a generic 500, logs it and leaks nothing', async () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const secret = new Error('database password is hunter2');

    const res = await request(appThatThrows(secret)).post('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    expect(res.text).not.toContain('hunter2');
    expect(res.text).not.toContain('stack');
    expect(consoleError).toHaveBeenCalledWith(secret);
  });

  it.each([
    ['a string', 'something broke'],
    ['a number', 42],
  ])('converts a thrown %s to a generic 500 and logs it', async (_name, thrown) => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const res = await request(appThatThrows(thrown)).post('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
    expect(res.text).not.toContain('something broke');
    expect(consoleError).toHaveBeenCalledWith(thrown);
  });

  it('converts a malformed JSON body to 400', async () => {
    const res = await request(appThatThrows(new Error('unused')))
      .post('/boom')
      .set('Content-Type', 'application/json')
      .send('{"a": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' },
    });
  });

  it('converts a body over the size limit to 400', async () => {
    const res = await request(appThatThrows(new Error('unused')))
      .post('/boom')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ text: 'a'.repeat(150_000) }));

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'VALIDATION_ERROR', message: 'Request body too large' },
    });
  });

  describe('errors that Express or a library creates with a 4xx status', () => {
    const withStatus = (property: 'status' | 'statusCode', value: unknown): Error =>
      Object.assign(new Error('Failed to decode param %E0%A4%A'), { [property]: value });

    it.each([
      ['status 400', withStatus('status', 400)],
      ['statusCode 400', withStatus('statusCode', 400)],
      ['status 415', withStatus('status', 415)],
      ['status 404', withStatus('status', 404)],
      ['status 499', withStatus('status', 499)],
    ])('converts an error with %s to a generic 400 and does not log it', async (_n, error) => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const res = await request(appThatThrows(error)).post('/boom');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Bad request' } });
      expect(res.text).not.toContain('%E0');
      expect(consoleError).not.toHaveBeenCalled();
    });

    it.each([
      ['status 500', withStatus('status', 500)],
      ['status 399', withStatus('status', 399)],
      ['status as a string', withStatus('status', '400')],
      ['status NaN', withStatus('status', Number.NaN)],
      ['status 400.5', withStatus('status', 400.5)],
    ])('keeps an error with %s as a 500', async (_n, error) => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);

      const res = await request(appThatThrows(error)).post('/boom');

      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe('INTERNAL_ERROR');
    });

    it('converts an unsupported Content-Encoding (real body-parser error, status 415) to 400', async () => {
      const app = express();
      app.use(express.json());
      app.post('/items', (_req, res) => {
        res.json({ ok: true });
      });
      app.use(errorHandler);

      const res = await request(app)
        .post('/items')
        .set('Content-Type', 'application/json')
        .set('Content-Encoding', 'unknown-encoding')
        .send('{}');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Bad request' } });
    });

    it('converts a malformed percent-encoded path parameter (real Express error) to 400', async () => {
      const app = express();
      app.get('/movies/:id', (_req, res) => {
        res.json({ ok: true });
      });
      app.use(errorHandler);

      const res = await request(app).get('/movies/%E0%A4%A');

      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: { code: 'VALIDATION_ERROR', message: 'Bad request' } });
    });
  });

  it('passes the error on when the headers were already sent', () => {
    const error = new Error('late');
    const res = { headersSent: true, status: jest.fn(), json: jest.fn() } as unknown as Response;
    const next = jest.fn();

    errorHandler(error, {} as Request, res, next);

    expect(next).toHaveBeenCalledWith(error);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});
