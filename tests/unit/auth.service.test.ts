import { ConflictError } from '../../src/errors';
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
