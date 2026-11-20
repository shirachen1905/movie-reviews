import type { RequestHandler } from 'express';
import { NotFoundError } from '../errors';

/** Runs after all routes: anything that reaches it matched no route. */
export const notFound: RequestHandler = (_req, _res, next) => {
  next(new NotFoundError('Route not found'));
};
