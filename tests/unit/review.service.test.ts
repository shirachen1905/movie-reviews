import { ConflictError, NotFoundError, UnauthorizedError } from '../../src/errors';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import type { ReviewRecord } from '../../src/repositories/review.repository';
import { ReviewService } from '../../src/services/review.service';

const MOVIE_ID = 'a'.repeat(24);
const USER_ID = 'b'.repeat(24);
const INPUT = { rating: 4, text: 'Slow and beautiful.' };

const RECORD: ReviewRecord = {
  ...INPUT,
  id: 'c'.repeat(24),
  movieId: MOVIE_ID,
  userId: USER_ID,
  createdAt: new Date('2027-01-01T00:00:00Z'),
  updatedAt: new Date('2027-01-01T00:00:00Z'),
};

const setup = () => {
  const reviews = {
    create: jest.fn().mockResolvedValue(RECORD),
    delete: jest.fn().mockResolvedValue(RECORD),
    findUsernames: jest.fn().mockResolvedValue(new Map([[USER_ID, 'critic']])),
  };
  const movies = {
    findById: jest.fn().mockResolvedValue({ id: MOVIE_ID }),
    addToCounters: jest.fn().mockResolvedValue(true),
  };
  return { reviews, movies, service: new ReviewService(reviews, movies) };
};

const createReview = (service: ReviewService) => service.create(MOVIE_ID, USER_ID, INPUT);

describe('ReviewService.create', () => {
  it('stores the review, adds it to the counters and returns the public shape', async () => {
    const { reviews, movies, service } = setup();

    const review = await createReview(service);

    expect(reviews.create).toHaveBeenCalledWith({ movieId: MOVIE_ID, userId: USER_ID, ...INPUT });
    expect(movies.addToCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: 4, reviewCount: 1 });
    expect(review).toEqual({
      ...INPUT,
      id: RECORD.id,
      movieId: MOVIE_ID,
      author: { id: USER_ID, username: 'critic' },
      createdAt: RECORD.createdAt,
      updatedAt: RECORD.updatedAt,
    });
  });

  it('throws UnauthorizedError and writes nothing when the user no longer exists (D57)', async () => {
    const { reviews, movies, service } = setup();
    reviews.findUsernames.mockResolvedValue(new Map());

    await expect(createReview(service)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(reviews.create).not.toHaveBeenCalled();
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('throws NotFoundError and writes nothing when the movie does not exist', async () => {
    const { reviews, movies, service } = setup();
    movies.findById.mockResolvedValue(null);

    await expect(createReview(service)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.create).not.toHaveBeenCalled();
  });

  it('turns a duplicate into ConflictError and leaves the counters alone', async () => {
    const { reviews, movies, service } = setup();
    reviews.create.mockRejectedValue(new DuplicateKeyError('movie'));

    await expect(createReview(service)).rejects.toBeInstanceOf(ConflictError);
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('removes the review again when the movie was deleted in the meantime (D54)', async () => {
    const { reviews, movies, service } = setup();
    movies.addToCounters.mockResolvedValue(false);

    await expect(createReview(service)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.delete).toHaveBeenCalledWith(RECORD.id);
  });

  it('passes other errors through unchanged', async () => {
    const { reviews, service } = setup();
    const failure = new Error('database is down');
    reviews.create.mockRejectedValue(failure);

    await expect(createReview(service)).rejects.toBe(failure);
  });
});
