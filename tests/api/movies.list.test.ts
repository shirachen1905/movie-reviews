import type { MongoMemoryServer } from 'mongodb-memory-server';
import request from 'supertest';
import { createApp } from '../../src/app';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { MovieModel } from '../../src/models/movie.model';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const app = createApp();

const list = (query: Record<string, string | number> = {}) => request(app).get('/movies').query(query);

/** The `n` in the id sets the order of creation: a higher one is newer. */
const movie = (n: number, title: string, overrides: object = {}) => ({
  _id: n.toString(16).padStart(24, '0'),
  title,
  titleNormalized: title.toLowerCase(),
  releaseYear: 2000,
  genres: ['Drama'],
  director: 'Some Director',
  cast: ['Some Actor'],
  description: 'Some text.',
  createdBy: 'a'.repeat(24),
  createdAt: new Date(Date.UTC(2026, 0, n)),
  ...overrides,
});

const MOVIES = [
  movie(1, 'Arrival', {
    releaseYear: 2016,
    genres: ['Drama', 'Sci-Fi'],
    director: 'Denis Villeneuve',
    cast: ['Amy Adams', 'Jeremy Renner'],
    description: 'A linguist meets visitors.',
    ratingSum: 13,
    reviewCount: 3,
  }),
  movie(2, 'dune', {
    releaseYear: 2021,
    genres: ['Sci-Fi'],
    director: 'denis Villeneuve',
    cast: ['Zendaya'],
    description: 'A desert planet.',
    ratingSum: 5,
    reviewCount: 1,
  }),
  movie(3, 'What? (Part 1.5)', { releaseYear: 1972, genres: ['Comedy'], director: 'Zed Last' }),
  // 13 / 3 is 4.33 and 43 / 10 is 4.3: both are shown as 4.3, but the exact values differ.
  movie(4, 'Big', { releaseYear: 1988, genres: ['Comedy'], director: 'Penny Marshall', ratingSum: 43, reviewCount: 10 }),
  movie(5, 'Cube', { releaseYear: 1997, genres: ['Horror'], director: 'Vincenzo Natali' }),
];

const titles = (res: request.Response): string[] => res.body.data.map((item: { title: string }) => item.title);

