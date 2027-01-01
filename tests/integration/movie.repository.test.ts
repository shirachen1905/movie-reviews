import type { MongoMemoryServer } from 'mongodb-memory-server';
import { connectDatabase, disconnectDatabase } from '../../src/config/database';
import { MovieModel } from '../../src/models/movie.model';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import { MovieRepository, type NewMovie } from '../../src/repositories/movie.repository';
import { MONGO_START_TIMEOUT_MS, startMongoServer, stopMongoServer, testConnectOptions } from '../setup/mongo';

const ADMIN_ID = 'a'.repeat(24);
const ABSENT_ID = 'f'.repeat(24);

const NEW_MOVIE: NewMovie = {
  title: 'Arrival',
  titleNormalized: 'arrival',
  releaseYear: 2016,
  genres: ['Drama', 'Sci-Fi'],
  director: 'Denis Villeneuve',
  cast: ['Amy Adams', 'Jeremy Renner'],
  description: 'A linguist meets visitors.',
  createdBy: ADMIN_ID,
};

describe('MovieRepository', () => {
  let server: MongoMemoryServer | undefined;
  const repository = new MovieRepository();

  beforeAll(async () => {
    server = await startMongoServer();
    await connectDatabase(server.getUri(), testConnectOptions);
    // Unique indexes are built in the background; wait for them so the duplicate tests are real.
    await MovieModel.init();
  }, MONGO_START_TIMEOUT_MS);

  afterEach(async () => {
    await MovieModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectDatabase();
    await stopMongoServer(server);
  });

  describe('create', () => {
    it('stores the movie with zero counters and returns a plain record', async () => {
      const movie = await repository.create(NEW_MOVIE);

      expect(movie).toEqual({
        ...NEW_MOVIE,
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        ratingSum: 0,
        reviewCount: 0,
        createdAt: expect.any(Date),
        updatedAt: expect.any(Date),
      });
    });

    it('throws DuplicateKeyError for the same normalized title and year', async () => {
      await repository.create(NEW_MOVIE);

      await expect(repository.create({ ...NEW_MOVIE, title: 'ARRIVAL' })).rejects.toBeInstanceOf(DuplicateKeyError);
    });

    it('allows the same title in another year', async () => {
      await repository.create(NEW_MOVIE);

      await expect(repository.create({ ...NEW_MOVIE, releaseYear: 1996 })).resolves.toMatchObject({ releaseYear: 1996 });
    });
  });

  describe('findById', () => {
    it('returns the movie, or null when it does not exist', async () => {
      const created = await repository.create(NEW_MOVIE);

      await expect(repository.findById(created.id)).resolves.toEqual(created);
      await expect(repository.findById(ABSENT_ID)).resolves.toBeNull();
    });
  });

  describe('update', () => {
    it('changes only the given fields and returns the new state', async () => {
      const created = await repository.create(NEW_MOVIE);

      const updated = await repository.update(created.id, { description: 'New text' });

      expect(updated).toEqual({ ...created, description: 'New text', updatedAt: expect.any(Date) });
      await expect(repository.findById(created.id)).resolves.toEqual(updated);
    });

    it('does not touch counters that changed after the movie was read', async () => {
      const created = await repository.create(NEW_MOVIE);
      await MovieModel.updateOne({ _id: created.id }, { $inc: { ratingSum: 4, reviewCount: 1 } });

      const updated = await repository.update(created.id, { director: 'Someone Else' });

      expect(updated).toMatchObject({ ratingSum: 4, reviewCount: 1 });
    });

    it('throws DuplicateKeyError when the change collides with another movie', async () => {
      await repository.create(NEW_MOVIE);
      const other = await repository.create({ ...NEW_MOVIE, releaseYear: 1996 });

      await expect(repository.update(other.id, { releaseYear: 2016 })).rejects.toBeInstanceOf(DuplicateKeyError);
    });

    it('returns null when the movie does not exist', async () => {
      await expect(repository.update(ABSENT_ID, { description: 'x' })).resolves.toBeNull();
    });
  });

  describe('delete', () => {
    it('deletes the movie and says whether it existed', async () => {
      const created = await repository.create(NEW_MOVIE);

      await expect(repository.delete(created.id)).resolves.toBe(true);
      await expect(repository.delete(created.id)).resolves.toBe(false);
      expect(await MovieModel.countDocuments()).toBe(0);
    });
  });
});
