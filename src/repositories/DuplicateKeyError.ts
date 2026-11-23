/**
 * Thrown by a repository when a unique index rejects a write. `field` names the indexed field.
 * It is not an AppError on purpose: services decide what a duplicate means for the API.
 */
export class DuplicateKeyError extends Error {
  constructor(public readonly field: string) {
    super(`Duplicate value for ${field}`);
    this.name = 'DuplicateKeyError';
  }
}

const DUPLICATE_KEY_CODE = 11000;

/** Returns the field of a MongoDB duplicate-key error, or undefined for any other error. */
export const duplicateKeyField = (error: unknown): string | undefined => {
  if (typeof error !== 'object' || error === null) {
    return undefined;
  }

  const { code, keyPattern } = error as { code?: unknown; keyPattern?: unknown };
  if (code !== DUPLICATE_KEY_CODE || typeof keyPattern !== 'object' || keyPattern === null) {
    return undefined;
  }

  return Object.keys(keyPattern)[0];
};
