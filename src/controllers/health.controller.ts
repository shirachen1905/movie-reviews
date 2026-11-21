import type { RequestHandler } from 'express';

/**
 * Infrastructure endpoint (SPEC D42): no service, no repository, no database call.
 * It only shows that the process answers.
 */
export const getHealth: RequestHandler = (_req, res) => {
  res.status(200).json({ status: 'ok' });
};
