import bcrypt from 'bcrypt';

/** bcrypt work factor (plan 02, N2). Each step doubles the hashing time. */
export const BCRYPT_COST = 10;

/** bcrypt ignores everything after this many bytes, so no longer password is ever valid (SPEC D28). */
export const MAX_PASSWORD_BYTES = 72;

export const utf8Bytes = (value: string): number => Buffer.byteLength(value, 'utf8');

/** Injected into AuthService so its unit tests can run without real hashing. */
export interface PasswordHasher {
  hash: (password: string) => Promise<string>;
  compare: (password: string, hash: string) => Promise<boolean>;
}

// The password is used exactly as given: it is never trimmed (SPEC 5.5). The API limits it to
// 72 UTF-8 bytes, because bcrypt ignores everything after byte 72 (SPEC D28).
export const passwordHasher: PasswordHasher = {
  hash: (password) => bcrypt.hash(password, BCRYPT_COST),
  compare: (password, hash) => bcrypt.compare(password, hash),
};
