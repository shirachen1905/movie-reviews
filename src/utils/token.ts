import jwt, { type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env';
import type { AuthUser } from '../types/auth';

/** Injected into AuthService so its unit tests do not depend on the secret. */
export type TokenSigner = (user: AuthUser) => string;

/**
 * Signs the access token that `authenticate` verifies (SPEC 6): HS256, `sub` = user id, `role`,
 * and `exp` from JWT_EXPIRES_IN. Nothing else about the user goes into the token.
 */
export const signAccessToken: TokenSigner = ({ id, role }) =>
  jwt.sign({ role }, env.JWT_SECRET, {
    algorithm: 'HS256',
    subject: id,
    // The library types this as the `ms` package's string format. env.ts already checks the
    // same format (a number and a unit, for example 1h), so the assertion only narrows the type.
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
