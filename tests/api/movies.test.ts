import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { MovieModel } from '../../src/models/movie.model';
import { signAccessToken } from '../../src/utils/token';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const app = createApp();

const ADMIN_ID = 'a'.repeat(24);
const ABSENT_ID = 'f'.repeat(24);
// There is no API that creates an admin (D5), so the tests sign the tokens directly.
const ADMIN = `Bearer ${signAccessToken({ id: ADMIN_ID, role: 'admin' })}`;
const USER = `Bearer ${signAccessToken({ id: 'b'.repeat(24), role: 'user' })}`;

const VALID = {
  title: 'Arrival',
  releaseYear: 2016,
  genres: ['Drama', 'Sci-Fi'],
  director: 'Denis Villeneuve',
  cast: ['Amy Adams', 'Jeremy Renner'],
  description: 'A linguist meets visitors.',
};

const MAX_YEAR = new Date().getFullYear() + 5;

const createMovie = (body: object = VALID) => request(app).post('/movies').set('Authorization', ADMIN).send(body);
const patchMovie = (id: string, body: object) =>
  request(app).patch(`/movies/${id}`).set('Authorization', ADMIN).send(body);
const deleteMovie = (id: string) => request(app).delete(`/movies/${id}`).set('Authorization', ADMIN);

const names = (count: number): string[] => Array.from({ length: count }, (_, i) => `Actor ${i}`);

/** Every rule is checked on create and on edit: a sent value must always be valid (SPEC 5.5). */
const INVALID_VALUES: [string, string, unknown][] = [
  ['title', 'empty', ''],
  ['title', 'spaces only', '   '],
  ['title', 'over 200 characters', 'a'.repeat(201)],
  ['title', 'not a string', 5],
  ['title', 'null', null],
  ['releaseYear', 'before 1888', 1887],
  ['releaseYear', 'more than 5 years ahead', MAX_YEAR + 1],
  ['releaseYear', 'not an integer', 2016.5],
  ['releaseYear', 'a string', '2016'],
  ['genres', 'empty', []],
  ['genres', 'not an array', 'Drama'],
  ['genres', 'duplicated', ['Drama', 'Drama']],
  ['director', 'spaces only', '  '],
  ['director', 'over 100 characters', 'a'.repeat(101)],
  ['cast', 'empty', []],
  ['cast', 'over 50 names', names(51)],
  ['cast', 'duplicated in another letter case', ['Amy Adams', 'AMY adams']],
  ['cast', 'duplicated with extra spaces', ['Amy Adams', ' Amy   Adams ']],
  ['description', 'spaces only', '  '],
  ['description', 'over 2000 characters', 'a'.repeat(2001)],
];

const BOUNDARY_VALUES: [string, unknown][] = [
  ['title', 'a'.repeat(200)],
  ['releaseYear', 1888],
  ['releaseYear', MAX_YEAR],
  ['director', 'a'.repeat(100)],
  ['cast', names(50)],
  ['description', 'a'.repeat(2000)],
];

const FORBIDDEN_FIELDS = [
  'id',
  'titleNormalized',
  'ratingSum',
  'reviewCount',
  'averageRating',
  'createdBy',
  'createdAt',
  'updatedAt',
];

