import { ConflictError } from '../errors';
import { DuplicateKeyError } from '../repositories/DuplicateKeyError';
import type { UserRecord, UserRepository } from '../repositories/user.repository';
import type { PasswordHasher } from '../utils/password';
import type { TokenSigner } from '../utils/token';

/** What the API may show about a user: everything except the password hash. */
export type PublicUser = Omit<UserRecord, 'passwordHash'>;

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
}

/** The repository methods the service needs, so unit tests can pass a small fake. */
export type AuthUserRepository = Pick<UserRepository, 'create' | 'findByEmail' | 'findByUsername'>;

const DUPLICATE_MESSAGES: Record<string, string> = {
  email: 'Email is already registered',
  username: 'Username is already taken',
};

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
}
