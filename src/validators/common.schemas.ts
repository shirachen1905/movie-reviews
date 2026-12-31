import { z } from 'zod';

/** Path parameters of routes with `/:id`. Mongoose alone also accepts any 12-character string. */
export const idParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Must be a valid id'),
});

export type IdParams = z.infer<typeof idParamsSchema>;
