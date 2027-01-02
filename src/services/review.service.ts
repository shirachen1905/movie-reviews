import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from '../errors';
import { DuplicateKeyError } from '../repositories/DuplicateKeyError';
import type { MovieRepository } from '../repositories/movie.repository';
import type { ReviewRecord, ReviewRepository } from '../repositories/review.repository';
import type { AuthUser } from '../types/auth';
import { toPage, type Page, type PageRequest } from '../utils/pagination';

/** What the author of a review sends. */
export interface ReviewInput {
  rating: number;
  text: string;
}

/** What the API shows about a review (SPEC 4.3, D51). */
export interface PublicReview extends ReviewInput {
  id: string;
  movieId: string;
  /** `username` is null only when the user was removed directly in the database (plan 04, N2). */
  author: { id: string; username: string | null };
  createdAt: Date;
  updatedAt: Date;
}

// The only place that builds the response shape, and an allowlist like toPublicUser.
const toPublicReview = (review: ReviewRecord, username: string | null): PublicReview => ({
  id: review.id,
  movieId: review.movieId,
  author: { id: review.userId, username },
  rating: review.rating,
  text: review.text,
  createdAt: review.createdAt,
  updatedAt: review.updatedAt,
});

const movieNotFound = (): NotFoundError => new NotFoundError('Movie not found');
const reviewNotFound = (): NotFoundError => new NotFoundError('Review not found');

/** The repository methods the service needs, so unit tests can pass small fakes. */
export type ReviewStore = Pick<
  ReviewRepository,
  'create' | 'delete' | 'findById' | 'findUsernames' | 'listByMovie' | 'totalsForMovie' | 'update'
>;
export type ReviewedMovieStore = {
  findById: (id: string) => Promise<unknown>;
  addToCounters: MovieRepository['addToCounters'];
  setCounters: MovieRepository['setCounters'];
};

export class ReviewService {
  constructor(
    private readonly reviews: ReviewStore,
    private readonly movies: ReviewedMovieStore,
  ) {}

  async list(movieId: string, page: PageRequest): Promise<Page<PublicReview>> {
    if (!(await this.movies.findById(movieId))) {
      throw movieNotFound();
    }

    const { reviews, total } = await this.reviews.listByMovie(movieId, page);
    // One query for all the authors of the page (plan 04, N2).
    const usernames = await this.reviews.findUsernames(reviews.map((review) => review.userId));

    return toPage(
      reviews.map((review) => toPublicReview(review, usernames.get(review.userId) ?? null)),
      total,
      page,
    );
  }

  /** `userId` is the id from the token. */
  async create(movieId: string, userId: string, input: ReviewInput): Promise<PublicReview> {
    // Before any write: the token can outlive its user (D57).
    const username = await this.usernameOf(userId);
    if (!(await this.movies.findById(movieId))) {
      throw movieNotFound();
    }

    const review = await this.insert(movieId, userId, input);

    // The movie can be deleted after the check above. Its reviews must not stay behind (D54).
    if (!(await this.movies.addToCounters(movieId, { ratingSum: review.rating, reviewCount: 1 }))) {
      await this.reviews.delete(review.id);
      throw movieNotFound();
    }

    return toPublicReview(review, username);
  }

  /** Only the author may edit, not even an admin (D3). `userId` is the id from the token. */
  async update(reviewId: string, userId: string, input: Partial<ReviewInput>): Promise<PublicReview> {
    const existing = await this.reviews.findById(reviewId);
    if (!existing) {
      throw reviewNotFound();
    }
    // Checking before writing is safe: the author of a review never changes (D52).
    if (existing.userId !== userId) {
      throw new ForbiddenError();
    }
    const username = await this.usernameOf(userId);

    const result = await this.reviews.update(reviewId, input);
    if (!result) {
      throw reviewNotFound();
    }

    // From the update's own result: `existing` may be out of date by now (D53).
    const ratingChange = result.review.rating - result.previousRating;
    if (ratingChange !== 0) {
      await this.movies.addToCounters(result.review.movieId, { ratingSum: ratingChange, reviewCount: 0 });
    }

    return toPublicReview(result.review, username);
  }

  /**
   * The author or any admin may delete (D3). The response has no username, so the user is not
   * looked up (D57 covers only create and edit).
   */
  async delete(reviewId: string, user: AuthUser): Promise<void> {
    const existing = await this.reviews.findById(reviewId);
    if (!existing) {
      throw reviewNotFound();
    }
    if (existing.userId !== user.id && user.role !== 'admin') {
      throw new ForbiddenError();
    }

    // Only one of two simultaneous requests gets the document, so only one subtracts.
    const deleted = await this.reviews.delete(reviewId);
    if (!deleted) {
      throw reviewNotFound();
    }

    // The rating of the deleted document: `existing` may be out of date by now (D53).
    await this.movies.addToCounters(deleted.movieId, { ratingSum: -deleted.rating, reviewCount: -1 });
  }

  /**
   * Rebuilds a movie's counters from its reviews, for the seed, the tests and repairs. Not for use
   * while reviews are being written: a change made between the two steps is lost (plan 04, N3).
   */
  async recompute(movieId: string): Promise<void> {
    const totals = await this.reviews.totalsForMovie(movieId);
    if (!(await this.movies.setCounters(movieId, totals))) {
      throw movieNotFound();
    }
  }

  private async usernameOf(userId: string): Promise<string> {
    const username = (await this.reviews.findUsernames([userId])).get(userId);
    if (username === undefined) {
      throw new UnauthorizedError();
    }
    return username;
  }

  /** The unique index is the only duplicate check, also for two requests at the same time. */
  private async insert(movieId: string, userId: string, { rating, text }: ReviewInput): Promise<ReviewRecord> {
    try {
      return await this.reviews.create({ movieId, userId, rating, text });
    } catch (error) {
      if (error instanceof DuplicateKeyError) {
        throw new ConflictError('You have already reviewed this movie');
      }
      throw error;
    }
  }
}
