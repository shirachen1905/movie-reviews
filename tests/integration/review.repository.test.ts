import type { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { ReviewModel } from '../../src/models/review.model';
import { UserModel } from '../../src/models/user.model';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import { ReviewRepository, type NewReview } from '../../src/repositories/review.repository';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const MOVIE_ID = 'a'.repeat(24);
const USER_ID = 'b'.repeat(24);
const ABSENT_ID = 'f'.repeat(24);

const NEW_REVIEW: NewReview = { movieId: MOVIE_ID, userId: USER_ID, rating: 4, text: 'Slow and beautiful.' };

const createUser = async (username: string): Promise<string> => {
  const user = await UserModel.create({ username, email: `${username}@example.com`, passwordHash: 'not-a-real-hash' });
  return user._id.toString();
};

describe('ReviewRepository', () => {
  let server: MongoMemoryServer | undefined;
  const repository = new ReviewRepository();

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    // Unique indexes are built in the background; wait for them so the duplicate tests are real.
    await ReviewModel.init();
    await UserModel.init();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await ReviewModel.deleteMany({});
    await UserModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('create', () => {
    it('stores the review and returns a plain record', async () => {
      const review = await repository.create(NEW_REVIEW);

      expect(review).toEqual({
        ...NEW_REVIEW,
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      });
    });

    it('throws DuplicateKeyError for a second review by the same user on the same movie', async () => {
      await repository.create(NEW_REVIEW);

      await expect(repository.create({ ...NEW_REVIEW, rating: 1 })).rejects.toBeInstanceOf(DuplicateKeyError);
      expect(await ReviewModel.countDocuments()).toBe(1);
    });

    it('allows the same user on another movie and another user on the same movie', async () => {
      await repository.create(NEW_REVIEW);

      await repository.create({ ...NEW_REVIEW, movieId: 'c'.repeat(24) });
      await repository.create({ ...NEW_REVIEW, userId: 'd'.repeat(24) });

      expect(await ReviewModel.countDocuments()).toBe(3);
    });
  });

  describe('findById', () => {
    it('returns the stored review', async () => {
      const created = await repository.create(NEW_REVIEW);

      expect(await repository.findById(created.id)).toEqual(created);
    });

    it('returns null for an id that does not exist', async () => {
      expect(await repository.findById(ABSENT_ID)).toBeNull();
    });
  });

  describe('delete', () => {
    it('removes the review and returns it', async () => {
      const created = await repository.create(NEW_REVIEW);

      expect(await repository.delete(created.id)).toEqual(created);
      expect(await ReviewModel.countDocuments()).toBe(0);
    });

    it('returns null when the review is already gone', async () => {
      const { id } = await repository.create(NEW_REVIEW);
      await repository.delete(id);

      expect(await repository.delete(id)).toBeNull();
    });
  });

  describe('findUsernames', () => {
    it('maps each user id to its username', async () => {
      const first = await createUser('Movie_Fan');
      const second = await createUser('critic');
      await createUser('not_asked_for');

      const usernames = await repository.findUsernames([first, second]);

      expect(usernames).toEqual(
        new Map([
          [first, 'Movie_Fan'],
          [second, 'critic'],
        ]),
      );
    });

    it('leaves out an id that has no user', async () => {
      const id = await createUser('critic');

      expect(await repository.findUsernames([id, ABSENT_ID])).toEqual(new Map([[id, 'critic']]));
    });

    it('returns an empty map for no ids', async () => {
      expect(await repository.findUsernames([])).toEqual(new Map());
    });
  });
});
