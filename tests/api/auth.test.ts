import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { UserModel } from '../../src/models/user.model';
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
});
