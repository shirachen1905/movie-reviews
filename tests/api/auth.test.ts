import express from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { env } from '../../src/config/env';
import { authenticate } from '../../src/middlewares/authenticate';
import { errorHandler } from '../../src/middlewares/errorHandler';
import { UserModel } from '../../src/models/user.model';
import { UserRepository } from '../../src/repositories/user.repository';
import { passwordHasher } from '../../src/utils/password';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const app = createApp();

const VALID = { username: 'movie_fan', email: 'fan@example.com', password: 'correct horse' };

const register = (body: unknown) => request(app).post('/auth/register').send(body as object);

describe('auth API', () => {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    await UserModel.init();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('POST /auth/register', () => {
    it('creates a user and returns 201 with the public fields only', async () => {
      const res = await register(VALID);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        username: 'movie_fan',
        email: 'fan@example.com',
        role: 'user',
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(new Date(res.body.createdAt).toISOString()).toBe(res.body.createdAt);
    });

    it('never returns the password or its hash, and returns no token (D27)', async () => {
      const res = await register(VALID);

      expect(res.status).toBe(201);
      expect(res.text).not.toMatch(/passwordHash|correct horse|\$2b\$|token/i);
    });

    it('stores a bcrypt hash, not the password', async () => {
      await register(VALID);

      const stored = await UserModel.findOne({ email: VALID.email }).lean();
      expect(stored?.passwordHash).toMatch(/^\$2b\$10\$/);
    });

    it('trims the email and stores it in lowercase', async () => {
      const res = await register({ ...VALID, email: '  Fan@Example.COM ' });

      expect(res.status).toBe(201);
      expect(res.body.email).toBe('fan@example.com');
    });

    it('keeps the username as entered', async () => {
      const res = await register({ ...VALID, username: 'Movie_Fan' });

      expect(res.body.username).toBe('Movie_Fan');
    });

    describe('role cannot be chosen (D5, D31)', () => {
      it.each(['admin', 'user'])('rejects role "%s" as an unknown field and creates nothing', async (role) => {
        const res = await register({ ...VALID, role });

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
        expect(res.body.error.details).toContainEqual({ field: 'role', message: 'Unknown field' });
        expect(await UserModel.countDocuments()).toBe(0);
      });

      it.each(['id', 'passwordHash', 'createdAt'])('rejects the field "%s"', async (field) => {
        const res = await register({ ...VALID, [field]: 'x' });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toContainEqual({ field, message: 'Unknown field' });
      });
    });

    describe('validation', () => {
      it.each(['username', 'email', 'password'])('requires %s', async (field) => {
        const body: Record<string, unknown> = { ...VALID };
        delete body[field];

        const res = await register(body);

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      });

      it.each([
        ['too short', 'ab'],
        ['too long', 'a'.repeat(31)],
        ['with a hyphen', 'movie-fan'],
        ['with a space', 'movie fan'],
        ['with a non-English letter', 'סרט'],
        ['not a string', 123],
      ])('rejects a username %s', async (_name, username) => {
        const res = await register({ ...VALID, username });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'username' })]);
      });

      it.each([3, 30])('accepts a username of %i characters', async (length) => {
        const res = await register({ ...VALID, username: 'a'.repeat(length) });

        expect(res.status).toBe(201);
      });

      it.each([
        ['without @', 'fan.example.com'],
        ['without a domain', 'fan@'],
        ['empty', ''],
        ['too long', `${'a'.repeat(245)}@example.com`],
        ['an object (NoSQL operator)', { $gt: '' }],
      ])('rejects an email %s', async (_name, email) => {
        const res = await register({ ...VALID, email });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'email' })]);
      });

      it.each([
        ['7 bytes', 'a'.repeat(7)],
        ['73 bytes', 'a'.repeat(73)],
        ['37 Hebrew letters (74 bytes)', 'א'.repeat(37)],
        ['not a string', 12345678],
      ])('rejects a password of %s', async (_name, password) => {
        const res = await register({ ...VALID, password });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field: 'password' })]);
      });

      it.each([
        ['8 bytes', 'a'.repeat(8)],
        ['72 bytes', 'a'.repeat(72)],
        ['36 Hebrew letters (72 bytes)', 'א'.repeat(36)],
        ['only spaces (not trimmed, no composition rules)', ' '.repeat(8)],
      ])('accepts a password of %s', async (_name, password) => {
        const res = await register({ ...VALID, password });

        expect(res.status).toBe(201);
      });

      it('never echoes the password in a validation error', async () => {
        const res = await register({ ...VALID, password: 'short' });

        expect(res.status).toBe(400);
        expect(res.text).not.toContain('short');
      });

      it('rejects a body that is not an object', async () => {
        const res = await register([VALID]);

        expect(res.status).toBe(400);
      });
    });

    describe('duplicates', () => {
      it('returns 409 for an email that is already registered, in any letter case', async () => {
        await register(VALID);

        const res = await register({ ...VALID, username: 'someone_else', email: 'FAN@example.com' });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ error: { code: 'CONFLICT', message: 'Email is already registered' } });
      });

      it('returns 409 for a username that is taken, in any letter case (D46)', async () => {
        await register(VALID);

        const res = await register({ ...VALID, username: 'MOVIE_FAN', email: 'other@example.com' });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({ error: { code: 'CONFLICT', message: 'Username is already taken' } });
      });

      it('creates exactly one user when the same registration arrives twice at the same time', async () => {
        const results = await Promise.all([register(VALID), register(VALID)]);

        expect(results.map((res) => res.status).sort()).toEqual([201, 409]);
        expect(await UserModel.countDocuments()).toBe(1);
      });
    });
  });

  describe('POST /auth/login', () => {
    const CREDENTIALS = { email: VALID.email, password: VALID.password };
    const INVALID_LOGIN = { error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } };

    const login = (body: unknown) => request(app).post('/auth/login').send(body as object);

    let userId: string;

    beforeEach(async () => {
      userId = (await register(VALID)).body.id;
    });

    it('returns 200 with only the access token (D45)', async () => {
      const res = await login(CREDENTIALS);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ accessToken: expect.any(String) });
    });

    it('signs a 1-hour HS256 token with the user id and role "user"', async () => {
      const { accessToken } = (await login(CREDENTIALS)).body;

      const payload = jwt.verify(accessToken, env.JWT_SECRET, { algorithms: ['HS256'] }) as JwtPayload;
      expect(payload.sub).toBe(userId);
      expect(payload.role).toBe('user');
      expect(payload.exp! - payload.iat!).toBe(3600);
    });

    it('gives role "admin" to an admin (created outside the API, D5)', async () => {
      await new UserRepository().create({
        username: 'the_admin',
        email: 'admin@example.com',
        passwordHash: await passwordHasher.hash('admin password'),
        role: 'admin',
      });

      const { accessToken } = (await login({ email: 'admin@example.com', password: 'admin password' })).body;

      expect((jwt.decode(accessToken) as JwtPayload).role).toBe('admin');
    });

    it('accepts the email in another letter case and with spaces around it', async () => {
      const res = await login({ ...CREDENTIALS, email: '  FAN@Example.com ' });

      expect(res.status).toBe(200);
    });

    it('gives a token that the authenticate middleware accepts', async () => {
      const { accessToken } = (await login(CREDENTIALS)).body;
      const probe = express();
      probe.get('/me', authenticate, (req, res) => {
        res.json(req.user);
      });
      probe.use(errorHandler);

      const res = await request(probe).get('/me').set('Authorization', `Bearer ${accessToken}`);

      expect(res.body).toEqual({ id: userId, role: 'user' });
    });

    describe('wrong credentials (SPEC 5.4: one generic message)', () => {
      it('returns 401 for a wrong password', async () => {
        const res = await login({ ...CREDENTIALS, password: 'wrong horse' });

        expect(res.status).toBe(401);
        expect(res.body).toEqual(INVALID_LOGIN);
      });

      it('returns the identical 401 for an unknown email', async () => {
        const res = await login({ ...CREDENTIALS, email: 'nobody@example.com' });

        expect(res.status).toBe(401);
        expect(res.body).toEqual(INVALID_LOGIN);
      });

      it('returns 401 for the right 72-byte password with extra characters after it (review 2, finding 1)', async () => {
        // bcrypt ignores everything after byte 72, so without a check this would log in.
        const password = 'p'.repeat(72);
        await register({ ...VALID, username: 'long_pass', email: 'long@example.com', password });

        const exact = await login({ email: 'long@example.com', password });
        const longer = await login({ email: 'long@example.com', password: `${password}EXTRA` });

        expect(exact.status).toBe(200);
        expect(longer.status).toBe(401);
        expect(longer.body).toEqual(INVALID_LOGIN);
      });

      it('does not trim the password', async () => {
        const res = await login({ ...CREDENTIALS, password: ` ${VALID.password} ` });

        expect(res.status).toBe(401);
      });

      it.each([
        ['a password shorter than the registration rule', 'short'],
        ['an email that is not an email', 'not-an-email'],
      ])('returns 401, not 400, for %s (plan 02, N4)', async (_name, value) => {
        const body = value === 'short' ? { ...CREDENTIALS, password: value } : { ...CREDENTIALS, email: value };

        const res = await login(body);

        expect(res.status).toBe(401);
        expect(res.body).toEqual(INVALID_LOGIN);
      });
    });

    describe('validation', () => {
      it.each(['email', 'password'])('requires %s', async (field) => {
        const body: Record<string, unknown> = { ...CREDENTIALS };
        delete body[field];

        const res = await login(body);

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      });

      it.each([
        ['an empty email', { email: '' }, 'email'],
        ['an empty password', { password: '' }, 'password'],
        ['a non-string password', { password: 12345678 }, 'password'],
        ['an email object (NoSQL operator)', { email: { $gt: '' } }, 'email'],
        ['a password object (NoSQL operator)', { password: { $ne: null } }, 'password'],
      ])('rejects %s', async (_name, change, field) => {
        const res = await login({ ...CREDENTIALS, ...change });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      });

      it('rejects an unknown field', async () => {
        const res = await login({ ...CREDENTIALS, role: 'admin' });

        expect(res.status).toBe(400);
        expect(res.body.error.details).toContainEqual({ field: 'role', message: 'Unknown field' });
      });
    });
  });
});
