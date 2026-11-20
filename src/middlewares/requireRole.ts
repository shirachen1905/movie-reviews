import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../errors';
import type { Role } from '../types/auth';

/**
 * Allows only the given roles. Role checks are middleware; ownership checks live in services.
 * It fails closed: without a user on the request the answer is 401, and a role that is not in
 * the list gets 403 without saying which role would be needed.
 */
export const requireRole = (...roles: Role[]): RequestHandler => {
  if (roles.length === 0) {
    // A programming mistake: fail at start-up instead of silently allowing nobody.
    throw new Error('requireRole needs at least one role');
  }

  return (req, _res, next) => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }

    if (!roles.includes(req.user.role)) {
      next(new ForbiddenError());
      return;
    }

    next();
  };
};
