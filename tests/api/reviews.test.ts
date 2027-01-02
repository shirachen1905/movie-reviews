import type { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose, { Types } from 'mongoose';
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

const patchReview = (id: string, token: string, body: object) =>
  request(app).patch(`/reviews/${id}`).set('Authorization', token).send(body);

/** A movie with one review, and its author. */
const reviewedMovie = async () => {
  const movieId = await createMovie();
  const author = await createUser('Movie_Fan');
  const review = (await postReview(movieId, author.token)).body;
  return { movieId, author, review };
};

const deleteReview = (id: string, token: string) => request(app).delete(`/reviews/${id}`).set('Authorization', token);

const storedReviews = async (movieId: string) => (await listReviews(movieId)).body.data;

const counters = async (movieId: string) => {
  const movie = await MovieModel.findById(movieId).lean();
  return { ratingSum: movie?.ratingSum, reviewCount: movie?.reviewCount };
};

const NONE = { ratingSum: 0, reviewCount: 0 };

const listReviews = (movieId: string, query = '') => request(app).get(`/movies/${movieId}/reviews${query}`);

const idsOf = (body: { data: { id: string }[] }): string[] => body.data.map((review) => review.id);

/** Stores a review directly, so a test can choose its id and its time. */
const storeReview = async (movieId: string, userId: string, createdAt: Date, id = new Types.ObjectId()) => {
  await ReviewModel.collection.insertOne({
    _id: id,
    movie: new Types.ObjectId(movieId),
    user: new Types.ObjectId(userId),
    rating: 3,
    text: 'Fine.',
    createdAt,
    updatedAt: createdAt,
  });
  return id.toString();
};

const day = (n: number): Date => new Date(Date.UTC(2027, 0, n));

/** `count` reviews of one movie by different users, returned newest first. */
const storeReviews = async (movieId: string, count: number): Promise<string[]> => {
  const ids: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    const author = await createUser(`user_${n}`);
    ids.unshift(await storeReview(movieId, author.id, day(n)));
  }
  return ids;
};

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

  describe('GET /movies/:movieId/reviews', () => {
    it('returns the reviews without a token, with exactly the fields of the contract', async () => {
      const movieId = await createMovie();
      const author = await createUser('Movie_Fan');
      const created = (await postReview(movieId, author.token)).body;

      const res = await listReviews(movieId);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: [created], meta: { page: 1, limit: 10, total: 1, totalPages: 1 } });
    });

    it('returns only the reviews of this movie, newest first, each with its author', async () => {
      const movieId = await createMovie();
      const otherMovieId = await createMovie('Dune');
      const first = await createUser('first');
      const second = await createUser('second');
      const older = await storeReview(movieId, first.id, day(1));
      const newer = await storeReview(movieId, second.id, day(2));
      await storeReview(otherMovieId, first.id, day(3));

      const res = await listReviews(movieId);

      expect(idsOf(res.body)).toEqual([newer, older]);
      expect(res.body.data.map((review: { author: object }) => review.author)).toEqual([
        { id: second.id, username: 'second' },
        { id: first.id, username: 'first' },
      ]);
    });

    it('returns an empty page for a movie without reviews', async () => {
      const res = await listReviews(await createMovie());

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
    });

    it('splits the reviews into pages, 10 by default', async () => {
      const movieId = await createMovie();
      const ids = await storeReviews(movieId, 12);

      const first = (await listReviews(movieId)).body;
      const second = (await listReviews(movieId, '?page=2')).body;
      const after = (await listReviews(movieId, '?page=3')).body;

      expect(idsOf(first)).toEqual(ids.slice(0, 10));
      expect(first.meta).toEqual({ page: 1, limit: 10, total: 12, totalPages: 2 });
      expect(idsOf(second)).toEqual(ids.slice(10));
      expect(after).toEqual({ data: [], meta: { page: 3, limit: 10, total: 12, totalPages: 2 } });
    });

    it('accepts the largest limit', async () => {
      const res = await listReviews(await createMovie(), '?limit=100');

      expect(res.status).toBe(200);
      expect(res.body.meta.limit).toBe(100);
    });

    it('repeats and misses no review when several have the same createdAt', async () => {
      const movieId = await createMovie();
      const ids: string[] = [];
      for (let n = 1; n <= 7; n += 1) {
        const author = await createUser(`user_${n}`);
        ids.push(await storeReview(movieId, author.id, day(1)));
      }

      const pages = await Promise.all([1, 2, 3, 4].map((page) => listReviews(movieId, `?limit=2&page=${page}`)));

      // The id decides between equal times: the later id comes first.
      expect(pages.flatMap((res) => idsOf(res.body))).toEqual([...ids].reverse());
    });

    it('reads the usernames of a whole page with one query', async () => {
      const movieId = await createMovie();
      await storeReviews(movieId, 10);
      const userQueries: string[] = [];
      // Mongoose reports every command it sends to MongoDB.
      mongoose.set('debug', (collection: string, method: string) => {
        if (collection === 'users') {
          userQueries.push(method);
        }
      });

      const res = await listReviews(movieId);
      mongoose.set('debug', false);

      expect(res.body.data).toHaveLength(10);
      expect(userQueries).toEqual(['find']);
    });

    it.each([
      'page=0',
      'limit=0',
      'limit=101',
      'page=1.5',
      'page=abc',
      'page=1&page=2',
      'sort=rating',
      'order=asc',
      'foo=1',
    ])('returns 400 for ?%s (D56)', async (query) => {
      const res = await listReviews(await createMovie(), `?${query}`);

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 400 for a malformed movie id', async () => {
      const res = await listReviews('123');

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'movieId', message: 'Must be a valid id' }]);
    });

    it('returns 404 for a movie that does not exist', async () => {
      const res = await listReviews(ABSENT_ID);

      expect(res.status).toBe(404);
      expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Movie not found' });
    });
  });

  describe('PATCH /reviews/:id', () => {
    it('lets the author change the rating and the text', async () => {
      const { movieId, review } = await reviewedMovie();
      const token = `Bearer ${signAccessToken({ id: review.author.id, role: 'user' })}`;
      await new Promise((resolve) => setTimeout(resolve, 5));

      const res = await patchReview(review.id, token, { rating: 2, text: '  Changed my mind.  ' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ...review, rating: 2, text: 'Changed my mind.', updatedAt: expect.any(String) });
      expect(res.body.updatedAt > review.updatedAt).toBe(true);
      // The response is exactly what was stored.
      expect(await storedReviews(movieId)).toEqual([res.body]);
    });

    it.each([
      ['rating', 5],
      ['text', 'Only the text.'],
    ])('changes only the %s when only it is sent', async (field, value) => {
      const { author, review } = await reviewedMovie();

      const res = await patchReview(review.id, author.token, { [field]: value });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ...review, [field]: value, updatedAt: expect.any(String) });
    });

    it('moves the average by the difference, and leaves updatedAt of the movie (D55)', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const other = await createUser('fan');
      await postReview(movieId, other.token, { rating: 5, text: 'Great.' });
      const before = (await request(app).get(`/movies/${movieId}`)).body;

      await patchReview(review.id, author.token, { rating: 1 });

      expect(await counters(movieId)).toEqual({ ratingSum: 6, reviewCount: 2 });
      expect((await request(app).get(`/movies/${movieId}`)).body).toEqual({ ...before, averageRating: 3 });
    });

    it.each(['', 'Bearer not-a-token'])('returns 401 for the Authorization header "%s"', async (header) => {
      const { movieId, review } = await reviewedMovie();

      const res = await patchReview(review.id, header, { rating: 1 });

      expect(res.status).toBe(401);
      expect(await storedReviews(movieId)).toEqual([review]);
    });

    it.each(['user', 'admin'] as const)('returns 403 for another %s and changes nothing (D3)', async (role) => {
      const { movieId, review } = await reviewedMovie();
      const other = await createUser('other', role);

      const res = await patchReview(review.id, other.token, { rating: 1, text: 'Not mine.' });

      expect(res.status).toBe(403);
      expect(res.body.error).toEqual({ code: 'FORBIDDEN', message: 'Forbidden' });
      expect(await storedReviews(movieId)).toEqual([review]);
      expect(await counters(movieId)).toEqual({ ratingSum: 4, reviewCount: 1 });
    });

    it('lets an admin edit the review they wrote', async () => {
      const movieId = await createMovie();
      const admin = await createUser('boss', 'admin');
      const { id } = (await postReview(movieId, admin.token)).body;

      expect((await patchReview(id, admin.token, { rating: 1 })).status).toBe(200);
    });

    it('returns 401 and changes nothing when the user of the token no longer exists (D57)', async () => {
      const { movieId, author, review } = await reviewedMovie();
      await UserModel.deleteOne({ _id: author.id });

      const res = await patchReview(review.id, author.token, { rating: 1 });

      expect(res.status).toBe(401);
      expect((await storedReviews(movieId))[0]).toMatchObject({ rating: 4, updatedAt: review.updatedAt });
      expect(await counters(movieId)).toEqual({ ratingSum: 4, reviewCount: 1 });
    });

    // A missing field is fine here: every field of an edit is optional.
    it.each(INVALID_VALUES.filter(([, name]) => name !== 'missing'))('rejects %s: %s', async (field, _name, value) => {
      const { movieId, author, review } = await reviewedMovie();

      const res = await patchReview(review.id, author.token, { [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      expect(await storedReviews(movieId)).toEqual([review]);
    });

    it('rejects an empty body', async () => {
      const { author, review } = await reviewedMovie();

      const res = await patchReview(review.id, author.token, {});

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'body', message: 'At least one field is required' }]);
    });

    it.each(FORBIDDEN_FIELDS)('rejects the field %s (D31, D52)', async (field) => {
      const { author, review } = await reviewedMovie();

      const res = await patchReview(review.id, author.token, { rating: 1, [field]: ABSENT_ID });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field, message: 'Unknown field' }]);
    });

    it('returns 400 for a malformed id, and for an invalid body of a review that does not exist', async () => {
      const author = await createUser('critic');

      const malformed = await patchReview('123', author.token, { rating: 1 });
      const invalid = await patchReview(ABSENT_ID, author.token, { rating: 9 });

      expect(malformed.status).toBe(400);
      expect(malformed.body.error.details).toEqual([{ field: 'id', message: 'Must be a valid id' }]);
      expect(invalid.status).toBe(400);
    });

    it('returns 404 for a review that does not exist', async () => {
      const author = await createUser('critic');

      const res = await patchReview(ABSENT_ID, author.token, { rating: 1 });

      expect(res.status).toBe(404);
      expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Review not found' });
    });

    it('keeps the counters equal to the stored rating after simultaneous edits', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const ratings = [1, 5, 2, 5, 1, 3, 5, 2, 1, 5];

      const responses = await Promise.all(ratings.map((rating) => patchReview(review.id, author.token, { rating })));

      expect(responses.map((res) => res.status)).toEqual(ratings.map(() => 200));
      const [stored] = await storedReviews(movieId);
      expect(await counters(movieId)).toEqual({ ratingSum: stored.rating, reviewCount: 1 });
    });
  });

  describe('DELETE /reviews/:id', () => {
    it('lets the author delete: 204 without a body, and the review is gone', async () => {
      const { movieId, author, review } = await reviewedMovie();

      const res = await deleteReview(review.id, author.token);

      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(await storedReviews(movieId)).toEqual([]);
      expect(await counters(movieId)).toEqual(NONE);
    });

    it('lets an admin delete the review of another user (D3)', async () => {
      const { movieId, review } = await reviewedMovie();
      const admin = await createUser('boss', 'admin');

      expect((await deleteReview(review.id, admin.token)).status).toBe(204);
      expect(await storedReviews(movieId)).toEqual([]);
      expect(await counters(movieId)).toEqual(NONE);
    });

    it('returns 403 for another user and changes nothing', async () => {
      const { movieId, review } = await reviewedMovie();
      const other = await createUser('other');

      const res = await deleteReview(review.id, other.token);

      expect(res.status).toBe(403);
      expect(res.body.error).toEqual({ code: 'FORBIDDEN', message: 'Forbidden' });
      expect(await storedReviews(movieId)).toEqual([review]);
      expect(await counters(movieId)).toEqual({ ratingSum: 4, reviewCount: 1 });
    });

    it.each(['', 'Bearer not-a-token'])('returns 401 for the Authorization header "%s"', async (header) => {
      const { movieId, review } = await reviewedMovie();

      const res = await deleteReview(review.id, header);

      expect(res.status).toBe(401);
      expect(await storedReviews(movieId)).toEqual([review]);
    });

    // D57 covers only POST and PATCH: deleting returns no username, so the token is enough.
    it('trusts the token alone, also when its user no longer exists', async () => {
      const { author, review } = await reviewedMovie();
      await UserModel.deleteOne({ _id: author.id });

      expect((await deleteReview(review.id, author.token)).status).toBe(204);
    });

    it('takes only the deleted rating out of the average, and leaves updatedAt of the movie (D55)', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const other = await createUser('fan');
      await postReview(movieId, other.token, { rating: 1, text: 'Weak.' });
      const before = (await request(app).get(`/movies/${movieId}`)).body;

      await deleteReview(review.id, author.token);

      expect((await request(app).get(`/movies/${movieId}`)).body).toEqual({
        ...before,
        averageRating: 1,
        reviewCount: 1,
      });
    });

    it('lets the author write a new review afterwards', async () => {
      const { movieId, author, review } = await reviewedMovie();
      await deleteReview(review.id, author.token);

      expect((await postReview(movieId, author.token, { rating: 2, text: 'Again.' })).status).toBe(201);
      expect(await counters(movieId)).toEqual({ ratingSum: 2, reviewCount: 1 });
    });

    it('returns 400 for a malformed id', async () => {
      const author = await createUser('critic');

      const res = await deleteReview('123', author.token);

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'id', message: 'Must be a valid id' }]);
    });

    it('returns 404 for a review that does not exist, also for one already deleted', async () => {
      const { author, review } = await reviewedMovie();
      await deleteReview(review.id, author.token);

      for (const id of [ABSENT_ID, review.id]) {
        const res = await deleteReview(id, author.token);

        expect(res.status).toBe(404);
        expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Review not found' });
      }
    });

    it('subtracts only once when the author and an admin delete at the same time', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const admin = await createUser('boss', 'admin');
      // A second review stays, so a double subtraction would show in the counters.
      const other = await createUser('fan');
      await postReview(movieId, other.token, { rating: 5, text: 'Great.' });

      const responses = await Promise.all([
        deleteReview(review.id, author.token),
        deleteReview(review.id, admin.token),
      ]);

      expect(responses.map((res) => res.status).sort()).toEqual([204, 404]);
      expect(await counters(movieId)).toEqual({ ratingSum: 5, reviewCount: 1 });
    });

    it('keeps the counters right when an edit and a delete arrive at the same time', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const other = await createUser('fan');
      await postReview(movieId, other.token, { rating: 5, text: 'Great.' });

      const [edited, deleted] = await Promise.all([
        patchReview(review.id, author.token, { rating: 1 }),
        deleteReview(review.id, author.token),
      ]);

      expect(deleted.status).toBe(204);
      // 200 when the edit came first, 404 when the delete did.
      expect([200, 404]).toContain(edited.status);
      expect(await counters(movieId)).toEqual({ ratingSum: 5, reviewCount: 1 });
    });
  });

  describe('DELETE /movies/:id (D11)', () => {
    const deleteMovie = (movieId: string, token: string) =>
      request(app).delete(`/movies/${movieId}`).set('Authorization', token);

    it('also deletes the reviews of that movie, and no others', async () => {
      const { movieId, author, review } = await reviewedMovie();
      const admin = await createUser('boss', 'admin');
      const otherMovieId = await createMovie('Dune');
      await postReview(otherMovieId, author.token);

      expect((await deleteMovie(movieId, admin.token)).status).toBe(204);

      expect(await ReviewModel.countDocuments({ movie: movieId })).toBe(0);
      expect(await ReviewModel.countDocuments({ movie: otherMovieId })).toBe(1);
      expect((await patchReview(review.id, author.token, { rating: 1 })).status).toBe(404);
    });

    it('returns 404 for a movie that does not exist and deletes no reviews', async () => {
      const admin = await createUser('boss', 'admin');
      // A review without a movie, which only a crash could leave behind.
      await storeReview(ABSENT_ID, admin.id, day(1));

      expect((await deleteMovie(ABSENT_ID, admin.token)).status).toBe(404);
      expect(await ReviewModel.countDocuments()).toBe(1);
    });

    it('keeps the reviews when the caller is not an admin', async () => {
      const { movieId, author } = await reviewedMovie();

      expect((await deleteMovie(movieId, author.token)).status).toBe(403);
      expect(await ReviewModel.countDocuments()).toBe(1);
    });
  });
});
