import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { MovieModel } from '../../src/models/movie.model';
import { ReviewModel } from '../../src/models/review.model';
import { UserModel } from '../../src/models/user.model';
import type { Role } from '../../src/types/auth';
import { signAccessToken } from '../../src/utils/token';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const app = createApp();

const ABSENT_ID = 'f'.repeat(24);
const VALID = { rating: 4, text: 'Slow and beautiful.' };

/** A caller of POST must exist in the database (D57), so every token belongs to a stored user. */
const createUser = async (username: string, role: Role = 'user') => {
  const user = await UserModel.create({
    username,
    email: `${username}@example.com`,
    passwordHash: 'not-a-real-hash',
    role,
  });
  const id = user._id.toString();
  return { id, username, token: `Bearer ${signAccessToken({ id, role })}` };
};

const createMovie = async (title = 'Arrival'): Promise<string> => {
  const movie = await MovieModel.create({
    title,
    titleNormalized: title.toLowerCase(),
    releaseYear: 2016,
    genres: ['Drama'],
    director: 'Denis Villeneuve',
    cast: ['Amy Adams'],
    description: 'A linguist meets visitors.',
    createdBy: 'a'.repeat(24),
  });
  return movie._id.toString();
};

const postReview = (movieId: string, token: string, body: object = VALID) =>
  request(app).post(`/movies/${movieId}/reviews`).set('Authorization', token).send(body);

const counters = async (movieId: string) => {
  const movie = await MovieModel.findById(movieId).lean();
  return { ratingSum: movie?.ratingSum, reviewCount: movie?.reviewCount };
};

const NONE = { ratingSum: 0, reviewCount: 0 };

const INVALID_VALUES: [string, string, unknown][] = [
  ['rating', 'missing', undefined],
  ['rating', 'below 1', 0],
  ['rating', 'above 5', 6],
  ['rating', 'not a whole number', 4.5],
  ['rating', 'a string', '5'],
  ['rating', 'null', null],
  ['text', 'missing', undefined],
  ['text', 'empty', ''],
  ['text', 'spaces only', '   '],
  ['text', 'over 2000 characters', 'a'.repeat(2001)],
  ['text', 'not a string', 5],
];

const FORBIDDEN_FIELDS = ['id', 'movie', 'movieId', 'user', 'author', 'createdAt', 'updatedAt'];