describe('movies API', () => {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    await MovieModel.init();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await MovieModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('permissions (SPEC 3)', () => {
    it.each([
      ['no token', undefined, 401, 'UNAUTHORIZED'],
      ['a user token', USER, 403, 'FORBIDDEN'],
    ])('with %s, creating, editing and deleting are refused and change nothing', async (_name, token, status, code) => {
      const { id } = (await createMovie()).body;
      const before = await MovieModel.find().lean();
      const headers: Record<string, string> = token ? { Authorization: token } : {};

      const responses = [
        await request(app).post('/movies').set(headers).send({ ...VALID, title: 'Other' }),
        await request(app).patch(`/movies/${id}`).set(headers).send({ title: 'Other' }),
        await request(app).delete(`/movies/${id}`).set(headers),
      ];

      expect(responses.map((res) => res.status)).toEqual([status, status, status]);
      expect(responses.map((res) => res.body.error.code)).toEqual([code, code, code]);
      expect(await MovieModel.find().lean()).toEqual(before);
    });

    it('refuses before validating, so the rules are not shown to a caller without permission', async () => {
      const res = await request(app).post('/movies').send({});

      expect(res.status).toBe(401);
      expect(res.body.error.details).toBeUndefined();
    });
  });

  describe('POST /movies', () => {
    it('creates a movie and returns 201 with the public fields only', async () => {
      const res = await createMovie();

      expect(res.status).toBe(201);
      expect(res.body).toEqual({
        ...VALID,
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        averageRating: null,
        reviewCount: 0,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
    });

    it('stores the id of the admin who created it (D9)', async () => {
      const res = await createMovie();

      const stored = await MovieModel.findById(res.body.id).lean();
      expect(String(stored?.createdBy)).toBe(ADMIN_ID);
    });

    it('trims texts and cleans names, keeping the letter case', async () => {
      const res = await createMovie({
        ...VALID,
        title: '  Arrival ',
        director: ' Denis   Villeneuve ',
        cast: ['  Amy  Adams'],
        description: ' Text ',
      });

      expect(res.body).toMatchObject({
        title: 'Arrival',
        director: 'Denis Villeneuve',
        cast: ['Amy Adams'],
        description: 'Text',
      });
    });

    it.each(Object.keys(VALID))('requires %s', async (field) => {
      const body: Record<string, unknown> = { ...VALID };
      delete body[field];

      const res = await createMovie(body);

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
    });

    it.each(INVALID_VALUES)('rejects %s: %s', async (field, _name, value) => {
      const res = await createMovie({ ...VALID, [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
      expect(await MovieModel.countDocuments()).toBe(0);
    });

    it('names the position of an invalid list item', async () => {
      const res = await createMovie({ ...VALID, genres: ['Drama', 'Cooking'], cast: ['a'.repeat(101)] });

      expect(res.status).toBe(400);
      expect(res.body.error.details.map((detail: { field: string }) => detail.field)).toEqual(['genres.1', 'cast.0']);
    });

    it.each(BOUNDARY_VALUES)('accepts %s at its limit', async (field, value) => {
      const res = await createMovie({ ...VALID, [field]: value });

      expect(res.status).toBe(201);
      expect(res.body[field]).toEqual(value);
    });

    it.each(FORBIDDEN_FIELDS)('rejects the field %s (D31)', async (field) => {
      const res = await createMovie({ ...VALID, [field]: 1 });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field, message: 'Unknown field' }]);
    });

    it.each(['ARRIVAL', ' arrival ', 'Arrival!'])('rejects "%s" in the same year as a duplicate (D8)', async (title) => {
      await createMovie();

      const res = await createMovie({ ...VALID, title });

      expect(res.status).toBe(409);
      expect(res.body.error).toEqual({
        code: 'CONFLICT',
        message: 'A movie with this title and release year already exists',
      });
    });

    it('accepts the same title in another year', async () => {
      await createMovie();

      expect((await createMovie({ ...VALID, releaseYear: 1996 })).status).toBe(201);
    });

    it('stores only one of two simultaneous identical requests', async () => {
      const responses = await Promise.all([createMovie(), createMovie()]);

      expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
      expect(await MovieModel.countDocuments()).toBe(1);
    });
  });

  describe('GET /movies/:id', () => {
    it('returns the movie without a token', async () => {
      const created = (await createMovie()).body;

      const res = await request(app).get(`/movies/${created.id}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(created);
    });

    it('returns the average, rounded to one decimal, and the number of reviews', async () => {
      const { id } = (await createMovie()).body;
      await MovieModel.updateOne({ _id: id }, { ratingSum: 13, reviewCount: 3 });

      const res = await request(app).get(`/movies/${id}`);

      expect(res.body).toMatchObject({ averageRating: 4.3, reviewCount: 3 });
    });
  });

  describe('PATCH /movies/:id', () => {
    it('changes the sent field and keeps the others', async () => {
      const created = (await createMovie()).body;

      const res = await patchMovie(created.id, { description: 'New text' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ ...created, description: 'New text', updatedAt: expect.any(String) });
      expect((await request(app).get(`/movies/${created.id}`)).body).toEqual(res.body);
    });

    it('rejects an empty body', async () => {
      const { id } = (await createMovie()).body;

      const res = await patchMovie(id, {});

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'body', message: 'At least one field is required' }]);
    });

    it.each(INVALID_VALUES)('rejects %s: %s', async (field, _name, value) => {
      const { id } = (await createMovie()).body;

      const res = await patchMovie(id, { [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
    });

    it.each(FORBIDDEN_FIELDS)('rejects the field %s (D31)', async (field) => {
      const { id } = (await createMovie()).body;

      const res = await patchMovie(id, { title: 'Other', [field]: 1 });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field, message: 'Unknown field' }]);
    });

    it('gives 409 when a new title collides with another movie', async () => {
      await createMovie();
      const { id } = (await createMovie({ ...VALID, title: 'Dune' })).body;

      expect((await patchMovie(id, { title: 'arrival!' })).status).toBe(409);
      expect((await request(app).get(`/movies/${id}`)).body.title).toBe('Dune');
    });

    it('frees the old title after a rename', async () => {
      const { id } = (await createMovie()).body;
      await patchMovie(id, { title: 'Dune' });

      expect((await createMovie()).status).toBe(201);
    });

    it("accepts the movie's own title in another letter case", async () => {
      const { id } = (await createMovie()).body;

      const res = await patchMovie(id, { title: 'ARRIVAL' });

      expect(res.status).toBe(200);
      expect(res.body.title).toBe('ARRIVAL');
    });
  });

  describe('DELETE /movies/:id', () => {
    it('returns 204 without a body, and the movie is gone', async () => {
      const { id } = (await createMovie()).body;

      const res = await deleteMovie(id);

      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect((await request(app).get(`/movies/${id}`)).status).toBe(404);
    });
  });

  describe('ids', () => {
    const send = {
      GET: (id: string) => request(app).get(`/movies/${id}`),
      PATCH: (id: string) => patchMovie(id, { title: 'Other' }),
      DELETE: deleteMovie,
    };

    it.each(['GET', 'PATCH', 'DELETE'] as const)('%s gives 400 for a malformed id', async (method) => {
      // The second one has 12 characters, which Mongoose alone would accept as an ObjectId.
      for (const id of ['123', 'abcdefghijkl', 'g'.repeat(24)]) {
        const res = await send[method](id);

        expect(res.status).toBe(400);
        expect(res.body.error.details).toEqual([{ field: 'id', message: 'Must be a valid id' }]);
      }
    });

    it.each(['GET', 'PATCH', 'DELETE'] as const)('%s gives 404 for an id that does not exist', async (method) => {
      const res = await send[method](ABSENT_ID);

      expect(res.status).toBe(404);
      expect(res.body.error).toEqual({ code: 'NOT_FOUND', message: 'Movie not found' });
    });
  });
});
