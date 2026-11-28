import { DuplicateKeyError, duplicateKeyField } from '../../src/repositories/DuplicateKeyError';

describe('duplicateKeyField', () => {
  it('returns the field of a MongoDB duplicate-key error', () => {
    expect(duplicateKeyField({ code: 11000, keyPattern: { email: 1 } })).toBe('email');
  });

  it.each([
    ['another error code', { code: 121, keyPattern: { email: 1 } }],
    ['a duplicate-key error without keyPattern', { code: 11000 }],
    ['a plain Error', new Error('boom')],
    ['null', null],
    ['a string', 'E11000'],
  ])('returns undefined for %s', (_name, error) => {
    expect(duplicateKeyField(error)).toBeUndefined();
  });
});

describe('DuplicateKeyError', () => {
  it('keeps the field and is an Error', () => {
    const error = new DuplicateKeyError('username');

    expect(error.field).toBe('username');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DuplicateKeyError');
  });
});