describe('Reviews API', () => {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    // Unique indexes are built in the background; wait for them so the duplicate tests are real.
    await Promise.all([MovieModel.init(), ReviewModel.init(), UserModel.init()]);
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await Promise.all([MovieModel.deleteMany({}), ReviewModel.deleteMany({}), UserModel.deleteMany({})]);
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('POST /movies/:movieId/reviews', () => {
    it('returns 201 with exactly the fields of the contract (D51)', async () => {
      const movieId = await createMovie();
      const author = await createUser('Movie_Fan');

      const res = await postReview(movieId, author.token);

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        movieId,
        author: { id: author.id, username: 'Movie_Fan' },
        rating: 4,
        text: 'Slow and beautiful.',
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(await ReviewModel.countDocuments({ movie: movieId, user: author.id })).toBe(1);
    });

    it('lets an admin write a review (D16)', async () => {
      const movieId = await createMovie();
      const admin = await createUser('boss', 'admin');

      expect((await postReview(movieId, admin.token)).status).toBe(201);
    });

    it('trims the text', async () => {
      const movieId = await createMovie();
      const author = await createUser('critic');

      const res = await postReview(movieId, author.token, { rating: 4, text: '  Good.  ' });

      expect(res.body.text).toBe('Good.');
    });

    it.each([
      ['rating', 1],
      ['rating', 5],
      ['text', 'a'.repeat(2000)],
    ])('accepts %s at its limit', async (field, value) => {
      const movieId = await createMovie();
      const author = await createUser('critic');

      const res = await postReview(movieId, author.token, { ...VALID, [field]: value });

      expect(res.status).toBe(201);
      expect(res.body[field]).toEqual(value);
    });

    it.each(['', 'Bearer not-a-token'])('returns 401 for the Authorization header "%s"', async (header) => {
      const movieId = await createMovie();

      const res = await postReview(movieId, header);

      expect(res.status).toBe(401);
      expect(await ReviewModel.countDocuments()).toBe(0);
    });

    it('returns 401 and saves nothing when the user of the token no longer exists (D57)', async () => {
      const movieId = await createMovie();
      const gone = await createUser('gone');
      await UserModel.deleteOne({ _id: gone.id });

      const res = await postReview(movieId, gone.token);

      expect(res.status).toBe(401);
      expect(res.body.error).toEqual({ code: 'UNAUTHORIZED', message: 'Authentication required' });
      expect(await ReviewModel.countDocuments()).toBe(0);
      expect(await counters(movieId)).toEqual(NONE);
    });

    it('checks the user before the movie', async () => {
      const gone = await createUser('gone');
      await UserModel.deleteOne({ _id: gone.id });

      expect((await postReview(ABSENT_ID, gone.token)).status).toBe(401);
    });

    it.each(INVALID_VALUES)('rejects %s: %s', async (field, _name, value) => {
      const movieId = await createMovie();
      const author = await createUser('critic');

      const res = await postReview(movieId, author.token, { ...VALID, [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      expect(await ReviewModel.countDocuments()).toBe(0);
    });

    it.each(FORBIDDEN_FIELDS)('rejects the field %s (D31)', async (field) => {
      const movieId = await createMovie();
      const author = await createUser('critic');

      const res = await postReview(movieId, author.token, { ...VALID, [field]: ABSENT_ID });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field, message: 'Unknown field' }]);
    });

    it('returns 400 for a malformed movie id', async () => {
      const author = await createUser('critic');

      const res = await postReview('123', author.token);

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'movieId', message: 'Must be a valid id' }]);
    });

    it('returns 404 for a movie that does not exist', async () => {
      const author = await createUser('critic');

      const res = await postReview(ABSENT_ID, author.token);

      expect(res.status).toBe(404);
      expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Movie not found' });
      expect(await ReviewModel.countDocuments()).toBe(0);
    });

    it('returns 409 for a second review of the same movie and changes nothing', async () => {
      const movieId = await createMovie();
      const author = await createUser('critic');
      await postReview(movieId, author.token);

      const res = await postReview(movieId, author.token, { rating: 1, text: 'Again.' });

      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({ code: 'CONFLICT', message: 'You have already reviewed this movie' });
      expect(await counters(movieId)).toEqual({ ratingSum: 4, reviewCount: 1 });
    });

    it('allows the same user on another movie and another user on the same movie', async () => {
      const movieId = await createMovie();
      const otherMovieId = await createMovie('Dune');
      const author = await createUser('critic');
      const other = await createUser('fan');
      await postReview(movieId, author.token);

      expect((await postReview(otherMovieId, author.token)).status).toBe(201);
      expect((await postReview(movieId, other.token)).status).toBe(201);
    });

    it('updates the average and the number of reviews, not updatedAt of the movie (D55)', async () => {
      const movieId = await createMovie();
      const before = (await request(app).get(`/movies/${movieId}`)).body;
      const first = await createUser('critic');
      const second = await createUser('fan');

      await postReview(movieId, first.token, { rating: 5, text: 'Great.' });
      await postReview(movieId, second.token, { rating: 2, text: 'Weak.' });

      const after = (await request(app).get(`/movies/${movieId}`)).body;
      expect(after).toEqual({ ...before, averageRating: 3.5, reviewCount: 2 });
    });

    it('counts only one of two simultaneous reviews by the same user', async () => {
      const movieId = await createMovie();
      const author = await createUser('critic');

      const responses = await Promise.all([postReview(movieId, author.token), postReview(movieId, author.token)]);

      expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await counters(movieId)).toEqual({ ratingSum: 4, reviewCount: 1 });
    });
  });
});
