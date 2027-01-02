import type { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { NotFoundError } from '../../src/errors';
import { MovieModel } from '../../src/models/movie.model';
import { ReviewModel } from '../../src/models/review.model';
import { UserModel } from '../../src/models/user.model';
import { MovieRepository } from '../../src/repositories/movie.repository';
import { ReviewRepository } from '../../src/repositories/review.repository';
import { ReviewService } from '../../src/services/review.service';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const ABSENT_ID = 'f'.repeat(24);

describe('Review counters', () => {
  let server: MongoMemoryServer | undefined;
  const movies = new MovieRepository();
  const reviews = new ReviewRepository();

  const createMovie = () =>
    movies.create({
      title: 'Arrival',
      titleNormalized: 'arrival',
      releaseYear: 2016,
      genres: ['Drama'],
      director: 'Denis Villeneuve',
      cast: ['Amy Adams'],
      description: 'A linguist meets visitors.',
      createdBy: 'a'.repeat(24),
    });

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    await Promise.all([MovieModel.init(), ReviewModel.init(), UserModel.init()]);
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await Promise.all([MovieModel.deleteMany({}), ReviewModel.deleteMany({}), UserModel.deleteMany({})]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('MovieRepository.addToCounters', () => {
    it('adds and subtracts without changing updatedAt (D55)', async () => {
      const movie = await createMovie();

      expect(await movies.addToCounters(movie.id, { ratingSum: 5, reviewCount: 1 })).toBe(true);
      await movies.addToCounters(movie.id, { ratingSum: 2, reviewCount: 1 });
      await movies.addToCounters(movie.id, { ratingSum: -5, reviewCount: -1 });

      expect(await movies.findById(movie.id)).toEqual({ ...movie, ratingSum: 2, reviewCount: 1 });
    });

    it('does not lose additions that arrive at the same time', async () => {
      const { id } = await createMovie();

      await Promise.all(Array.from({ length: 20 }, () => movies.addToCounters(id, { ratingSum: 3, reviewCount: 1 })));

      expect(await movies.findById(id)).toMatchObject({ ratingSum: 60, reviewCount: 20 });
    });

    it('returns false for a movie that does not exist and creates nothing', async () => {
      expect(await movies.addToCounters(ABSENT_ID, { ratingSum: 5, reviewCount: 1 })).toBe(false);
      expect(await MovieModel.countDocuments()).toBe(0);
    });
  });

  it('keeps the counters right when one review is edited many times at once', async () => {
    const movie = await createMovie();
    const user = await UserModel.create({ username: 'critic', email: 'c@example.com', passwordHash: 'not-a-hash' });
    const userId = user._id.toString();
    const service = new ReviewService(reviews, movies);
    const { id } = await service.create(movie.id, userId, { rating: 3, text: 'Fine.' });
    const ratings = Array.from({ length: 20 }, (_, n) => (n % 5) + 1);

    await Promise.all(ratings.map((rating) => service.update(id, userId, { rating })));

    const stored = await reviews.findById(id);
    expect(await movies.findById(movie.id)).toMatchObject({ ratingSum: stored!.rating, reviewCount: 1 });
  });

  it('leaves no review when the movie is deleted between the check and the insert (D54)', async () => {
    const movie = await createMovie();
    const user = await UserModel.create({ username: 'critic', email: 'c@example.com', passwordHash: 'not-a-hash' });
    // The movie is found, and deleted right after: the exact order that a real race could produce.
    const service = new ReviewService(reviews, {
      findById: async (id: string) => {
        const found = await movies.findById(id);
        await movies.delete(id);
        return found;
      },
      addToCounters: movies.addToCounters.bind(movies),
    });

    await expect(service.create(movie.id, user._id.toString(), { rating: 4, text: 'Good.' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await ReviewModel.countDocuments()).toBe(0);
  });
});
