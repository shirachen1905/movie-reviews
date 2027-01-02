import { ConflictError, NotFoundError } from '../../src/errors';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import type { MovieRecord } from '../../src/repositories/movie.repository';
import { MovieService, type MovieInput } from '../../src/services/movie.service';

const INPUT: MovieInput = {
  title: 'Mission: Impossible',
  releaseYear: 1996,
  genres: ['Action'],
  director: 'Brian De Palma',
  cast: ['Tom Cruise'],
  description: 'An agent clears his name.',
};

const RECORD: MovieRecord = {
  ...INPUT,
  id: 'b'.repeat(24),
  titleNormalized: 'mission impossible',
  ratingSum: 9,
  reviewCount: 2,
  createdBy: 'a'.repeat(24),
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
};

const setup = () => {
  const movies = {
    create: jest.fn().mockResolvedValue(RECORD),
    findById: jest.fn().mockResolvedValue(RECORD),
    search: jest.fn().mockResolvedValue({ movies: [RECORD], total: 11 }),
    update: jest.fn().mockResolvedValue(RECORD),
    delete: jest.fn().mockResolvedValue(true),
  };
  const reviews = { deleteByMovie: jest.fn().mockResolvedValue(undefined) };
  return { movies, reviews, service: new MovieService(movies, reviews) };
};

describe('MovieService', () => {
  it('create stores the normalized title and the admin who added the movie', async () => {
    const { movies, service } = setup();

    await service.create(INPUT, 'admin-id');

    expect(movies.create).toHaveBeenCalledWith({
      ...INPUT,
      titleNormalized: 'mission impossible',
      createdBy: 'admin-id',
    });
  });

  it('returns the average and hides the internal fields', async () => {
    const { service } = setup();

    const movie = await service.getById(RECORD.id);

    expect(movie).toEqual({
      ...INPUT,
      id: RECORD.id,
      averageRating: 4.5,
      reviewCount: 2,
      createdAt: RECORD.createdAt,
      updatedAt: RECORD.updatedAt,
    });
  });

  it('list passes the search on and wraps the public movies with the page details', async () => {
    const { movies, service } = setup();
    const search = { filters: { year: 1996 }, sort: 'title', order: 'asc', page: 2, limit: 10 } as const;

    const page = await service.list(search);

    expect(movies.search).toHaveBeenCalledWith(search);
    expect(page.meta).toEqual({ page: 2, limit: 10, total: 11, totalPages: 2 });
    expect(page.data).toEqual([await service.getById(RECORD.id)]);
  });

  it('update recomputes the normalized title when the title changes', async () => {
    const { movies, service } = setup();

    await service.update(RECORD.id, { title: 'Face/Off' });

    expect(movies.update).toHaveBeenCalledWith(RECORD.id, { title: 'Face/Off', titleNormalized: 'faceoff' });
  });

  it('update leaves the normalized title alone when the title is not sent', async () => {
    const { movies, service } = setup();

    await service.update(RECORD.id, { releaseYear: 1997 });

    expect(movies.update).toHaveBeenCalledWith(RECORD.id, { releaseYear: 1997 });
  });

  it('delete removes the movie first and then its reviews (D11, D54)', async () => {
    const { movies, reviews, service } = setup();

    await service.delete(RECORD.id);

    expect(reviews.deleteByMovie).toHaveBeenCalledWith(RECORD.id);
    expect(movies.delete.mock.invocationCallOrder[0]).toBeLessThan(reviews.deleteByMovie.mock.invocationCallOrder[0]);
  });

  it('delete keeps all reviews when the movie does not exist', async () => {
    const { movies, reviews, service } = setup();
    movies.delete.mockResolvedValue(false);

    await expect(service.delete(RECORD.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.deleteByMovie).not.toHaveBeenCalled();
  });

  it('turns a missing movie into NotFoundError', async () => {
    const { movies, service } = setup();
    movies.findById.mockResolvedValue(null);
    movies.update.mockResolvedValue(null);
    movies.delete.mockResolvedValue(false);

    await expect(service.getById('x')).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.update('x', { releaseYear: 1997 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.delete('x')).rejects.toBeInstanceOf(NotFoundError);
  });

  it('turns a duplicate into ConflictError', async () => {
    const { movies, service } = setup();
    movies.create.mockRejectedValue(new DuplicateKeyError('titleNormalized'));
    movies.update.mockRejectedValue(new DuplicateKeyError('titleNormalized'));

    await expect(service.create(INPUT, 'admin-id')).rejects.toBeInstanceOf(ConflictError);
    await expect(service.update(RECORD.id, { releaseYear: 1997 })).rejects.toBeInstanceOf(ConflictError);
  });

  it('passes other errors through unchanged', async () => {
    const { movies, service } = setup();
    const failure = new Error('database is down');
    movies.create.mockRejectedValue(failure);

    await expect(service.create(INPUT, 'admin-id')).rejects.toBe(failure);
  });
});
