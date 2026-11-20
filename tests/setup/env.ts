// Jest setupFiles: gives every test file a valid environment before any module is imported.
// config/env.ts validates process.env when it is first imported, so this must run first.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/movie-reviews-test';
// The secret must be at least 32 characters, even in tests.
process.env.JWT_SECRET = 'test-secret-only-for-jest-0123456789abcdef';
process.env.JWT_EXPIRES_IN = '1h';
delete process.env.PORT;
