import { ConflictError, UnauthorizedError } from '../errors';
import { DuplicateKeyError } from '../repositories/DuplicateKeyError';
import type { UserRecord, UserRepository } from '../repositories/user.repository';
import { MAX_PASSWORD_BYTES, utf8Bytes, type PasswordHasher } from '../utils/password';
import type { TokenSigner } from '../utils/token';

/** What the API may show about a user: everything except the password hash. */
export type PublicUser = Omit<UserRecord, 'passwordHash'>;

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

/** The repository methods the service needs, so unit tests can pass a small fake. */
export type AuthUserRepository = Pick<UserRepository, 'create' | 'findByEmail' | 'findByUsername'>;

const DUPLICATE_MESSAGES: Record<string, string> = {
  email: 'Email is already registered',
  username: 'Username is already taken',
};

const INVALID_LOGIN = 'Invalid email or password';

// A real bcrypt hash (cost 10) of a random value nobody knows. Login compares against it when the
// email is unknown, so that case takes as long as a wrong password and the timing does not reveal
// whether the email exists (plan 02, N3). It can never match, and it is not a secret.
const DUMMY_HASH = '$2b$10$D8K/MlvuQX2qqbp6v4V7keavGKbSbOfgkmRAol2Pi5mFXPM.xg/Cy';

// An allowlist, not "everything but the hash": a field added to UserRecord later stays private
// until it is added here on purpose.
const toPublicUser = (user: UserRecord): PublicUser => ({
  id: user.id,
  username: user.username,
  email: user.email,
  role: user.role,
  createdAt: user.createdAt,
  updatedAt: user.updatedAt,
});

export class AuthService {
  constructor(
    private readonly users: AuthUserRepository,
    private readonly hasher: PasswordHasher,
    private readonly signToken: TokenSigner,
  ) {}

  /** Creates a `user` (never an admin, D5). Throws ConflictError for a taken email or username. */
  async register(input: RegisterInput): Promise<PublicUser> {
    if (await this.users.findByEmail(input.email)) {
      throw new ConflictError(DUPLICATE_MESSAGES.email);
    }
    if (await this.users.findByUsername(input.username)) {
      throw new ConflictError(DUPLICATE_MESSAGES.username);
    }

    const passwordHash = await this.hasher.hash(input.password);

    try {
      const user = await this.users.create({
        username: input.username,
        email: input.email,
        passwordHash,
        role: 'user',
      });
      return toPublicUser(user);
    } catch (error) {
      // Two registrations at the same time both pass the checks above; the unique index stops one.
      if (error instanceof DuplicateKeyError) {
        throw new ConflictError(DUPLICATE_MESSAGES[error.field] ?? 'Conflict');
      }
      throw error;
    }
  }

  /**
   * Returns an access token for the right email and password. Any mistake gives the same
   * UnauthorizedError, so the response never tells whether the email exists (SPEC 5.4).
   */
  async login(input: LoginInput): Promise<string> {
    const user = await this.users.findByEmail(input.email);
    const passwordMatches = await this.hasher.compare(input.password, user?.passwordHash ?? DUMMY_HASH);
    // bcrypt compares only the first 72 bytes, so "the right password plus anything" would match.
    // Registration never accepts a longer password, so a longer one is always wrong. The check
    // comes after the comparison so the timing stays the same (review 2, finding 1).
    const tooLong = utf8Bytes(input.password) > MAX_PASSWORD_BYTES;

    if (!user || !passwordMatches || tooLong) {
      throw new UnauthorizedError(INVALID_LOGIN);
    }

    return this.signToken({ id: user.id, role: user.role });
  }
}
