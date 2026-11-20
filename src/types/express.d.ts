import type { AuthUser } from './auth';

declare global {
  namespace Express {
    interface Request {
      /** Set by `authenticate`. Undefined on routes that do not use it. */
      user?: AuthUser;
    }
  }
}
