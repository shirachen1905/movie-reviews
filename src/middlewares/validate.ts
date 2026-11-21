import type { RequestHandler } from 'express';
import type { ZodError, ZodType } from 'zod';
import { ValidationError, type ErrorDetail } from '../errors';

type Source = 'body' | 'params' | 'query';

type Schemas = Partial<Record<Source, ZodType>>;

const SOURCES: Source[] = ['body', 'params', 'query'];

/**
 * Turns Zod issues into the API's `details` (SPEC 5.3).
 * `field` is the dotted path without a source prefix. An unknown key is reported once per key.
 * When the whole value is invalid there is no path, so the source name is used.
 */
const toDetails = (source: Source, issues: ZodError['issues']): ErrorDetail[] =>
  issues.flatMap((issue) => {
    const path = issue.path.map(String);

    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) => ({ field: [...path, key].join('.'), message: 'Unknown field' }));
    }

    return [{ field: path.length > 0 ? path.join('.') : source, message: issue.message }];
  });

/**
 * Validates body, path parameters and query with Zod (SPEC 5.5).
 * On success the request values are replaced by the parsed ones; on failure the problems of
 * all sources are reported together as one ValidationError (400).
 * Strictness is decided by the schema: body schemas use z.strictObject so unknown fields fail.
 */
export const validate =
  (schemas: Schemas): RequestHandler =>
  (req, _res, next) => {
    const parsed: Partial<Record<Source, unknown>> = {};
    const details: ErrorDetail[] = [];

    for (const source of SOURCES) {
      const schema = schemas[source];
      if (!schema) {
        continue;
      }

      const result = schema.safeParse(req[source]);
      if (result.success) {
        parsed[source] = result.data;
      } else {
        details.push(...toDetails(source, result.error.issues));
      }
    }

    if (details.length > 0) {
      next(new ValidationError(details));
      return;
    }

    Object.assign(req, parsed);
    next();
  };
