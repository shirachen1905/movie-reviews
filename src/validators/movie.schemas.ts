import { z } from 'zod';
import { GENRES } from '../types/movie';
import { cleanName } from '../utils/text';

const MIN_RELEASE_YEAR = 1888;
const MAX_YEARS_AHEAD = 5;

const text = (maxLength: number) =>
  z.string().trim().min(1, 'Required').max(maxLength, `Must be at most ${maxLength} characters`);

// Cleaned first, then checked, so the limit applies to the name that is stored.
const personName = z
  .string()
  .transform(cleanName)
  .pipe(z.string().min(1, 'Required').max(100, 'Must be at most 100 characters'));

const hasNoDuplicates = (values: string[]): boolean => new Set(values).size === values.length;

// The limits of SPEC 4.2.
const movieFields = {
  title: text(200),
  releaseYear: z
    .number()
    .int('Must be a whole number')
    .min(MIN_RELEASE_YEAR, `Must be ${MIN_RELEASE_YEAR} or later`)
    // Computed for every request, so the limit stays right when the year changes.
    .refine((year) => year <= new Date().getFullYear() + MAX_YEARS_AHEAD, {
      error: `Must be at most ${MAX_YEARS_AHEAD} years in the future`,
    }),
  genres: z
    .array(z.enum(GENRES))
    .min(1, 'At least one genre is required')
    .refine(hasNoDuplicates, 'Must not contain duplicates'),
  director: personName,
  cast: z
    .array(personName)
    .min(1, 'At least one name is required')
    .max(50, 'Must have at most 50 names')
    .refine((names) => hasNoDuplicates(names.map((name) => name.toLowerCase())), 'Must not contain duplicates'),
  description: text(2000),
};

/** POST /movies. Strict: counters, `createdBy` and any other unknown field give 400 (D31). */
export const createMovieBodySchema = z.strictObject(movieFields);

export type CreateMovieBody = z.infer<typeof createMovieBodySchema>;

/** PATCH /movies/:id. Every field is optional, but at least one is needed (SPEC 5.5). */
export const updateMovieBodySchema = z
  .strictObject(movieFields)
  .partial()
  .refine((body) => Object.keys(body).length > 0, 'At least one field is required');

export type UpdateMovieBody = z.infer<typeof updateMovieBodySchema>;
