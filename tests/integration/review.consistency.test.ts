import type { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { NotFoundError } from '../../src/errors';
import { MovieModel } from '../../src/models/movie.model';
import { ReviewModel } from '../../src/models/review.model';
import { UserModel } from '../../src/models/user.model';
import { MovieRepository } from '../../src/repositories/movie.repository';
import { ReviewRepository } from '../../src/repositories/review.repository';
import { MovieService } from '../../src/services/movie.service';
import { ReviewService } from '../../src/services/review.service';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const ABSENT_ID = 'f'.repeat(24);

describe('Review counters', () => {
  let server: MongoMemoryServer | undefined;
  const movies = new MovieRepository();
  const reviews = new ReviewRepository();

  const createMovie = (title = 'Arrival') =>
    movies.create({
      title,
      titleNormalized: title.toLowerCase(),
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

  /** A movie with two reviews. The second one stays, so a wrong subtraction shows in the counters. */
  const twoReviews = async () => {
    const movie = await createMovie();
    const service = new ReviewService(reviews, movies);
    const write = async (username: string, rating: number) => {
      const user = await UserModel.create({ username, email: `${username}@example.com`, passwordHash: 'not-a-hash' });
      const userId = user._id.toString();
      const { id } = await service.create(movie.id, userId, { rating, text: 'Fine.' });
      return { id, author: { id: userId, role: 'user' as const } };
    };
    const first = await write('critic', 2);
    await write('fan', 5);
    return { movie, service, ...first };
  };

  it('subtracts only once for two simultaneous deletes', async () => {
    const { movie, service, id, author } = await twoReviews();

    const results = await Promise.allSettled([service.delete(id, author), service.delete(id, author)]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await movies.findById(movie.id)).toMatchObject({ ratingSum: 5, reviewCount: 1 });
  });

  it('keeps the counters right when an edit and a delete run together', async () => {
    const { movie, service, id, author } = await twoReviews();

    await Promise.allSettled([service.update(id, author.id, { rating: 4 }), service.delete(id, author)]);

    expect(await movies.findById(movie.id)).toMatchObject({ ratingSum: 5, reviewCount: 1 });
  });

  it('subtracts the new rating when an edit lands between the check and the delete (D53)', async () => {
    const { movie, service, id, author } = await twoReviews();
    // The exact order a race could produce: read the review, then an edit, then the delete.
    const deleting = new ReviewService(
      {
        create: reviews.create.bind(reviews),
        update: reviews.update.bind(reviews),
        delete: reviews.delete.bind(reviews),
        totalsForMovie: reviews.totalsForMovie.bind(reviews),
        listByMovie: reviews.listByMovie.bind(reviews),
        findUsernames: reviews.findUsernames.bind(reviews),
        findById: async (reviewId: string) => {
          const found = await reviews.findById(reviewId);
          await service.update(reviewId, author.id, { rating: 4 });
          return found;
        },
      },
      movies,
    );

    await deleting.delete(id, author);

    expect(await movies.findById(movie.id)).toMatchObject({ ratingSum: 5, reviewCount: 1 });
  });

  const createUser = async (username: string): Promise<string> => {
    const user = await UserModel.create({ username, email: `${username}@example.com`, passwordHash: 'not-a-hash' });
    return user._id.toString();
  };

  /** A movie that already has one review, and the two real services. */
  const reviewedMovie = async () => {
    const movie = await createMovie();
    const service = new ReviewService(reviews, movies);
    await service.create(movie.id, await createUser('early'), { rating: 5, text: 'Great.' });
    return { movie, service, movieService: new MovieService(movies, reviews) };
  };

  it('leaves no review when the movie is deleted between the insert and the counters (D54)', async () => {
    const { movie, movieService } = await reviewedMovie();
    const userId = await createUser('late');
    // Forced order: the review is inserted, then the whole movie is deleted, then the counters.
    const service = new ReviewService(reviews, {
      findById: movies.findById.bind(movies),
      setCounters: movies.setCounters.bind(movies),
      addToCounters: async (movieId, delta) => {
        expect(await ReviewModel.countDocuments()).toBe(2);
        await movieService.delete(movieId);
        return movies.addToCounters(movieId, delta);
      },
    });

    await expect(service.create(movie.id, userId, { rating: 4, text: 'Good.' })).rejects.toBeInstanceOf(NotFoundError);
    expect(await ReviewModel.countDocuments()).toBe(0);
  });

  it('leaves no review when one is written while the movie is being deleted (D54)', async () => {
    const { movie, service } = await reviewedMovie();
    const userId = await createUser('late');
    let late: PromiseSettledResult<unknown> | undefined;
    // Right after the reviews are removed, someone tries to write a new one.
    const movieService = new MovieService(movies, {
      deleteByMovie: async (movieId: string) => {
        await reviews.deleteByMovie(movieId);
        [late] = await Promise.allSettled([service.create(movieId, userId, { rating: 4, text: 'Good.' })]);
      },
    });

    await movieService.delete(movie.id);

    expect(late?.status).toBe('rejected');
    expect(await ReviewModel.countDocuments()).toBe(0);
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
      setCounters: movies.setCounters.bind(movies),
    });

    await expect(service.create(movie.id, user._id.toString(), { rating: 4, text: 'Good.' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    expect(await ReviewModel.countDocuments()).toBe(0);
  });

  /** The stored counters must equal what the reviews add up to, and also the expected numbers. */
  const expectCounters = async (movieId: string, ratingSum: number, reviewCount: number) => {
    const movie = await movies.findById(movieId);
    const stored = { ratingSum: movie!.ratingSum, reviewCount: movie!.reviewCount };

    expect(stored).toEqual(await reviews.totalsForMovie(movieId));
    expect(stored).toEqual({ ratingSum, reviewCount });
  };

  const author = async (username: string) => ({ id: await createUser(username), role: 'user' as const });

  it('keeps the counters equal to the recomputed values through creates, edits and deletes', async () => {
    const { id: movieId } = await createMovie();
    const service = new ReviewService(reviews, movies);
    const [ann, ben, cat] = [await author('ann'), await author('ben'), await author('cat')];

    const first = await service.create(movieId, ann.id, { rating: 5, text: 'Great.' });
    await expectCounters(movieId, 5, 1);
    const second = await service.create(movieId, ben.id, { rating: 2, text: 'Weak.' });
    await expectCounters(movieId, 7, 2);
    await service.update(first.id, ann.id, { rating: 3 });
    await expectCounters(movieId, 5, 2);
    await service.create(movieId, cat.id, { rating: 4, text: 'Good.' });
    await expectCounters(movieId, 9, 3);
    await service.delete(second.id, ben);
    await expectCounters(movieId, 7, 2);
    await service.update(first.id, ann.id, { text: 'Only the text.' });
    await expectCounters(movieId, 7, 2);
    await service.create(movieId, ben.id, { rating: 1, text: 'Again.' });
    await expectCounters(movieId, 8, 3);
    await service.delete(first.id, ann);
    await expectCounters(movieId, 5, 2);
  });

  it('leaves the counters of other movies right after a cascade delete', async () => {
    const service = new ReviewService(reviews, movies);
    const movieService = new MovieService(movies, reviews);
    const { id: removed } = await createMovie('Arrival');
    const { id: kept } = await createMovie('Dune');
    const [ann, ben] = [await author('ann'), await author('ben')];
    await service.create(removed, ann.id, { rating: 1, text: 'No.' });
    await service.create(kept, ann.id, { rating: 4, text: 'Good.' });
    await service.create(kept, ben.id, { rating: 5, text: 'Great.' });

    await movieService.delete(removed);

    await expectCounters(kept, 9, 2);
    expect(await reviews.totalsForMovie(removed)).toEqual({ ratingSum: 0, reviewCount: 0 });
  });

  it('counts only one of two simultaneous creates by the same user', async () => {
    const { id: movieId } = await createMovie();
    const service = new ReviewService(reviews, movies);
    const ann = await author('ann');
    const write = () => service.create(movieId, ann.id, { rating: 4, text: 'Good.' });

    const results = await Promise.allSettled([write(), write()]);

    expect(results.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    await expectCounters(movieId, 4, 1);
  });

  describe('recompute', () => {
    /** A movie with two real reviews (4 and 5) whose counters were then damaged. */
    const damaged = async () => {
      const { id } = await createMovie();
      const service = new ReviewService(reviews, movies);
      await service.create(id, (await author('ann')).id, { rating: 4, text: 'Good.' });
      await service.create(id, (await author('ben')).id, { rating: 5, text: 'Great.' });
      await MovieModel.updateOne({ _id: id }, { ratingSum: 99, reviewCount: 7 }, { timestamps: false });
      return { id, service, movie: (await movies.findById(id))! };
    };

    it('repairs wrong counters without changing updatedAt (D55)', async () => {
      const { id, service, movie } = await damaged();
      await new Promise((resolve) => setTimeout(resolve, 5));

      await service.recompute(id);

      expect(await movies.findById(id)).toEqual({ ...movie, ratingSum: 9, reviewCount: 2 });
    });

    it('stores 0 and 0 for a movie without reviews', async () => {
      const { id, service } = await damaged();
      await ReviewModel.deleteMany({});

      await service.recompute(id);

      await expectCounters(id, 0, 0);
    });

    it('throws NotFoundError for a movie that does not exist and creates nothing', async () => {
      const service = new ReviewService(reviews, movies);

      await expect(service.recompute(ABSENT_ID)).rejects.toBeInstanceOf(NotFoundError);
      expect(await MovieModel.countDocuments()).toBe(0);
    });
  });
});
