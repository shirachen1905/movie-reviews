import express, { type Express, type RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env';
import { authenticate } from '../../src/middlewares/authenticate';
import { errorHandler } from '../../src/middlewares/errorHandler';
import { requireRole } from '../../src/middlewares/requireRole';
import type { AuthUser } from '../../src/types/auth';

const ok: RequestHandler = (_req, res) => {
  res.status(200).json({ ok: true });
};

const asUser =
  (user: AuthUser | undefined): RequestHandler =>
  (req, _res, next) => {
    req.user = user;
    next();
  };

const appWith = (user: AuthUser | undefined, ...roles: Parameters<typeof requireRole>): Express => {
  const app = express();
  app.get('/guarded', asUser(user), requireRole(...roles), ok);
  app.use(errorHandler);
  return app;
};

const UNAUTHORIZED_BODY = { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } };
const FORBIDDEN_BODY = { error: { code: 'FORBIDDEN', message: 'Forbidden' } };

describe('requireRole', () => {
  it('answers 401 when there is no user on the request', async () => {
    const res = await request(appWith(undefined, 'admin')).get('/guarded');

    expect(res.status).toBe(401);
    expect(res.body).toEqual(UNAUTHORIZED_BODY);
  });

  it('answers 403 for a user on an admin route', async () => {
    const res = await request(appWith({ id: 'u1', role: 'user' }, 'admin')).get('/guarded');

    expect(res.status).toBe(403);
    expect(res.body).toEqual(FORBIDDEN_BODY);
  });

  it('answers 200 for an admin on an admin route', async () => {
    const res = await request(appWith({ id: 'a1', role: 'admin' }, 'admin')).get('/guarded');

    expect(res.status).toBe(200);
  });

  it('accepts every role in a list of allowed roles', async () => {
    const asUserRes = await request(appWith({ id: 'u1', role: 'user' }, 'user', 'admin')).get('/guarded');
    const asAdminRes = await request(appWith({ id: 'a1', role: 'admin' }, 'user', 'admin')).get('/guarded');

    expect(asUserRes.status).toBe(200);
    expect(asAdminRes.status).toBe(200);
  });

  it('answers 403 for a role value it does not know', async () => {
    const stranger = { id: 'x1', role: 'superuser' } as unknown as AuthUser;
    const res = await request(appWith(stranger, 'user', 'admin')).get('/guarded');

    expect(res.status).toBe(403);
    expect(res.body).toEqual(FORBIDDEN_BODY);
  });

  it('does not tell the client which role is required', async () => {
    const res = await request(appWith({ id: 'u1', role: 'user' }, 'admin')).get('/guarded');

    expect(res.text).not.toMatch(/admin/i);
  });

  it('refuses to be created without any role, so a route can never silently allow nobody', () => {
    expect(() => requireRole()).toThrow();
  });

  describe('behind the real authenticate middleware', () => {
    const app = (() => {
      const instance = express();
      instance.get('/admin-only', authenticate, requireRole('admin'), ok);
      instance.use(errorHandler);
      return instance;
    })();
    const tokenFor = (role: string): string =>
      jwt.sign({ sub: 'someone', role }, env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });

    it('answers 401 without a token', async () => {
      const res = await request(app).get('/admin-only');

      expect(res.status).toBe(401);
      expect(res.body).toEqual(UNAUTHORIZED_BODY);
    });

    it('answers 403 for a valid user token', async () => {
      const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${tokenFor('user')}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual(FORBIDDEN_BODY);
    });

    it('answers 200 for a valid admin token', async () => {
      const res = await request(app).get('/admin-only').set('Authorization', `Bearer ${tokenFor('admin')}`);

      expect(res.status).toBe(200);
    });
  });
});
