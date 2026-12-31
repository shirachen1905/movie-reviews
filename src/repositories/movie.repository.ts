import type { HydratedDocument } from 'mongoose';
import { MovieModel, type MovieDocument } from '../models/movie.model';
import type { Genre } from '../types/movie';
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

const toRecord = (doc: HydratedDocument<MovieDocument>): MovieRecord => ({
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

  /** Returns false when the movie does not exist. */
  async delete(id: string): Promise<boolean> {
    const { deletedCount } = await MovieModel.deleteOne({ _id: id });
    return deletedCount === 1;
  }
}
