import { z } from 'zod';
import { paginationFields } from './common.schemas';

// The limits of SPEC 4.3. The text is trimmed before its length is checked (plan 04, N1).
const reviewFields = {
  rating: z.number().int('Must be a whole number').min(1, 'Must be at least 1').max(5, 'Must be at most 5'),
  text: z.string().trim().min(1, 'Required').max(2000, 'Must be at most 2000 characters'),
};

/** POST /movies/:movieId/reviews. Strict: any unknown field gives 400 (D31). */
export const createReviewBodySchema = z.strictObject(reviewFields);

export type CreateReviewBody = z.infer<typeof createReviewBodySchema>;

/** PATCH /reviews/:id. Only these two can change (D52), and at least one is needed (SPEC 5.5). */
export const updateReviewBodySchema = z
  .strictObject(reviewFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'At least one field is required');

export type UpdateReviewBody = z.infer<typeof updateReviewBodySchema>;

/** GET /movies/:movieId/reviews. Only `page` and `limit`: the order is fixed, newest first (D56). */
export const listReviewsQuerySchema = z.strictObject(paginationFields);

export type ListReviewsQuery = z.infer<typeof listReviewsQuerySchema>;
