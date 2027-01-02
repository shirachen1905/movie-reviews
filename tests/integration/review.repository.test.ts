import type { MongoMemoryServer } from 'mongodb-memory-server';
import { Types } from 'mongoose';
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

  describe('listByMovie', () => {
    it('returns one page of the movie reviews and the number of all of them', async () => {
      await repository.create(NEW_REVIEW);
      await repository.create({ ...NEW_REVIEW, userId: 'd'.repeat(24) });
      await repository.create({ ...NEW_REVIEW, movieId: 'c'.repeat(24) });

      const { reviews, total } = await repository.listByMovie(MOVIE_ID, { page: 1, limit: 1 });

      expect(total).toBe(2);
      expect(reviews).toHaveLength(1);
      expect(reviews[0].movieId).toBe(MOVIE_ID);
    });

    it('orders equal createdAt values by id, also without the help of an index', async () => {
      // Without indexes the order can only come from the sort of the query.
      await ReviewModel.collection.dropIndexes();
      try {
        const createdAt = new Date('2027-01-01T00:00:00Z');
        // Inserted out of order on purpose.
        const ids = ['3', '7', '1', '5', '2', '6', '4'].map((digit) => digit.repeat(24));
        for (const [position, id] of ids.entries()) {
          await ReviewModel.collection.insertOne({
            _id: new Types.ObjectId(id),
            movie: new Types.ObjectId(MOVIE_ID),
            user: new Types.ObjectId(String(position).repeat(24)),
            rating: 3,
            text: 'Fine.',
            createdAt,
            updatedAt: createdAt,
          });
        }

        const pages = await Promise.all([1, 2, 3, 4].map((page) => repository.listByMovie(MOVIE_ID, { page, limit: 2 })));

        expect(pages.flatMap((result) => result.reviews.map((review) => review.id[0]))).toEqual(
          ['7', '6', '5', '4', '3', '2', '1'],
        );
      } finally {
        // Also when the test fails: the other tests need the unique index.
        await ReviewModel.createIndexes();
      }
    });
  });

  describe('update', () => {
    it('returns the replaced rating and exactly what is now stored', async () => {
      const created = await repository.create(NEW_REVIEW);
      await new Promise((resolve) => setTimeout(resolve, 5));

      const result = await repository.update(created.id, { rating: 2 });

      expect(result).toEqual({ previousRating: 4, review: { ...created, rating: 2, updatedAt: expect.any(Date) } });
      expect(result?.review.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
      expect(await repository.findById(created.id)).toEqual(result?.review);
    });

    it('gives each of several simultaneous edits the rating that it really replaced', async () => {
      const { id } = await repository.create(NEW_REVIEW);
      const ratings = [1, 5, 2, 5, 3];

      const results = await Promise.all(ratings.map((rating) => repository.update(id, { rating })));

      // The differences add up to the whole change only if no two edits saw the same old rating.
      const total = results.reduce((sum, result) => sum + (result!.review.rating - result!.previousRating), 0);
      expect(total).toBe((await repository.findById(id))!.rating - NEW_REVIEW.rating);
    });

    it('returns null for an id that does not exist and creates nothing', async () => {
      expect(await repository.update(ABSENT_ID, { rating: 2 })).toBeNull();
      expect(await ReviewModel.countDocuments()).toBe(0);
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

  describe('deleteByMovie', () => {
    it('removes all reviews of the movie and no others', async () => {
      await repository.create(NEW_REVIEW);
      await repository.create({ ...NEW_REVIEW, userId: 'd'.repeat(24) });
      const other = await repository.create({ ...NEW_REVIEW, movieId: 'c'.repeat(24) });

      await repository.deleteByMovie(MOVIE_ID);

      expect((await ReviewModel.find()).map((review) => review._id.toString())).toEqual([other.id]);
    });

    it('does nothing for a movie without reviews', async () => {
      await expect(repository.deleteByMovie(ABSENT_ID)).resolves.toBeUndefined();
    });
  });

  describe('totalsForMovie', () => {
    it('adds up the ratings and counts the reviews of this movie only', async () => {
      await repository.create(NEW_REVIEW);
      await repository.create({ ...NEW_REVIEW, userId: 'd'.repeat(24), rating: 5 });
      await repository.create({ ...NEW_REVIEW, movieId: 'c'.repeat(24), rating: 1 });

      expect(await repository.totalsForMovie(MOVIE_ID)).toEqual({ ratingSum: 9, reviewCount: 2 });
    });

    it('gives 0 and 0 for a movie without reviews', async () => {
      expect(await repository.totalsForMovie(ABSENT_ID)).toEqual({ ratingSum: 0, reviewCount: 0 });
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
