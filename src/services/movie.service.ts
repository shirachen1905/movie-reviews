import { ConflictError, NotFoundError } from '../errors';
import { DuplicateKeyError } from '../repositories/DuplicateKeyError';
import type { MovieFields, MovieRecord, MovieRepository, MovieSearch } from '../repositories/movie.repository';
import type { ReviewRepository } from '../repositories/review.repository';
import { toPage, type Page } from '../utils/pagination';
import { averageRating } from '../utils/rating';
import { normalizeTitle } from '../utils/text';

/** What an admin sends: every editable field except the normalized title, which is computed here. */
export type MovieInput = Omit<MovieFields, 'titleNormalized'>;

/** What the API shows about a movie. */
export interface PublicMovie extends MovieInput {
  id: string;
  averageRating: number | null;
  reviewCount: number;
  createdAt: Date;
  updatedAt: Date;
}

// An allowlist: a field added to MovieRecord later stays private until it is added here on purpose.
const toPublicMovie = (movie: MovieRecord): PublicMovie => ({
  id: movie.id,
  title: movie.title,
  releaseYear: movie.releaseYear,
  genres: movie.genres,
  director: movie.director,
  cast: movie.cast,
  description: movie.description,
  averageRating: averageRating(movie.ratingSum, movie.reviewCount),
  reviewCount: movie.reviewCount,
  createdAt: movie.createdAt,
  updatedAt: movie.updatedAt,
});

const movieNotFound = (): NotFoundError => new NotFoundError('Movie not found');

/** The unique index is the only duplicate check (D8), so its error is what becomes the 409. */
const translateDuplicate = (error: unknown): unknown =>
  error instanceof DuplicateKeyError
    ? new ConflictError('A movie with this title and release year already exists')
    : error;

/** The repository methods the service needs, so unit tests can pass a small fake. */
export type MovieStore = Pick<MovieRepository, 'create' | 'findById' | 'search' | 'update' | 'delete'>;

/** What deleting a movie needs from the reviews. */
export type MovieReviewStore = Pick<ReviewRepository, 'deleteByMovie'>;

export class MovieService {
  constructor(
    private readonly movies: MovieStore,
    private readonly reviews: MovieReviewStore,
  ) {}

  /** `createdBy` is the id of the admin from the token (D9). */
  async create(input: MovieInput, createdBy: string): Promise<PublicMovie> {
    try {
      const movie = await this.movies.create({
        ...input,
        titleNormalized: normalizeTitle(input.title),
        createdBy,
      });
      return toPublicMovie(movie);
    } catch (error) {
      throw translateDuplicate(error);
    }
  }

  async getById(id: string): Promise<PublicMovie> {
    const movie = await this.movies.findById(id);
    if (!movie) {
      throw movieNotFound();
    }
    return toPublicMovie(movie);
  }

  async list(search: MovieSearch): Promise<Page<PublicMovie>> {
    const { movies, total } = await this.movies.search(search);
    return toPage(movies.map(toPublicMovie), total, search);
  }

  async update(id: string, input: Partial<MovieInput>): Promise<PublicMovie> {
    const changes: Partial<MovieFields> = { ...input };
    if (input.title !== undefined) {
      changes.titleNormalized = normalizeTitle(input.title);
    }

    let movie: MovieRecord | null;
    try {
      movie = await this.movies.update(id, changes);
    } catch (error) {
      throw translateDuplicate(error);
    }

    if (!movie) {
      throw movieNotFound();
    }
    return toPublicMovie(movie);
  }

  /**
   * Deletes the movie and then its reviews (D11). The movie goes first: from then on no new review
   * can be counted, so one written at the same moment removes itself (D54).
   */
  async delete(id: string): Promise<void> {
    if (!(await this.movies.delete(id))) {
      throw movieNotFound();
    }
    await this.reviews.deleteByMovie(id);
  }
}
