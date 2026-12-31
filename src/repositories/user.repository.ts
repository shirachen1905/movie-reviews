import type { HydratedDocument } from 'mongoose';
import { CASE_INSENSITIVE } from '../models/collation';
import { UserModel, type UserDocument } from '../models/user.model';
import type { Role } from '../types/auth';
import { DuplicateKeyError, duplicateKeyField } from './DuplicateKeyError';

/** A stored user as the rest of the code sees it: a plain object, never a Mongoose document. */
export interface UserRecord {
  id: string;
  username: string;
  email: string;
  passwordHash: string;
  role: Role;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewUser {
  username: string;
  email: string;
  passwordHash: string;
  role?: Role;
}

const toRecord = (doc: HydratedDocument<UserDocument>): UserRecord => ({
  id: doc._id.toString(),
  username: doc.username,
  email: doc.email,
  passwordHash: doc.passwordHash,
  role: doc.role,
  createdAt: doc.createdAt,
  updatedAt: doc.updatedAt,
});

/** The only place that reads or writes users in MongoDB. */
export class UserRepository {
  /** Throws DuplicateKeyError when the email or the username (ignoring letter case) exists. */
  async create(data: NewUser): Promise<UserRecord> {
    try {
      return toRecord(await UserModel.create(data));
    } catch (error) {
      const field = duplicateKeyField(error);
      if (field) {
        throw new DuplicateKeyError(field);
      }
      throw error;
    }
  }

  async findByEmail(email: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ email });
    return doc ? toRecord(doc) : null;
  }

  /** Ignores letter case, like the unique index (SPEC D46). */
  async findByUsername(username: string): Promise<UserRecord | null> {
    const doc = await UserModel.findOne({ username }).collation(CASE_INSENSITIVE);
    return doc ? toRecord(doc) : null;
  }
}
