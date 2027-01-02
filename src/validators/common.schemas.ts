import { z } from 'zod';

/** Path parameters of routes with `/:id`. Mongoose alone also accepts any 12-character string. */
export const idParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid id'),
});

export type IdParams = z.infer<typeof idParamsSchema>;

/** Path parameters of routes under `/movies/:movieId`. */
export const movieIdParamsSchema = z.object({ movieId: idParamsSchema.shape.id });

/** Query values arrive as text. Only plain digits are accepted, so "1.5", "1e3" and "" fail. */
export const queryInteger = z.string().regex(/^\d+$/, 'Must be a whole number').transform(Number);

// Without a limit, a huge page number makes MongoDB fail (its skip value overflows).
const MAX_PAGE = 1_000_000;
const MAX_LIMIT = 100;

/** `page` and `limit` of every list (SPEC 5.2, D19). */
export const paginationFields = {
  page: queryInteger
    .pipe(z.number().min(1, 'Must be at least 1').max(MAX_PAGE, `Must be at most ${MAX_PAGE}`))
    .default(1),
  limit: queryInteger
    .pipe(z.number().min(1, 'Must be at least 1').max(MAX_LIMIT, `Must be at most ${MAX_LIMIT}`))
    .default(10),
};