describe('GET /movies', () => {
  let server: MongoMemoryServer | undefined;

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    await MovieModel.init();
  }, MONGO_START_TIMEOUT_MS);

  beforeEach(async () => {
    await MovieModel.insertMany(MOVIES);
  });

  afterEach(async () => {
    await MovieModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('response', () => {
    it('is public and wraps the movies in data and meta (D23)', async () => {
      const res = await list();

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 5, totalPages: 1 });
      expect(res.body.data).toHaveLength(5);
    });

    it('returns each movie exactly like GET /movies/:id', async () => {
      const [first] = (await list({ title: 'Arrival' })).body.data;

      expect(first).toMatchObject({ title: 'Arrival', averageRating: 4.3, reviewCount: 3 });
      expect(first).toEqual((await request(app).get(`/movies/${first.id}`)).body);
    });

    it('is an empty list, not an error, when nothing matches', async () => {
      const res = await list({ title: 'nothing like this' });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({ data: [], meta: { page: 1, limit: 10, total: 0, totalPages: 0 } });
    });
  });

  describe('filters', () => {
    it.each([
      ['title', 'RRIV', ['Arrival']],
      ['title', '  dune ', ['dune']],
      ['director', 'villeneuve', ['dune', 'Arrival']],
      ['actor', 'adams', ['Arrival']],
      ['actor', 'renner', ['Arrival']],
      ['description', 'DESERT', ['dune']],
      ['genre', 'Sci-Fi', ['dune', 'Arrival']],
      ['year', '1988', ['Big']],
    ])('%s=%s', async (name, value, expected) => {
      const res = await list({ [name]: value });

      expect(res.status).toBe(200);
      expect(titles(res)).toEqual(expected);
      expect(res.body.meta.total).toBe(expected.length);
    });

    it('combines filters with AND', async () => {
      expect(titles(await list({ genre: 'Sci-Fi', year: 2016 }))).toEqual(['Arrival']);
      expect(titles(await list({ genre: 'Comedy', year: 2016 }))).toEqual([]);
    });

    it.each([
      ['.*', []],
      ['?', ['What? (Part 1.5)']],
      ['(Part 1.5)', ['What? (Part 1.5)']],
      ['1x5', []],
    ])('treats "%s" as plain text, not as a pattern', async (title, expected) => {
      const res = await list({ title });

      expect(res.status).toBe(200);
      expect(titles(res)).toEqual(expected);
    });
  });

  describe('sorting', () => {
    it('is newest first by default (Q1)', async () => {
      expect(titles(await list())).toEqual(['Cube', 'Big', 'What? (Part 1.5)', 'dune', 'Arrival']);
    });

    it.each([
      // Ignores letter case: "dune" is not after every title with a capital letter.
      ['title', ['Arrival', 'Big', 'Cube', 'dune', 'What? (Part 1.5)']],
      ['releaseYear', ['What? (Part 1.5)', 'Big', 'Cube', 'Arrival', 'dune']],
      ['createdAt', ['Arrival', 'dune', 'What? (Part 1.5)', 'Big', 'Cube']],
      // "Denis" and "denis" are equal, and so are the two movies without reviews: the id decides.
      ['director', ['Arrival', 'dune', 'Big', 'Cube', 'What? (Part 1.5)']],
      ['reviewCount', ['What? (Part 1.5)', 'Cube', 'dune', 'Arrival', 'Big']],
    ])('by %s, ascending by default and reversed with desc', async (sort, expected) => {
      expect(titles(await list({ sort }))).toEqual(expected);
      expect(titles(await list({ sort, order: 'asc' }))).toEqual(expected);
      expect(titles(await list({ sort, order: 'desc' }))).toEqual([...expected].reverse());
    });

    it('by averageRating uses the exact average and puts unrated movies last both ways (Q2)', async () => {
      expect(titles(await list({ sort: 'averageRating' }))).toEqual([
        'Big',
        'Arrival',
        'dune',
        'What? (Part 1.5)',
        'Cube',
      ]);
      expect(titles(await list({ sort: 'averageRating', order: 'desc' }))).toEqual([
        'dune',
        'Arrival',
        'Big',
        'Cube',
        'What? (Part 1.5)',
      ]);
    });

    it('order alone applies to the default sort', async () => {
      expect(titles(await list({ order: 'asc' }))[0]).toBe('Arrival');
    });
  });

  describe('pagination', () => {
    it('returns the requested page and the totals', async () => {
      const res = await list({ page: 2, limit: 2 });

      expect(titles(res)).toEqual(['What? (Part 1.5)', 'dune']);
      expect(res.body.meta).toEqual({ page: 2, limit: 2, total: 5, totalPages: 3 });
    });

    it('gives a shorter last page and an empty page after it', async () => {
      expect(titles(await list({ page: 3, limit: 2 }))).toEqual(['Arrival']);

      const after = await list({ page: 4, limit: 2 });
      expect(after.status).toBe(200);
      expect(after.body).toEqual({ data: [], meta: { page: 4, limit: 2, total: 5, totalPages: 3 } });
    });

    it('returns 10 movies when no limit is sent', async () => {
      await MovieModel.insertMany(Array.from({ length: 7 }, (_, i) => movie(10 + i, `Extra ${i}`)));

      const res = await list();

      expect(res.body.data).toHaveLength(10);
      expect(res.body.meta).toEqual({ page: 1, limit: 10, total: 12, totalPages: 2 });
    });

    it('accepts the largest limit and page', async () => {
      expect((await list({ limit: 100 })).status).toBe(200);
      expect((await list({ limit: 100, page: 1_000_000 })).status).toBe(200);
    });
  });

  describe('validation', () => {
    it.each([
      ['page', '0'],
      ['page', '-1'],
      ['page', '1.5'],
      ['page', 'abc'],
      ['page', ''],
      ['page', '1000001'],
      ['page', '99999999999999999999'],
      ['limit', '0'],
      ['limit', '101'],
      ['sort', 'cast'],
      ['sort', 'ratingSum'],
      ['order', 'up'],
      ['genre', 'Cooking'],
      ['genre', 'drama'],
      ['year', 'abc'],
      ['year', '1887'],
      ['title', ''],
      ['title', '   '],
      ['title', 'a'.repeat(201)],
      // MongoDB does not allow a null character in a regular expression: this must not be a 500.
      ['title', 'a\u0000b'],
      ['director', ''],
      ['actor', ''],
      ['description', ''],
    ])('rejects %s=%j', async (field, value) => {
      const res = await list({ [field]: value });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual([expect.objectContaining({ field })]);
    });

    it('rejects an unknown parameter instead of ignoring it (Q3)', async () => {
      const res = await list({ titel: 'x' });

      expect(res.status).toBe(400);
      expect(res.body.error.details).toEqual([{ field: 'titel', message: 'Unknown field' }]);
    });

    it.each(['title[$ne]=x', 'title=a&title=b', 'year[$gt]=1900'])('rejects a value that is not text: %s', async (query) => {
      const res = await request(app).get(`/movies?${query}`);

      expect(res.status).toBe(400);
    });
  });
});
