import { Types } from 'mongoose';
import { ReviewModel, type ReviewDocument } from '../models/review.model';
import { UserModel } from '../models/user.model';
import type { PageRequest } from '../utils/pagination';
import type { CounterDelta } from './movie.repository';
import { DuplicateKeyError, duplicateKeyField } from './DuplicateKeyError';

export interface NewReview {
  movieId: string;
  userId: string;
  rating: number;
  text: string;
}

/** A stored review as the rest of the code sees it: a plain object, never a Mongoose document. */
export interface ReviewRecord extends NewReview {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

const toRecord = (doc: ReviewDocument & { _id: Types.ObjectId }): ReviewRecord => ({
  id: doc._id.toString(),
  movieId: doc.movie.toString(),
  userId: doc.user.toString(),
  rating: doc.rating,
  text: doc.text,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

/** The fields that an edit may change. The movie and the author never change (D52). */
export type ReviewChanges = Partial<Pick<NewReview, 'rating' | 'text'>>;

/** What an edit did: the review as it is now, and the rating it replaced. */
export interface ReviewUpdate {
  previousRating: number;
  review: ReviewRecord;
}

/** The only place that reads or writes reviews in MongoDB. */
export class ReviewRepository {
  /** Throws DuplicateKeyError when this user already reviewed this movie. */
  async create({ movieId, userId, rating, text }: NewReview): Promise<ReviewRecord> {
    try {
      return toRecord(await ReviewModel.create({ movie: movieId, user: userId, rating, text }));
    } catch (error) {
      const field = duplicateKeyField(error);
      throw field ? new DuplicateKeyError(field) : error;
    }
  }

  async findById(id: string): Promise<ReviewRecord | null> {
    const doc = await ReviewModel.findById(id);
    return doc ? toRecord(doc) : null;
  }

  /**
   * One page of a movie's reviews, newest first, and the number of all of them. The id decides
   * between equal times, so a review is never repeated or skipped between pages (SPEC 5.2).
   */
  async listByMovie(movieId: string, { page, limit }: PageRequest): Promise<{ reviews: ReviewRecord[]; total: number }> {
    const filter = { movie: movieId };
    const [docs, total] = await Promise.all([
      ReviewModel.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit),
      ReviewModel.countDocuments(filter),
    ]);

    return { reviews: docs.map(toRecord), total };
  }

  /**
   * Writes the changes in one atomic operation and takes back the document as it was just before.
   * Its rating is the one this edit replaced, also when other edits arrive at the same time (D53).
   * `updatedAt` is set here, not by Mongoose, so that the returned review equals the stored one.
   * Returns null when the review does not exist.
   */
  async update(id: string, changes: ReviewChanges): Promise<ReviewUpdate | null> {
    const updatedAt = new Date();
    const doc = await ReviewModel.findByIdAndUpdate(
      id,
      { $set: { ...changes, updatedAt } },
      { returnDocument: 'before', timestamps: false, runValidators: true },
    );
    if (!doc) {
      return null;
    }

    const before = toRecord(doc);
    return { previousRating: before.rating, review: { ...before, ...changes, updatedAt } };
  }

  /**
   * Finds and removes in one atomic operation, so only one of two callers gets the review.
   * Returns null when it does not exist.
   */
  async delete(id: string): Promise<ReviewRecord | null> {
    const doc = await ReviewModel.findByIdAndDelete(id);
    return doc ? toRecord(doc) : null;
  }

  /** What the movie's counters should be, calculated from its reviews (SPEC 4.4). */
  async totalsForMovie(movieId: string): Promise<CounterDelta> {
    const [totals] = await ReviewModel.aggregate<CounterDelta>([
      // An aggregation does not turn a string into an ObjectId by itself.
      { $match: { movie: new Types.ObjectId(movieId) } },
      { $group: { _id: null, ratingSum: { $sum: '$rating' }, reviewCount: { $sum: 1 } } },
      { $project: { _id: 0 } },
    ]);

    // No reviews: the aggregation returns no group at all.
    return totals ?? { ratingSum: 0, reviewCount: 0 };
  }

  /** Removes every review of a movie, when the movie itself is deleted (D11). */
  async deleteByMovie(movieId: string): Promise<void> {
    await ReviewModel.deleteMany({ movie: movieId });
  }

  /**
   * The usernames of the given users, by id, in one query (plan 04, N2). An id without a user is
   * not in the map.
   */
  async findUsernames(ids: string[]): Promise<Map<string, string>> {
    const users = await UserModel.find({ _id: { $in: ids } }, { username: 1 });
    return new Map(users.map((user) => [user._id.toString(), user.username]));
  }
}
