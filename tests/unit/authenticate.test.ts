import express, { type Express } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { env } from '../../src/config/env';
import { authenticate } from '../../src/middlewares/authenticate';
import { errorHandler } from '../../src/middlewares/errorHandler';

// authenticate trusts the signed token and must never touch the database (SPEC 6).
// Loading mongoose, directly or through an import, makes this file fail with a clear message.
jest.mock('mongoose', () => {
  throw new Error('authenticate must not use the database');
});

const SECRET = env.JWT_SECRET;
const now = (): number => Math.floor(Date.now() / 1000);
const VALID_CLAIMS = { sub: 'user-1', role: 'user' };

const makeToken = (
  claims: Record<string, unknown> = VALID_CLAIMS,
  options: jwt.SignOptions = { algorithm: 'HS256', expiresIn: '1h' },
  secret: string = SECRET,
): string => jwt.sign(claims, secret, options);

const base64url = (value: object): string => Buffer.from(JSON.stringify(value)).toString('base64url');

const app: Express = (() => {
  const instance = express();
  instance.get('/me', authenticate, (req, res) => {
    res.status(200).json({ user: req.user });
  });
  instance.use(errorHandler);
  return instance;
})();

const UNAUTHORIZED_BODY = { error: { code: 'UNAUTHORIZED', message: 'Authentication required' } };

const expectUnauthorized = async (authorization: string | undefined): Promise<void> => {
  const req = request(app).get('/me');
  const res = await (authorization === undefined ? req : req.set('Authorization', authorization));

  expect(res.status).toBe(401);
  expect(res.body).toEqual(UNAUTHORIZED_BODY);
  // The response must not reveal why the token failed or echo the library's message.
  expect(res.text).not.toMatch(/jwt|signature|expired|malformed|algorithm|invalid token|secret/i);
};

describe('authenticate', () => {
  describe('valid token', () => {
    it('sets req.user to the id and role from the token', async () => {
      const res = await request(app).get('/me').set('Authorization', `Bearer ${makeToken()}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: 'user-1', role: 'user' } });
    });

    it('accepts the admin role', async () => {
      const token = makeToken({ sub: 'admin-1', role: 'admin' });
      const res = await request(app).get('/me').set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ user: { id: 'admin-1', role: 'admin' } });
    });

    it('exposes only id and role, not other claims', async () => {
      const token = makeToken({ ...VALID_CLAIMS, email: 'a@b.c', extra: true });
      const res = await request(app).get('/me').set('Authorization', `Bearer ${token}`);

      expect(res.body).toEqual({ user: { id: 'user-1', role: 'user' } });
    });

    it('accepts the scheme in any letter case', async () => {
      const res = await request(app).get('/me').set('Authorization', `bearer ${makeToken()}`);

      expect(res.status).toBe(200);
    });
  });

  describe('Authorization header', () => {
    it('rejects a missing header', async () => {
      await expectUnauthorized(undefined);
    });

    it.each([
      ['a wrong scheme (Basic)', 'Basic dXNlcjpwYXNz'],
      ['a wrong scheme (Token) with a valid token', `Token ${makeToken()}`],
      ['a valid token without a scheme', makeToken()],
      ['the scheme without a token', 'Bearer'],
      ['an empty token', 'Bearer '],
      ['two tokens', `Bearer ${makeToken()} ${makeToken()}`],
      ['an empty header', ''],
    ])('rejects %s', async (_name, header) => {
      await expectUnauthorized(header);
    });
  });

  describe('malformed or forged tokens', () => {
    it.each([
      ['garbage', 'not-a-token'],
      ['three dummy segments', 'abc.def.ghi'],
      ['a truncated token', makeToken().slice(0, -10)],
      ['a token with a changed payload', (() => {
        const [header, , signature] = makeToken().split('.');
        return `${header}.${base64url({ sub: 'user-1', role: 'admin', exp: now() + 3600 })}.${signature}`;
      })()],
    ])('rejects %s', async (_name, token) => {
      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects a token signed with another secret', async () => {
      const token = makeToken(VALID_CLAIMS, { algorithm: 'HS256', expiresIn: '1h' }, 'x'.repeat(40));

      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects an expired token', async () => {
      const token = makeToken({ ...VALID_CLAIMS, exp: now() - 60 }, { algorithm: 'HS256' });

      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects a token that is not valid yet (nbf in the future)', async () => {
      const token = makeToken({ ...VALID_CLAIMS, nbf: now() + 3600 });

      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects a token without an expiry', async () => {
      const token = makeToken(VALID_CLAIMS, { algorithm: 'HS256' });

      await expectUnauthorized(`Bearer ${token}`);
    });
  });

  describe('algorithm pinning (HS256 only)', () => {
    it.each(['HS384', 'HS512'] as const)('rejects a token signed with %s using the right secret', async (algorithm) => {
      const token = makeToken(VALID_CLAIMS, { algorithm, expiresIn: '1h' });

      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects an unsigned token with alg "none"', async () => {
      const claims = { ...VALID_CLAIMS, exp: now() + 3600 };
      const token = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(claims)}.`;

      await expectUnauthorized(`Bearer ${token}`);
    });

    it('rejects an alg "none" token that carries a signature part', async () => {
      const claims = { ...VALID_CLAIMS, exp: now() + 3600 };
      const signature = makeToken().split('.')[2];
      const token = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url(claims)}.${signature}`;

      await expectUnauthorized(`Bearer ${token}`);
    });
  });

  describe('claims', () => {
    it.each([
      ['no sub', { role: 'user' }],
      ['an empty sub', { sub: '', role: 'user' }],
      ['a numeric sub', { sub: 42, role: 'user' }],
      ['no role', { sub: 'user-1' }],
      ['an unknown role', { sub: 'user-1', role: 'superadmin' }],
      ['a role in the wrong letter case', { sub: 'user-1', role: 'ADMIN' }],
      ['a non-string role', { sub: 'user-1', role: ['admin'] }],
    ])('rejects a token with %s', async (_name, claims) => {
      await expectUnauthorized(`Bearer ${makeToken(claims)}`);
    });
  });

  describe('payload that is not an object', () => {
    it('rejects a token whose payload is a plain string', async () => {
      const token = jwt.sign('just-a-string', SECRET, { algorithm: 'HS256' });

      await expectUnauthorized(`Bearer ${token}`);
    });
  });

  describe('no database', () => {
    it('works with mongoose mocked to throw when it is loaded (the token is trusted, SPEC 6)', async () => {
      // See jest.mock('mongoose', ...) at the top of this file: if authenticate or anything it
      // imports loaded mongoose, this whole test file would fail to run.
      const res = await request(app).get('/me').set('Authorization', `Bearer ${makeToken()}`);

      expect(res.status).toBe(200);
    });
  });
});
