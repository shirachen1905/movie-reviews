/**
 * Compares strings without letter case. Used by the username index and by every query that must
 * use that index (SPEC D46: usernames are unique ignoring letter case, stored as entered), and
 * for sorting movies by a text field.
 */
export const CASE_INSENSITIVE = { locale: 'en', strength: 2 } as const;
