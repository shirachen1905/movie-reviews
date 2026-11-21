import { connectionFailureMessage, listenFailureMessage } from '../../src/utils/startupMessages';

const URI = 'mongodb://admin:SuperSecretPw@db.example.com:27017/movie-reviews';

describe('connectionFailureMessage', () => {
  it('names the error type and tells what to check', () => {
    const error = new Error('boom');
    error.name = 'MongooseServerSelectionError';

    expect(connectionFailureMessage(error)).toBe(
      'Could not connect to MongoDB (MongooseServerSelectionError). Check MONGODB_URI and that the database is running.',
    );
  });

  it('never contains the URI or the password, even when the error message does', () => {
    const error = new Error(`failed to connect to ${URI}`);

    const message = connectionFailureMessage(error);

    expect(message).not.toContain('SuperSecretPw');
    expect(message).not.toContain('admin');
    expect(message).not.toContain('mongodb://');
  });

  it('never contains the URI or the password, even when the error name does', () => {
    const error = new Error('x');
    error.name = URI;

    const message = connectionFailureMessage(error);

    expect(message).not.toContain('SuperSecretPw');
    expect(message).not.toContain('mongodb://');
    expect(message).toContain('(Error)');
  });

  it.each([['a string', URI], ['undefined', undefined], ['an object', { name: URI }]])(
    'falls back to a generic name for %s',
    (_name, thrown) => {
      const message = connectionFailureMessage(thrown);

      expect(message).toContain('(Error)');
      expect(message).not.toContain('SuperSecretPw');
    },
  );
});

describe('listenFailureMessage', () => {
  const withCode = (code: unknown): Error => Object.assign(new Error(`listen failed ${URI}`), { code });

  it('says the port is in use for EADDRINUSE', () => {
    expect(listenFailureMessage(withCode('EADDRINUSE'), 3000)).toBe(
      'Port 3000 is already in use. Stop the other process or set a different PORT.',
    );
  });

  it('names the error code for any other error', () => {
    expect(listenFailureMessage(withCode('EACCES'), 80)).toBe('Could not start the server on port 80 (EACCES).');
  });

  it.each([
    ['no code', new Error('x')],
    ['a code with unexpected characters', withCode(URI)],
    ['a non-string code', withCode(42)],
    ['a thrown string', URI],
    ['undefined', undefined],
  ])('uses "unknown" for %s and never echoes the original text', (_name, thrown) => {
    const message = listenFailureMessage(thrown, 3000);

    expect(message).toBe('Could not start the server on port 3000 (unknown).');
    expect(message).not.toContain('SuperSecretPw');
  });
});
