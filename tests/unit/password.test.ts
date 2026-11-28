import { BCRYPT_COST, passwordHasher } from '../../src/utils/password';

describe('passwordHasher', () => {
  it('uses bcrypt with the agreed cost factor', async () => {
    const hash = await passwordHasher.hash('correct horse');

    expect(BCRYPT_COST).toBe(10);
    expect(hash).toMatch(/^\$2b\$10\$/);
    expect(hash).not.toContain('correct horse');
  });

  it('gives a different hash each time (random salt)', async () => {
    const [first, second] = await Promise.all([
      passwordHasher.hash('correct horse'),
      passwordHasher.hash('correct horse'),
    ]);

    expect(first).not.toBe(second);
  });

  it('accepts the right password and rejects a wrong one', async () => {
    const hash = await passwordHasher.hash('correct horse');

    await expect(passwordHasher.compare('correct horse', hash)).resolves.toBe(true);
    await expect(passwordHasher.compare('correct horsf', hash)).resolves.toBe(false);
  });

  it('does not trim: spaces are part of the password (SPEC 5.5)', async () => {
    const hash = await passwordHasher.hash('  spaced out  ');

    await expect(passwordHasher.compare('  spaced out  ', hash)).resolves.toBe(true);
    await expect(passwordHasher.compare('spaced out', hash)).resolves.toBe(false);
  });

  it('works with non-English characters', async () => {
    const hash = await passwordHasher.hash('סיסמה-סודית');

    await expect(passwordHasher.compare('סיסמה-סודית', hash)).resolves.toBe(true);
  });
});
