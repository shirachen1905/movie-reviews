import { Schema, model, type InferSchemaType } from 'mongoose';
import { ROLES } from '../types/auth';
import { CASE_INSENSITIVE } from './collation';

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
