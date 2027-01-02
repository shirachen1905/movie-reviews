import { Schema, model, type InferSchemaType } from 'mongoose';

// The API validates every field with Zod (SPEC 5.5). The schema is a safety net only: required
// fields and the unique index.
const reviewSchema = new Schema(
  {
    movie: { type: Schema.Types.ObjectId, ref: 'Movie', required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    rating: { type: Number, required: true },
    text: { type: String, required: true },
  },
  { timestamps: true },
);

// One review per user per movie, also for two requests at the same time (SPEC 4.3).
reviewSchema.index({ movie: 1, user: 1 }, { unique: true });
// For the list of one movie's reviews, newest first.
reviewSchema.index({ movie: 1, createdAt: -1, _id: -1 });

export type ReviewDocument = InferSchemaType<typeof reviewSchema>;

export const ReviewModel = model('Review', reviewSchema);
