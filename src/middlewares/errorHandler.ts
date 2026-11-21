import type { ErrorRequestHandler } from 'express';
import { AppError } from '../errors';

const bodyParserErrorType = (error: unknown): string | undefined => {
  if (typeof error === 'object' && error !== null && 'type' in error) {
    const { type } = error as { type: unknown };
    return typeof type === 'string' ? type : undefined;
  }
  return undefined;
};

/** Express and its libraries create errors with a 4xx `status` or `statusCode` for client mistakes. */
const isClientError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
  return [status, statusCode].some(
    (value) => typeof value === 'number' && Number.isInteger(value) && value >= 400 && value < 500,
  );
};

/**
 * The only place that builds error responses (SPEC 5.3, 5.4).
 * Must be registered after all routes and other middleware.
 */
export const errorHandler: ErrorRequestHandler = (error, _req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  const type = bodyParserErrorType(error);
  if (type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Malformed JSON body' } });
    return;
  }
  if (type === 'entity.too.large') {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Request body too large' } });
    return;
  }

  // A client mistake that Express itself reported (for example a malformed percent-encoded path).
  // SPEC 5.4 has no other 4xx code for it, and the original message can contain the client's input.
  if (isClientError(error)) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Bad request' } });
    return;
  }

  console.error(error);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
};
