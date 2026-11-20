import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { env, parseEnv } from '../../src/config/env';

const SECRET_32 = 'a'.repeat(32);
const valid = { MONGODB_URI: 'mongodb://127.0.0.1:27017/test', JWT_SECRET: SECRET_32 };

const messageOf = (raw: Record<string, string | undefined>): string => {
  try {
    parseEnv(raw);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('parseEnv did not throw');
};

describe('parseEnv', () => {
  it('applies the defaults when only the required variables are given', () => {
    expect(parseEnv(valid)).toEqual({
      PORT: 3000,
      NODE_ENV: 'development',
      MONGODB_URI: valid.MONGODB_URI,
      JWT_SECRET: SECRET_32,
      JWT_EXPIRES_IN: '1h',
    });
  });

  it('uses the given values instead of the defaults', () => {
    expect(
      parseEnv({
        PORT: '4000',
        NODE_ENV: 'production',
        MONGODB_URI: 'mongodb://db:27017/prod',
        JWT_SECRET: 'b'.repeat(40),
        JWT_EXPIRES_IN: '30m',
      }),
    ).toEqual({
      PORT: 4000,
      NODE_ENV: 'production',
      MONGODB_URI: 'mongodb://db:27017/prod',
      JWT_SECRET: 'b'.repeat(40),
      JWT_EXPIRES_IN: '30m',
    });
  });

  it('ignores unrelated variables', () => {
    expect(parseEnv({ ...valid, PATH: '/usr/bin', HOME: '/home/x' })).not.toHaveProperty('PATH');
  });

  describe('required variables', () => {
    it('throws when MONGODB_URI is missing and names it', () => {
      expect(messageOf({ JWT_SECRET: SECRET_32 })).toContain('MONGODB_URI');
    });

    it('throws when JWT_SECRET is missing and names it', () => {
      expect(messageOf({ MONGODB_URI: valid.MONGODB_URI })).toContain('JWT_SECRET');
    });

    it('treats an empty or whitespace-only value as missing', () => {
      expect(messageOf({ ...valid, MONGODB_URI: '' })).toContain('MONGODB_URI');
      expect(messageOf({ ...valid, JWT_SECRET: '   ' })).toContain('JWT_SECRET');
    });
  });

  describe('JWT_SECRET length', () => {
    it('rejects 31 characters', () => {
      expect(messageOf({ ...valid, JWT_SECRET: 'a'.repeat(31) })).toContain('JWT_SECRET');
    });

    it('accepts 32 characters', () => {
      expect(parseEnv({ ...valid, JWT_SECRET: 'a'.repeat(32) }).JWT_SECRET).toHaveLength(32);
    });
  });

  describe('PORT', () => {
    it.each(['abc', '0', '65536', '3000.5', '-1', '80 80', '1e3'])('rejects %s', (port) => {
      expect(messageOf({ ...valid, PORT: port })).toContain('PORT');
    });

    it.each([
      ['1', 1],
      ['3000', 3000],
      ['65535', 65535],
    ])('accepts %s', (port, expected) => {
      expect(parseEnv({ ...valid, PORT: port }).PORT).toBe(expected);
    });

    it('uses the default when PORT is empty', () => {
      expect(parseEnv({ ...valid, PORT: '' }).PORT).toBe(3000);
    });
  });

  describe('NODE_ENV', () => {
    it.each(['development', 'test', 'production'])('accepts %s', (nodeEnv) => {
      expect(parseEnv({ ...valid, NODE_ENV: nodeEnv }).NODE_ENV).toBe(nodeEnv);
    });

    it.each(['staging', 'Production', 'prod'])('rejects %s', (nodeEnv) => {
      expect(messageOf({ ...valid, NODE_ENV: nodeEnv })).toContain('NODE_ENV');
    });
  });

  describe('JWT_EXPIRES_IN', () => {
    it.each(['1h', '30m', '7d', '3600s', '1.5h', '500ms', '2w'])('accepts %s', (value) => {
      expect(parseEnv({ ...valid, JWT_EXPIRES_IN: value }).JWT_EXPIRES_IN).toBe(value);
    });

    it.each(['3600', 'forever', '-1h', '1 hour', 'h', '1x'])('rejects %s', (value) => {
      expect(messageOf({ ...valid, JWT_EXPIRES_IN: value })).toContain('JWT_EXPIRES_IN');
    });
  });

  describe('error message', () => {
    it('names every invalid variable in one error', () => {
      const message = messageOf({ PORT: 'abc', NODE_ENV: 'staging', JWT_EXPIRES_IN: 'soon' });

      for (const name of ['PORT', 'NODE_ENV', 'MONGODB_URI', 'JWT_SECRET', 'JWT_EXPIRES_IN']) {
        expect(message).toContain(name);
      }
    });

    it('never contains the values of the variables', () => {
      const message = messageOf({
        PORT: 'not-a-port-7788',
        NODE_ENV: 'staging-9911',
        MONGODB_URI: 'mongodb://admin:p4ssw0rd-secret@host/db',
        JWT_SECRET: 'too-short-secret-value',
        JWT_EXPIRES_IN: 'soon-5544',
      });

      for (const leaked of ['7788', '9911', 'p4ssw0rd-secret', 'admin', 'too-short-secret-value', '5544']) {
        expect(message).not.toContain(leaked);
      }
    });
  });

  describe('purity', () => {
    it('reads only its argument, never process.env', () => {
      // tests/setup/env.ts has put a valid environment into process.env.
      expect(process.env.JWT_SECRET).toBeDefined();
      expect(() => parseEnv({})).toThrow();
    });

    it('does not change its argument', () => {
      const raw = Object.freeze({ ...valid, PORT: '4000' });

      expect(() => parseEnv(raw)).not.toThrow();
      expect(raw).toEqual({ ...valid, PORT: '4000' });
    });
  });
});

describe('env', () => {
  it('is parsed from process.env as prepared by tests/setup/env.ts', () => {
    expect(env.NODE_ENV).toBe('test');
    expect(env.PORT).toBe(3000);
    expect(env.MONGODB_URI).toBe(process.env.MONGODB_URI);
    expect(env.JWT_SECRET).toBe(process.env.JWT_SECRET);
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(32);
    expect(env.JWT_EXPIRES_IN).toBe('1h');
  });
});

describe('.env.example', () => {
  const parseExample = (): Record<string, string> => {
    const content = readFileSync(join(__dirname, '../../.env.example'), 'utf8');
    return Object.fromEntries(
      content
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '' && !line.startsWith('#'))
        .map((line) => {
          const index = line.indexOf('=');
          return [line.slice(0, index), line.slice(index + 1)];
        }),
    );
  };

  it('lists all five variables', () => {
    expect(Object.keys(parseExample()).sort()).toEqual(
      ['JWT_EXPIRES_IN', 'JWT_SECRET', 'MONGODB_URI', 'NODE_ENV', 'PORT'].sort(),
    );
  });

  it('is rejected as it is, and only because of the deliberately invalid JWT_SECRET placeholder', () => {
    const message = messageOf(parseExample());

    expect(message).toContain('JWT_SECRET');
    for (const name of ['PORT', 'NODE_ENV', 'MONGODB_URI', 'JWT_EXPIRES_IN']) {
      expect(message).not.toContain(name);
    }
  });

  it('is accepted once the JWT_SECRET placeholder is replaced', () => {
    expect(() => parseEnv({ ...parseExample(), JWT_SECRET: SECRET_32 })).not.toThrow();
  });
});
