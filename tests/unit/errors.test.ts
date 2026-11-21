import {
  AppError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from '../../src/errors';

describe('error classes', () => {
  it.each([
    ['ConflictError', new ConflictError('exists'), 409, 'CONFLICT'],
    ['ForbiddenError', new ForbiddenError('no'), 403, 'FORBIDDEN'],
    ['NotFoundError', new NotFoundError('missing'), 404, 'NOT_FOUND'],
    ['UnauthorizedError', new UnauthorizedError('who'), 401, 'UNAUTHORIZED'],
    ['ValidationError', new ValidationError([{ field: 'a', message: 'bad' }]), 400, 'VALIDATION_ERROR'],
  ])('%s has the right status code and code', (_name, error, statusCode, code) => {
    expect(error.statusCode).toBe(statusCode);
    expect(error.code).toBe(code);
  });

  it('keeps the message', () => {
    expect(new NotFoundError('Movie not found').message).toBe('Movie not found');
  });

  it.each([
    ['ConflictError', new ConflictError(), 'Conflict'],
    ['ForbiddenError', new ForbiddenError(), 'Forbidden'],
    ['NotFoundError', new NotFoundError(), 'Resource not found'],
    ['UnauthorizedError', new UnauthorizedError(), 'Authentication required'],
  ])('%s has a default message', (_name, error, message) => {
    expect(error.message).toBe(message);
  });

  it('ValidationError keeps its details and has a default message', () => {
    const details = [{ field: 'title', message: 'Required' }];
    const error = new ValidationError(details);

    expect(error.details).toEqual(details);
    expect(error.message).toBe('Validation failed');
  });

  it('only ValidationError carries details', () => {
    expect(new NotFoundError('x').details).toBeUndefined();
    expect(new ForbiddenError('x').details).toBeUndefined();
  });

  it('every class is an AppError and an Error', () => {
    for (const error of [
      new ConflictError('x'),
      new ForbiddenError('x'),
      new NotFoundError('x'),
      new UnauthorizedError('x'),
      new ValidationError([]),
    ]) {
      expect(error).toBeInstanceOf(AppError);
      expect(error).toBeInstanceOf(Error);
    }
  });
});
