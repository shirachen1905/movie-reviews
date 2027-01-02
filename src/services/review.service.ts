import { ConflictError, NotFoundError, UnauthorizedError } from '../errors';
import { DuplicateKeyError } from '../repositories/DuplicateKeyError';
import type { MovieRepository } from '../repositories/movie.repository';
import type { ReviewRecord, ReviewRepository } from '../repositories/review.repository';

/** What the author of a review sends. */
export interface ReviewInput {
  rating: number;
  text: string;
}

/** What the API shows about a review (SPEC 4.3, D51). */
export interface PublicReview extends ReviewInput {
  id: string;
  movieId: string;
  author: { id: string; username: string };
  createdAt: Date;
  updatedAt: Date;
}

// The only place that builds the response shape, and an allowlist like toPublicUser.
const toPublicReview = (review: ReviewRecord, username: string): PublicReview => ({
  id: review.id,
  movieId: review.movieId,
  author: { id: review.userId, username },
  rating: review.rating,
  text: review.text,
  createdAt: review.createdAt,
  updatedAt: review.updatedAt,
});

const movieNotFound = (): NotFoundError => new NotFoundError('Movie not found');

/** The repository methods the service needs, so unit tests can pass small fakes. */
export type ReviewStore = Pick<ReviewRepository, 'create' | 'delete' | 'findUsernames'>;
export type ReviewedMovieStore = {
  findById: (id: string) => Promise<unknown>;
  addToCounters: MovieRepository['addToCounters'];
};

export class ReviewService {
  constructor(
    private readonly reviews: ReviewStore,
    private readonly movies: ReviewedMovieStore,
  ) {}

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
