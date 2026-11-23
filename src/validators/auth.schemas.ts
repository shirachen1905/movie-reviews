import { z } from 'zod';
import { MAX_PASSWORD_BYTES, utf8Bytes } from '../utils/password';

const MIN_PASSWORD_BYTES = 8;

// bcrypt reads only the first 72 bytes, so the limit is in UTF-8 bytes, not characters
// (SPEC 5.5, D28). For plain English text the two are the same. Never trimmed.
const password = z
  .string()
  .refine(
    (value) => utf8Bytes(value) >= MIN_PASSWORD_BYTES && utf8Bytes(value) <= MAX_PASSWORD_BYTES,
    `Must be ${MIN_PASSWORD_BYTES} to ${MAX_PASSWORD_BYTES} bytes`,
  );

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

/**
 * POST /auth/login. Loose on purpose (plan 02, N4): only non-empty strings are required, and the
 * registration rules are not repeated, so a wrong value gives 401 rather than revealing the
 * password policy. The email is normalized like at registration so letter case does not matter.
 */
export const loginBodySchema = z.strictObject({
  email: z.string().trim().toLowerCase().min(1, 'Required'),
  password: z.string().min(1, 'Required'),
});

export type LoginBody = z.infer<typeof loginBodySchema>;
