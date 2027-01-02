import type { PipelineStage, QueryFilter, Types } from 'mongoose';
import { CASE_INSENSITIVE } from '../models/collation';
import { MovieModel, type MovieDocument } from '../models/movie.model';
import type { Genre, MovieSortField, SortOrder } from '../types/movie';
import type { PageRequest } from '../utils/pagination';
import { escapeRegex } from '../utils/text';
import { DuplicateKeyError, duplicateKeyField } from './DuplicateKeyError';

/** The fields that an edit may change. The counters and `createdBy` are left out on purpose. */
export interface MovieFields {
  title: string;
  titleNormalized: string;
  releaseYear: number;
  genres: Genre[];
  director: string;
  cast: string[];
  description: string;
}

export interface NewMovie extends MovieFields {
  createdBy: string;
}

/** A stored movie as the rest of the code sees it: a plain object, never a Mongoose document. */
export interface MovieRecord extends NewMovie {
  id: string;
  ratingSum: number;
  reviewCount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** How much to add to a movie's counters. Negative numbers subtract. */
export interface CounterDelta {
  ratingSum: number;
  reviewCount: number;
}

export interface MovieFilters {
  title?: string;
  director?: string;
  actor?: string;
  description?: string;
  genre?: Genre;
  year?: number;
}

export interface MovieSearch extends PageRequest {
  filters: MovieFilters;
  sort: MovieSortField;
  order: SortOrder;
}

/** Accepts a Mongoose document and also the plain object that an aggregation returns. */
const toRecord = (doc: MovieDocument & { _id: Types.ObjectId }): MovieRecord => ({
  id: doc._id.toString(),
  title: doc.title,
  titleNormalized: doc.titleNormalized,
  releaseYear: doc.releaseYear,
  // Copied to plain arrays: Mongoose arrays carry a link to their document.
  genres: [...doc.genres],
  director: doc.director,
  cast: [...doc.cast],
  description: doc.description,
  ratingSum: doc.ratingSum,
  reviewCount: doc.reviewCount,
  createdBy: doc.createdBy.toString(),
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

/** Turns a unique-index error into a DuplicateKeyError; any other error stays as it is. */
const translateDuplicate = (error: unknown): unknown => {
  const field = duplicateKeyField(error);
  return field ? new DuplicateKeyError(field) : error;
};

/** Partial match that ignores letter case. The user's text is never read as a pattern. */
const contains = (value: string) => ({ $regex: escapeRegex(value), $options: 'i' });

/** All the given filters must match (SPEC D17). On `cast`, one matching name is enough. */
const toMongoFilter = ({ title, director, actor, description, genre, year }: MovieFilters) => {
  const filter: QueryFilter<MovieDocument> = {
    ...(title !== undefined && { title: contains(title) }),
    ...(director !== undefined && { director: contains(director) }),
    ...(actor !== undefined && { cast: contains(actor) }),
    ...(description !== undefined && { description: contains(description) }),
    ...(genre !== undefined && { genres: genre }),
    ...(year !== undefined && { releaseYear: year }),
  };
  return filter;
};

/** Every sort ends with the id, so equal values keep one order across pages (SPEC 5.2). */
const sortStages = (sort: MovieSortField, order: SortOrder): PipelineStage[] => {
  const direction = order === 'asc' ? 1 : -1;

  if (sort !== 'averageRating') {
    return [{ $sort: { [sort]: direction, _id: direction } }];
  }

  // The average is not stored (D12), so it is computed from the counters. `unrated` comes first
  // and is always ascending: movies without reviews are last in both directions.
  return [
    {
      $set: {
        unrated: { $eq: ['$reviewCount', 0] },
        average: { $cond: [{ $eq: ['$reviewCount', 0] }, null, { $divide: ['$ratingSum', '$reviewCount'] }] },
      },
    },
    { $sort: { unrated: 1, average: direction, _id: direction } },
  ];
};

/** The only place that reads or writes movies in MongoDB. */
export class MovieRepository {
  /** Throws DuplicateKeyError when the normalized title and year already exist. */
  async create(data: NewMovie): Promise<MovieRecord> {
    try {
      return toRecord(await MovieModel.create(data));
    } catch (error) {
      throw translateDuplicate(error);
    }
  }

  async findById(id: string): Promise<MovieRecord | null> {
    const doc = await MovieModel.findById(id);
    return doc ? toRecord(doc) : null;
  }

  /** Returns one page of the matching movies and the number of all matching movies. */
  async search({ filters, sort, order, page, limit }: MovieSearch): Promise<{ movies: MovieRecord[]; total: number }> {
    const filter = toMongoFilter(filters);

    const [docs, total] = await Promise.all([
      MovieModel.aggregate<MovieDocument & { _id: Types.ObjectId }>([
        { $match: filter },
        ...sortStages(sort, order),
        { $skip: (page - 1) * limit },
        { $limit: limit },
      ]).collation(CASE_INSENSITIVE),
      MovieModel.countDocuments(filter),
    ]);

    return { movies: docs.map(toRecord), total };
  }

  /**
   * Writes only the given fields in one atomic operation. Loading and saving the whole document
   * could overwrite a counter that a review changed in between.
   * Returns null when the movie does not exist. Throws DuplicateKeyError like `create`.
   */
  async update(id: string, changes: Partial<MovieFields>): Promise<MovieRecord | null> {
    try {
      const doc = await MovieModel.findByIdAndUpdate(
        id,
        { $set: changes },
        { returnDocument: 'after', runValidators: true },
      );
      return doc ? toRecord(doc) : null;
    } catch (error) {
      throw translateDuplicate(error);
    }
  }

  /**
   * Changes the rating counters in one atomic `$inc`, so changes made at the same time are all
   * counted (SPEC 4.4, D12, D13). `updatedAt` is left alone: a review is not an edit of the movie
   * (D55). Returns false when the movie does not exist.
   */
  async addToCounters(id: string, { ratingSum, reviewCount }: CounterDelta): Promise<boolean> {
    const { matchedCount } = await MovieModel.updateOne(
      { _id: id },
      { $inc: { ratingSum, reviewCount } },
      { timestamps: false },
    );
    return matchedCount === 1;
  }

  /**
   * Overwrites the counters with recomputed values, without changing `updatedAt` (D55).
   * Returns false when the movie does not exist.
   */
  async setCounters(id: string, { ratingSum, reviewCount }: CounterDelta): Promise<boolean> {
    const { matchedCount } = await MovieModel.updateOne(
      { _id: id },
      { $set: { ratingSum, reviewCount } },
      { timestamps: false },
    );
    return matchedCount === 1;
  }

  /** Returns false when the movie does not exist. */
  async delete(id: string): Promise<boolean> {
    const { deletedCount } = await MovieModel.deleteOne({ _id: id });
    return deletedCount === 1;
  }
}
