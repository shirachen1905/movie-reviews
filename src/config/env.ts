import { z } from 'zod';

type RawEnv = Record<string, string | undefined>;

const DEFAULTS = {
  PORT: '3000',
  NODE_ENV: 'development',
  JWT_EXPIRES_IN: '1h',
} as const;

const PORT_MESSAGE = 'must be an integer from 1 to 65535';

// Every message is written by hand on purpose: the error must name the variable and the rule,
// and never contain the value (JWT_SECRET and the password in MONGODB_URI are secrets).
const envSchema = z.object({
  PORT: z
    .string()
    .regex(/^\d+$/, PORT_MESSAGE)
    .transform(Number)
    .refine((port) => port >= 1 && port <= 65535, PORT_MESSAGE),
  NODE_ENV: z.enum(['development', 'test', 'production'], {
    error: 'must be one of development, test, production',
  }),
  MONGODB_URI: z.string({ error: 'is required' }).min(1, 'is required'),
  JWT_SECRET: z
    .string({ error: 'is required and must be at least 32 characters' })
    .min(32, 'must be at least 32 characters'),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+(\.\d+)?(ms|s|m|h|d|w|y)$/, 'must be a number with a unit, for example 1h, 30m or 7d'),
});

export type Env = z.infer<typeof envSchema>;

/** An empty or whitespace-only value counts as not set. */
const valueOf = (raw: RawEnv, name: string): string | undefined => {
  const value = raw[name];
  return value === undefined || value.trim() === '' ? undefined : value;
};

/**
 * Validates the environment and applies the defaults. Pure: it reads only its argument.
 * Throws one Error that names every invalid variable and the rule it broke, never the values.
 */
export const parseEnv = (raw: RawEnv): Env => {
  const result = envSchema.safeParse({
    PORT: valueOf(raw, 'PORT') ?? DEFAULTS.PORT,
    NODE_ENV: valueOf(raw, 'NODE_ENV') ?? DEFAULTS.NODE_ENV,
    MONGODB_URI: valueOf(raw, 'MONGODB_URI'),
    JWT_SECRET: valueOf(raw, 'JWT_SECRET'),
    JWT_EXPIRES_IN: valueOf(raw, 'JWT_EXPIRES_IN') ?? DEFAULTS.JWT_EXPIRES_IN,
  });

  if (!result.success) {
    const problems = result.error.issues.map((issue) => `${String(issue.path[0])} ${issue.message}`);
    throw new Error(`Invalid environment variables: ${problems.join('; ')}`);
  }

  return result.data;
};

/** Parsed once, when this module is first imported, so a bad environment stops the app at start-up. */
export const env: Env = parseEnv(process.env);
