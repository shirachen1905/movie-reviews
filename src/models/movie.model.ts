import { Schema, model, type InferSchemaType } from 'mongoose';
import { GENRES } from '../types/movie';

// The API validates every field with Zod (SPEC 5.5). The schema is a safety net only: required
// fields, the genre enum and the unique index.
const movieSchema = new Schema(
  {
    title: { type: String, required: true },
    titleNormalized: { type: String, required: true },
    releaseYear: { type: Number, required: true },
    genres: { type: [{ type: String, enum: GENRES, required: true }], required: true },
    director: { type: String, required: true },
    cast: { type: [{ type: String, required: true }], required: true },
    description: { type: String, required: true },
    // Counters kept by the review operations with $inc (SPEC 4.4). The average is never stored.
    ratingSum: { type: Number, required: true, default: 0 },
    reviewCount: { type: Number, required: true, default: 0 },
    // Audit only; not used for permissions (SPEC D9).
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);

// The real guarantee against duplicates, also for two requests at the same time (SPEC D8).
movieSchema.index({ titleNormalized: 1, releaseYear: 1 }, { unique: true });

export type MovieDocument = InferSchemaType<typeof movieSchema>;

export const MovieModel = model('Movie', movieSchema);
