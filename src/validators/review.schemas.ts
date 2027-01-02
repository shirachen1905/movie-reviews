import { z } from 'zod';

// The limits of SPEC 4.3. The text is trimmed before its length is checked (plan 04, N1).
const reviewFields = {
  rating: z.number().int('Must be a whole number').min(1, 'Must be at least 1').max(5, 'Must be at most 5'),
  text: z.string().trim().min(1, 'Required').max(2000, 'Must be at most 2000 characters'),
};

/** POST /movies/:movieId/reviews. Strict: any unknown field gives 400 (D31). */
export const createReviewBodySchema = z.strictObject(reviewFields);

export type CreateReviewBody = z.infer<typeof createReviewBodySchema>;
