import { cleanName, escapeRegex, normalizeTitle } from '../../src/utils/text';

describe('cleanName', () => {
  it('trims and collapses inner spaces, and keeps the letter case', () => {
    expect(cleanName('  Denis \t  Villeneuve ')).toBe('Denis Villeneuve');
  });

  it('returns an empty string for spaces only', () => {
    expect(cleanName('   ')).toBe('');
  });
});

describe('normalizeTitle', () => {
  it.each([
    ['letter case', 'The MATRIX', 'the matrix'],
    ['spaces', '  The   Matrix ', 'the matrix'],
    ['punctuation', 'The Matrix!', 'the matrix'],
    ['punctuation between words', 'Mission: Impossible', 'mission impossible'],
    ['a dash with spaces around it', 'Dune - Part Two', 'dune part two'],
    ['a hyphen inside a word (removed, not replaced)', 'Spider-Man', 'spiderman'],
    ['Hebrew letters are kept', 'ואלס עם באשיר.', 'ואלס עם באשיר'],
    ['digits are kept', '2001: A Space Odyssey', '2001 a space odyssey'],
  ])('ignores or handles %s', (_name, title, expected) => {
    expect(normalizeTitle(title)).toBe(expected);
  });

  it('gives the same result for two Unicode forms of the same accented letter', () => {
    expect(normalizeTitle('Ame\u0301lie')).toBe(normalizeTitle('Am\u00e9lie'));
  });

  it('keeps a title made of punctuation only, so two such titles stay different', () => {
    expect(normalizeTitle(' !!! ')).toBe('!!!');
    expect(normalizeTitle('???')).toBe('???');
  });
});

describe('escapeRegex', () => {
  it('makes every special character literal', () => {
    const special = '.*+?^${}()|[]\\/-';

    expect(new RegExp(`^${escapeRegex(special)}$`).test(special)).toBe(true);
    expect(new RegExp(escapeRegex('.*')).test('anything')).toBe(false);
  });

  it('leaves ordinary text alone', () => {
    expect(escapeRegex('ואלס Bashir 8')).toBe('ואלס Bashir 8');
  });
});
