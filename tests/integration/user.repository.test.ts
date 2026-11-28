import type { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { UserModel } from '../../src/models/user.model';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import { UserRepository } from '../../src/repositories/user.repository';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const NEW_USER = { username: 'Movie_Fan', email: 'fan@example.com', passwordHash: '$2b$10$fakehashfakehashfakehash' };

describe('UserRepository', () => {
  let server: MongoMemoryServer | undefined;
  const repository = new UserRepository();

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    // Unique indexes are built in the background; wait for them so the duplicate tests are real.
    await UserModel.init();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('create', () => {
    it('stores the user and returns a plain record with a string id and timestamps', async () => {
      const user = await repository.create(NEW_USER);

      expect(user).toEqual({
        id: expect.any(String),
        username: 'Movie_Fan',
        email: 'fan@example.com',
        passwordHash: NEW_USER.passwordHash,
        role: 'user',
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      });
      expect(await UserModel.countDocuments()).toBe(1);
    });

    it('stores the given role', async () => {
      const user = await repository.create({ ...NEW_USER, role: 'admin' });

      expect(user.role).toBe('admin');
    });

    it('stores the email in lowercase (safety net under the API validation)', async () => {
      const user = await repository.create({ ...NEW_USER, email: 'Fan@Example.COM' });

      expect(user.email).toBe('fan@example.com');
    });

    it('keeps the username as entered', async () => {
      const user = await repository.create(NEW_USER);

      expect(user.username).toBe('Movie_Fan');
    });

    it('throws DuplicateKeyError("email") for an email that exists', async () => {
      await repository.create(NEW_USER);

      const attempt = repository.create({ ...NEW_USER, username: 'someone_else' });

      await expect(attempt).rejects.toBeInstanceOf(DuplicateKeyError);
      await expect(attempt).rejects.toMatchObject({ field: 'email' });
    });

    it('throws DuplicateKeyError("username") for a username that exists', async () => {
      await repository.create(NEW_USER);

      const attempt = repository.create({ ...NEW_USER, email: 'other@example.com' });

      await expect(attempt).rejects.toMatchObject({ field: 'username' });
    });

    it('treats a username in another letter case as the same username (SPEC D46)', async () => {
      await repository.create(NEW_USER);

      const attempt = repository.create({ ...NEW_USER, username: 'movie_FAN', email: 'other@example.com' });

      await expect(attempt).rejects.toMatchObject({ field: 'username' });
      expect(await UserModel.countDocuments()).toBe(1);
    });
  });

  describe('findByEmail', () => {
    it('returns the user record', async () => {
      const created = await repository.create(NEW_USER);

      await expect(repository.findByEmail('fan@example.com')).resolves.toEqual(created);
    });

    it('returns null when no user has the email', async () => {
      await expect(repository.findByEmail('nobody@example.com')).resolves.toBeNull();
    });
  });

  describe('findByUsername', () => {
    it('returns the user record, ignoring letter case', async () => {
      const created = await repository.create(NEW_USER);

      await expect(repository.findByUsername('movie_fan')).resolves.toEqual(created);
      await expect(repository.findByUsername('MOVIE_FAN')).resolves.toEqual(created);
    });

    it('returns null when no user has the username', async () => {
      await expect(repository.findByUsername('nobody')).resolves.toBeNull();
    });
  });
});
