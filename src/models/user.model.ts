import { Schema, model, type InferSchemaType } from 'mongoose';
import { ROLES } from '../types/auth';

/**
 * Compares strings without letter case. Used by the username index and by every query that must
 * use that index (SPEC D46: usernames are unique ignoring letter case, stored as entered).
 */
export const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;

// The API validates every field with Zod (SPEC 5.5). The schema is a safety net only: required
// fields, the role enum, lowercase email and the unique indexes, which are the real guarantee
// against duplicates, also for two registrations at the same time.
const userSchema = new Schema(
  {
    username: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ROLES, required: true, default: 'user' },
  },
  { timestamps: true },
);

userSchema.index({ username: 1 }, { unique: true, collation: CASE_INSENSITIVE });

export type UserDocument = InferSchemaType<typeof userSchema>;

export const UserModel = model('User', userSchema);
