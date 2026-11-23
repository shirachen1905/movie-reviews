import { z } from 'zod';

const utf8Bytes = (value: string): number => Buffer.byteLength(value, 'utf8');

// bcrypt reads only the first 72 bytes, so the limit is in UTF-8 bytes, not characters
// (SPEC 5.5, D28). For plain English text the two are the same. Never trimmed.
const password = z
  .string()
  .refine((value) => utf8Bytes(value) >= 8 && utf8Bytes(value) <= 72, 'Must be 8 to 72 bytes');

/** POST /auth/register. Strict: `role` and any other unknown field give 400 (D5, D31). */
export const registerBodySchema = z.strictObject({
  username: z
    .string()
    .regex(/^[A-Za-z0-9_]{3,30}$/, 'Must be 3 to 30 characters: English letters, digits or underscore'),
  // Trimmed and lowercased first (plan 02, N1), then checked.
  email: z.string().trim().toLowerCase().pipe(z.email('Must be a valid email').max(254, 'Must be at most 254 characters')),
  password,
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
