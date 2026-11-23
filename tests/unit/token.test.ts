import express from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env';
import { authenticate } from '../../src/middlewares/authenticate';
import { errorHandler } from '../../src/middlewares/errorHandler';
import { signAccessToken } from '../../src/utils/token';

const USER = { id: '6740aa00aa00aa00aa00aa01', role: 'user' } as const;

describe('signAccessToken', () => {
  it('signs with HS256 and the secret from the environment', () => {
    const token = signAccessToken(USER);

    const decoded = jwt.decode(token, { complete: true });
    expect(decoded?.header.alg).toBe('HS256');
    expect(() => jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] })).not.toThrow();
  });

  it('puts the id in sub and the role in role, and nothing else about the user', () => {
    const payload = jwt.verify(signAccessToken(USER), env.JWT_SECRET) as JwtPayload;

    expect(payload.sub).toBe(USER.id);
    expect(payload.role).toBe('user');
    expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'role', 'sub']);
  });

  it('expires after JWT_EXPIRES_IN (1h in tests)', () => {
    const payload = jwt.verify(signAccessToken(USER), env.JWT_SECRET) as JwtPayload;

    expect(env.JWT_EXPIRES_IN).toBe('1h');
    expect(payload.exp! - payload.iat!).toBe(3600);
  });

  it('is accepted by the authenticate middleware (round trip)', async () => {
    const app = express();
    app.get('/me', authenticate, (req, res) => {
      res.status(200).json({ user: req.user });
    });
    app.use(errorHandler);

    const res = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${signAccessToken({ id: USER.id, role: 'admin' })}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ user: { id: USER.id, role: 'admin' } });
  });
});
