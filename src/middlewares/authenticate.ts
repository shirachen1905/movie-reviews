import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { UnauthorizedError } from '../errors';
import { ROLES, type AuthUser, type Role } from '../types/auth';

const BEARER = /^Bearer\s+(\S+)$/i;

const isRole = (value: unknown): value is Role =>
  typeof value === 'string' && (ROLES as readonly string[]).includes(value);

/**
 * Returns the user described by a valid token, or undefined for any problem.
 * The reason is deliberately thrown away: the client must not learn why a token failed,
 * and the library's error message must never reach the response.
 */
const userFromToken = (token: string): AuthUser | undefined => {
  try {
    // The algorithm is pinned: a token signed with another algorithm, including "none", fails.
    const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
    if (typeof payload === 'string') {
      return undefined;
    }

    const { sub, role, exp } = payload;
    // A token without `exp` would never expire (SPEC 6: lifetime 1 hour), so it is refused too.
    if (typeof sub !== 'string' || sub === '' || !isRole(role) || typeof exp !== 'number') {
      return undefined;
    }

    return { id: sub, role };
  } catch {
    return undefined;
  }
};

/**
 * Reads `Authorization: Bearer <token>` and sets `req.user` (SPEC 6).
 * The signed token is trusted: there is no database lookup.
 * Every failure gives the same 401, with one generic message.
 */
export const authenticate: RequestHandler = (req, _res, next) => {
  const match = BEARER.exec(req.headers.authorization ?? '');
  const user = match ? userFromToken(match[1]) : undefined;

  if (!user) {
    next(new UnauthorizedError());
    return;
  }

  req.user = user;
  next();
};
