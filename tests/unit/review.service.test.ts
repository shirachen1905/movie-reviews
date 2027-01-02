import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../src/errors';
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
    totalsForMovie: jest.fn().mockResolvedValue({ ratingSum: 9, reviewCount: 2 }),
    findById: jest.fn().mockResolvedValue(RECORD),
    update: jest.fn().mockResolvedValue({ previousRating: 4, review: { ...RECORD, rating: 2 } }),
    listByMovie: jest.fn().mockResolvedValue({ reviews: [RECORD], total: 11 }),
    findUsernames: jest.fn().mockResolvedValue(new Map([[USER_ID, 'critic']])),
  };
  const movies = {
    findById: jest.fn().mockResolvedValue({ id: MOVIE_ID }),
    addToCounters: jest.fn().mockResolvedValue(true),
    setCounters: jest.fn().mockResolvedValue(true),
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

describe('ReviewService.list', () => {
  const PAGE = { page: 2, limit: 10 };
  const OTHER = { ...RECORD, id: 'd'.repeat(24), userId: 'e'.repeat(24) };

  it('asks once for the usernames of all authors on the page', async () => {
    const { reviews, service } = setup();
    reviews.listByMovie.mockResolvedValue({ reviews: [RECORD, OTHER], total: 12 });
    reviews.findUsernames.mockResolvedValue(
      new Map([
        [USER_ID, 'critic'],
        [OTHER.userId, 'fan'],
      ]),
    );

    const page = await service.list(MOVIE_ID, PAGE);

    expect(reviews.listByMovie).toHaveBeenCalledWith(MOVIE_ID, PAGE);
    expect(reviews.findUsernames.mock.calls).toEqual([[[USER_ID, OTHER.userId]]]);
    expect(page.data.map((review) => review.author.username)).toEqual(['critic', 'fan']);
    expect(page.meta).toEqual({ page: 2, limit: 10, total: 12, totalPages: 2 });
  });

  it('shows username null for an author who no longer exists (N2)', async () => {
    const { reviews, service } = setup();
    reviews.findUsernames.mockResolvedValue(new Map());

    const page = await service.list(MOVIE_ID, PAGE);

    expect(page.data[0].author).toEqual({ id: USER_ID, username: null });
  });

  it('throws NotFoundError for a movie that does not exist', async () => {
    const { reviews, movies, service } = setup();
    movies.findById.mockResolvedValue(null);

    await expect(service.list(MOVIE_ID, PAGE)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.listByMovie).not.toHaveBeenCalled();
  });
});

describe('ReviewService.update', () => {
  const edit = (service: ReviewService, userId = USER_ID) => service.update(RECORD.id, userId, { rating: 2 });

  it('saves the changes and moves the counters by the difference', async () => {
    const { reviews, movies, service } = setup();

    const review = await edit(service);

    expect(reviews.update).toHaveBeenCalledWith(RECORD.id, { rating: 2 });
    expect(movies.addToCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: -2, reviewCount: 0 });
    expect(review).toMatchObject({ rating: 2, author: { id: USER_ID, username: 'critic' } });
  });

  it('takes the previous rating from the update, not from the earlier findById (D53)', async () => {
    const { reviews, movies, service } = setup();
    // Another edit arrived between the two calls: findById saw 1, the update replaced 5.
    reviews.findById.mockResolvedValue({ ...RECORD, rating: 1 });
    reviews.update.mockResolvedValue({ previousRating: 5, review: { ...RECORD, rating: 2 } });

    await edit(service);

    expect(movies.addToCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: -3, reviewCount: 0 });
  });

  it('leaves the counters alone when the rating did not change', async () => {
    const { reviews, movies, service } = setup();
    reviews.update.mockResolvedValue({ previousRating: 4, review: RECORD });

    await service.update(RECORD.id, USER_ID, { text: 'New text.' });

    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('throws ForbiddenError for anyone but the author and writes nothing (D3)', async () => {
    const { reviews, movies, service } = setup();

    await expect(edit(service, 'e'.repeat(24))).rejects.toBeInstanceOf(ForbiddenError);
    expect(reviews.update).not.toHaveBeenCalled();
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedError and writes nothing when the user no longer exists (D57)', async () => {
    const { reviews, movies, service } = setup();
    reviews.findUsernames.mockResolvedValue(new Map());

    await expect(edit(service)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(reviews.update).not.toHaveBeenCalled();
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for a review that does not exist', async () => {
    const { reviews, service } = setup();
    reviews.findById.mockResolvedValue(null);

    await expect(edit(service)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.update).not.toHaveBeenCalled();
  });

  it('throws NotFoundError when the review is deleted before the update', async () => {
    const { reviews, movies, service } = setup();
    reviews.update.mockResolvedValue(null);

    await expect(edit(service)).rejects.toBeInstanceOf(NotFoundError);
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });
});

describe('ReviewService.delete', () => {
  const AUTHOR = { id: USER_ID, role: 'user' } as const;
  const OTHER = { id: 'e'.repeat(24), role: 'user' } as const;
  const ADMIN = { id: 'e'.repeat(24), role: 'admin' } as const;

  it.each([
    ['the author', AUTHOR],
    ['an admin', ADMIN],
  ])('lets %s delete and takes the review out of the counters', async (_name, user) => {
    const { reviews, movies, service } = setup();

    await service.delete(RECORD.id, user);

    expect(reviews.delete).toHaveBeenCalledWith(RECORD.id);
    expect(movies.addToCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: -4, reviewCount: -1 });
    expect(reviews.findUsernames).not.toHaveBeenCalled();
  });

  it('subtracts the rating of the deleted document, not of the earlier findById (D53)', async () => {
    const { reviews, movies, service } = setup();
    // An edit arrived between the two calls: findById saw 1, the deleted review had 5.
    reviews.findById.mockResolvedValue({ ...RECORD, rating: 1 });
    reviews.delete.mockResolvedValue({ ...RECORD, rating: 5 });

    await service.delete(RECORD.id, AUTHOR);

    expect(movies.addToCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: -5, reviewCount: -1 });
  });

  it('throws ForbiddenError for another user and writes nothing', async () => {
    const { reviews, movies, service } = setup();

    await expect(service.delete(RECORD.id, OTHER)).rejects.toBeInstanceOf(ForbiddenError);
    expect(reviews.delete).not.toHaveBeenCalled();
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });

  it('throws NotFoundError for a review that does not exist', async () => {
    const { reviews, service } = setup();
    reviews.findById.mockResolvedValue(null);

    await expect(service.delete(RECORD.id, AUTHOR)).rejects.toBeInstanceOf(NotFoundError);
    expect(reviews.delete).not.toHaveBeenCalled();
  });

  it('throws NotFoundError and leaves the counters when someone else deleted first', async () => {
    const { reviews, movies, service } = setup();
    reviews.delete.mockResolvedValue(null);

    await expect(service.delete(RECORD.id, AUTHOR)).rejects.toBeInstanceOf(NotFoundError);
    expect(movies.addToCounters).not.toHaveBeenCalled();
  });
});

describe('ReviewService.recompute', () => {
  it('stores the totals of the reviews on the movie', async () => {
    const { reviews, movies, service } = setup();

    await service.recompute(MOVIE_ID);

    expect(reviews.totalsForMovie).toHaveBeenCalledWith(MOVIE_ID);
    expect(movies.setCounters).toHaveBeenCalledWith(MOVIE_ID, { ratingSum: 9, reviewCount: 2 });
  });

  it('throws NotFoundError for a movie that does not exist', async () => {
    const { movies, service } = setup();
    movies.setCounters.mockResolvedValue(false);

    await expect(service.recompute(MOVIE_ID)).rejects.toBeInstanceOf(NotFoundError);
  });
});
