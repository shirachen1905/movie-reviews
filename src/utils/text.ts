const collapseSpaces = (value: string): string => value.trim().replace(/\s+/g, ' ');

/** Cleans a person's name: no spaces at the ends, single inner spaces, letter case kept (SPEC D7). */
export const cleanName = (name: string): string => collapseSpaces(name);

/**
 * The form of a title that is compared to find duplicates (SPEC 4.2, D8): lowercase, single
 * spaces, no punctuation. Letters of every language are kept.
 */
export const normalizeTitle = (title: string): string => {
  // NFC: the same accented letter can be written as one or as two Unicode characters.
  const lowercase = collapseSpaces(title.normalize('NFC').toLowerCase());
  const withoutPunctuation = collapseSpaces(lowercase.replace(/\p{P}/gu, ''));

  // A title such as "!!!" would become empty, and all such titles would count as duplicates.
  return withoutPunctuation || lowercase;
};

/** Makes user text safe to use inside a regular expression: every character is literal (SPEC 5.2). */
export const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
