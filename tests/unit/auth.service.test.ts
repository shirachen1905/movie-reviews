import { ConflictError, UnauthorizedError } from '../../src/errors';
import { DuplicateKeyError } from '../../src/repositories/DuplicateKeyError';
import type { NewUser, UserRecord } from '../../src/repositories/user.repository';
import { AuthService, type AuthUserRepository } from '../../src/services/auth.service';
import type { PasswordHasher } from '../../src/utils/password';
import type { TokenSigner } from '../../src/utils/token';

const STORED: UserRecord = {
  id: '6740aa00aa00aa00aa00aa01',
  username: 'movie_fan',
  email: 'fan@example.com',
  passwordHash: 'hashed:correct horse',
  role: 'user',
  createdAt: new Date('2026-11-23T10:00:00Z'),
  updatedAt: new Date('2026-11-23T10:00:00Z'),
};

const INPUT = { username: 'movie_fan', email: 'fan@example.com', password: 'correct horse' };

type FindUser = Promise<UserRecord | null>;

const makeRepository = (): jest.Mocked<AuthUserRepository> => ({
  create: jest.fn(async (data: NewUser) => ({ ...STORED, ...data, role: data.role ?? 'user' })),
  findByEmail: jest.fn<FindUser, [string]>(async () => null),
  findByUsername: jest.fn<FindUser, [string]>(async () => null),
});

// A fake hasher that is easy to read in assertions; the real one is tested in password.test.ts.
const makeHasher = (): jest.Mocked<PasswordHasher> => ({
  hash: jest.fn(async (password: string) => `hashed:${password}`),
  compare: jest.fn(async (password: string, hash: string) => hash === `hashed:${password}`),
});

const makeService = () => {
  const users = makeRepository();
  const hasher = makeHasher();
  const signToken = jest.fn<string, Parameters<TokenSigner>>(() => 'signed-token');
  return { service: new AuthService(users, hasher, signToken), users, hasher, signToken };
};

describe('AuthService.register', () => {
  it('stores the hash, never the password, and always the role "user"', async () => {
    const { service, users, hasher } = makeService();

    await service.register(INPUT);

    expect(hasher.hash).toHaveBeenCalledWith('correct horse');
    expect(users.create).toHaveBeenCalledWith({
      username: 'movie_fan',
      email: 'fan@example.com',
      passwordHash: 'hashed:correct horse',
      role: 'user',
    });
  });

  it('returns the user without the password hash', async () => {
    const { service } = makeService();

    const user = await service.register(INPUT);

    expect(user).not.toHaveProperty('passwordHash');
    expect(user).toEqual({
      id: STORED.id,
      username: 'movie_fan',
      email: 'fan@example.com',
      role: 'user',
      createdAt: STORED.createdAt,
      updatedAt: STORED.updatedAt,
    });
  });

  it('throws ConflictError and creates nothing when the email is registered', async () => {
    const { service, users } = makeService();
    users.findByEmail.mockResolvedValue(STORED);

    await expect(service.register(INPUT)).rejects.toEqual(new ConflictError('Email is already registered'));
    expect(users.create).not.toHaveBeenCalled();
  });

  it('throws ConflictError and creates nothing when the username is taken', async () => {
    const { service, users } = makeService();
    users.findByUsername.mockResolvedValue(STORED);

    await expect(service.register(INPUT)).rejects.toEqual(new ConflictError('Username is already taken'));
    expect(users.create).not.toHaveBeenCalled();
  });

  it.each([
    ['email', 'Email is already registered'],
    ['username', 'Username is already taken'],
    ['something_else', 'Conflict'],
  ])('turns a DuplicateKeyError("%s") from a race into ConflictError', async (field, message) => {
    const { service, users } = makeService();
    users.create.mockRejectedValue(new DuplicateKeyError(field));

    const attempt = service.register(INPUT);

    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toMatchObject({ message });
  });

  it('passes on any other repository error unchanged', async () => {
    const { service, users } = makeService();
    const failure = new Error('database down');
    users.create.mockRejectedValue(failure);

    await expect(service.register(INPUT)).rejects.toBe(failure);
  });
});

describe('AuthService.login', () => {
  const CREDENTIALS = { email: 'fan@example.com', password: 'correct horse' };
  const INVALID_LOGIN = new UnauthorizedError('Invalid email or password');

  it('returns the token signed with the user id and role, and nothing else', async () => {
    const { service, users, signToken } = makeService();
    users.findByEmail.mockResolvedValue({ ...STORED, role: 'admin' });

    await expect(service.login(CREDENTIALS)).resolves.toBe('signed-token');
    expect(users.findByEmail).toHaveBeenCalledWith('fan@example.com');
    expect(signToken).toHaveBeenCalledWith({ id: STORED.id, role: 'admin' });
  });

  it('throws UnauthorizedError for a wrong password and signs nothing', async () => {
    const { service, users, signToken } = makeService();
    users.findByEmail.mockResolvedValue(STORED);

    await expect(service.login({ ...CREDENTIALS, password: 'wrong horse' })).rejects.toEqual(INVALID_LOGIN);
    expect(signToken).not.toHaveBeenCalled();
  });

  it('throws the same UnauthorizedError for an unknown email', async () => {
    const { service, signToken } = makeService();

    await expect(service.login(CREDENTIALS)).rejects.toEqual(INVALID_LOGIN);
    expect(signToken).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedError for a password over 72 bytes even if the hasher says it matches (review 2, finding 1)', async () => {
    const { service, users, hasher, signToken } = makeService();
    users.findByEmail.mockResolvedValue(STORED);
    // Like bcrypt, which compares only the first 72 bytes.
    hasher.compare.mockResolvedValue(true);

    await expect(service.login({ ...CREDENTIALS, password: 'p'.repeat(73) })).rejects.toEqual(INVALID_LOGIN);
    expect(signToken).not.toHaveBeenCalled();
  });

  it('accepts a password of exactly 72 bytes', async () => {
    const { service, users, hasher } = makeService();
    users.findByEmail.mockResolvedValue(STORED);
    hasher.compare.mockResolvedValue(true);

    await expect(service.login({ ...CREDENTIALS, password: 'א'.repeat(36) })).resolves.toBe('signed-token');
  });

  it('still runs the comparison for a password over 72 bytes, so the timing is the same', async () => {
    const { service, users, hasher } = makeService();
    users.findByEmail.mockResolvedValue(STORED);

    await expect(service.login({ ...CREDENTIALS, password: 'p'.repeat(73) })).rejects.toBeInstanceOf(UnauthorizedError);
    expect(hasher.compare).toHaveBeenCalledTimes(1);
  });

  it('still compares the password against a real cost-10 bcrypt hash when the email is unknown (N3)', async () => {
    const { service, hasher } = makeService();

    await expect(service.login(CREDENTIALS)).rejects.toBeInstanceOf(UnauthorizedError);

    expect(hasher.compare).toHaveBeenCalledTimes(1);
    expect(hasher.compare).toHaveBeenCalledWith('correct horse', expect.stringMatching(/^\$2b\$10\$[./A-Za-z0-9]{53}$/));
  });
});
