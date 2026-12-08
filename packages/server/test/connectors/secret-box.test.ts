import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../../src/connectors/secret-box.ts';

const original = process.env.TENANT_SECRETS_KEYS;
const keyA = randomBytes(32).toString('base64');
const keyB = randomBytes(32).toString('base64');
const values = { token: 'planted-secret-value-7f3a', password: 'p@ss:word,with"quotes' };
const tenant = newId();
const owner = newId();
// Every error thrown in this file, checked at the end for keys and values.
const thrown: unknown[] = [];

/** The error `run` throws, kept for the leak check. */
function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (err) {
    thrown.push(err);
    return err;
  }
  throw new Error('expected a throw');
}

function expectUnavailable(run: () => unknown): SecretsUnavailableError {
  const err = caught(run);
  expect(err).toBeInstanceOf(SecretsUnavailableError);
  expect((err as SecretsUnavailableError).code).toBe('secrets_unavailable');
  return err as SecretsUnavailableError;
}

/** The base64 text with its first byte changed. */
function flip(text: string): string {
  const bytes = Buffer.from(text, 'base64');
  bytes[0] = (bytes[0] ?? 0) ^ 0x01;
  return bytes.toString('base64');
}

beforeEach(() => {
  process.env.TENANT_SECRETS_KEYS = `a1:${keyA}`;
});
afterEach(() => {
  if (original === undefined) delete process.env.TENANT_SECRETS_KEYS;
  else process.env.TENANT_SECRETS_KEYS = original;
});

describe('secret box', () => {
  it('round-trips the values', () => {
    const box = sealSecrets(tenant, owner, values);
    expect(box).toMatchObject({ v: 1, kid: 'a1' });
    expect(Buffer.from(box.iv, 'base64')).toHaveLength(12);
    expect(Buffer.from(box.tag, 'base64')).toHaveLength(16);
    expect(JSON.stringify(box)).not.toContain(values.token);
    expect(openSecrets(tenant, owner, box)).toEqual(values);
    expect(openSecrets(tenant, owner, sealSecrets(tenant, owner, {}))).toEqual({});
  });

  it('keeps a secret whose name is __proto__', () => {
    const odd = JSON.parse('{"__proto__":"proto-value","token":"t"}') as Record<string, string>;
    const opened = openSecrets(tenant, owner, sealSecrets(tenant, owner, odd));
    expect(Object.keys(opened).sort()).toEqual(['__proto__', 'token']);
    expect(Object.getOwnPropertyDescriptor(opened, '__proto__')?.value).toBe('proto-value');
    expect(Object.getPrototypeOf(opened)).toBe(Object.prototype);
  });

  it('opens with the key of .env.test', () => {
    process.env.TENANT_SECRETS_KEYS = original;
    const box = sealSecrets(tenant, owner, values);
    expect(box.kid).toBe('t1');
    expect(openSecrets(tenant, owner, box)).toEqual(values);
  });

  it('gives a different iv and data each time the same values are sealed', () => {
    const one = sealSecrets(tenant, owner, values);
    const two = sealSecrets(tenant, owner, values);
    expect(two.iv).not.toBe(one.iv);
    expect(two.data).not.toBe(one.data);
  });

  it('does not open for another tenant', () => {
    const box = sealSecrets(tenant, owner, values);
    expectUnavailable(() => openSecrets(newId(), owner, box));
  });

  it('does not open for another owner row', () => {
    const box = sealSecrets(tenant, owner, values);
    expectUnavailable(() => openSecrets(tenant, newId(), box));
  });

  it('does not open with a tampered tag', () => {
    const box = sealSecrets(tenant, owner, values);
    expectUnavailable(() => openSecrets(tenant, owner, { ...box, tag: flip(box.tag) }));
  });

  it('does not open with tampered data', () => {
    const box = sealSecrets(tenant, owner, values);
    expectUnavailable(() => openSecrets(tenant, owner, { ...box, data: flip(box.data) }));
  });

  it('does not open with a tampered iv', () => {
    const box = sealSecrets(tenant, owner, values);
    expectUnavailable(() => openSecrets(tenant, owner, { ...box, iv: flip(box.iv) }));
  });

  it('does not open a box of an unknown kid', () => {
    const box = sealSecrets(tenant, owner, values);
    process.env.TENANT_SECRETS_KEYS = `b1:${keyB}`;
    expectUnavailable(() => openSecrets(tenant, owner, box));
    // The same key under another name is still an unknown kid.
    process.env.TENANT_SECRETS_KEYS = `zz:${keyA}`;
    expectUnavailable(() => openSecrets(tenant, owner, box));
  });

  it('refuses another version and malformed boxes with the same error', () => {
    const box = sealSecrets(tenant, owner, values);
    const bad: unknown[] = [
      { ...box, v: 2 },
      { ...box, iv: 'not base64!' },
      { ...box, iv: Buffer.alloc(8).toString('base64') },
      { ...box, tag: undefined },
      { ...box, data: 42 },
      null,
      'box',
    ];
    const messages = bad.map(
      (b) => expectUnavailable(() => openSecrets(tenant, owner, b as SecretBox)).message,
    );
    const tampered = expectUnavailable(() =>
      openSecrets(tenant, owner, { ...box, tag: flip(box.tag) }),
    ).message;
    expect(new Set([...messages, tampered]).size).toBe(1);
  });

  it('seals with the first key and opens with any (rotation)', () => {
    process.env.TENANT_SECRETS_KEYS = `a1:${keyA},b1:${keyB}`;
    const old = sealSecrets(tenant, owner, values);
    expect(old.kid).toBe('a1');
    process.env.TENANT_SECRETS_KEYS = `b1:${keyB}, a1:${keyA}`;
    const fresh = sealSecrets(tenant, owner, { token: 'next' });
    expect(fresh.kid).toBe('b1');
    expect(openSecrets(tenant, owner, old)).toEqual(values);
    expect(openSecrets(tenant, owner, fresh)).toEqual({ token: 'next' });
  });

  it('refuses to seal or open when the variable is missing or empty', () => {
    const box = sealSecrets(tenant, owner, values);
    for (const value of [undefined, '', '  ']) {
      if (value === undefined) delete process.env.TENANT_SECRETS_KEYS;
      else process.env.TENANT_SECRETS_KEYS = value;
      expectUnavailable(() => sealSecrets(tenant, owner, values));
      expectUnavailable(() => openSecrets(tenant, owner, box));
    }
  });

  it('refuses a malformed variable and names the problem without the key', () => {
    const short = randomBytes(16).toString('base64');
    const cases: [string, RegExp][] = [
      [keyA, /entry 1 is not <kid>:<base64 of 32 bytes>/],
      [`A1:${keyA}`, /entry 1 has a kid outside/],
      [`${'k'.repeat(17)}:${keyA}`, /entry 1 has a kid outside/],
      [`:${keyA}`, /entry 1 has a kid outside/],
      [`a1:${short}`, /entry 1 is not the base64 of exactly 32 bytes/],
      [`a1:${keyA.slice(0, -1)}`, /entry 1 is not the base64 of exactly 32 bytes/],
      [`a1:${keyA},b1:${keyB}*`, /entry 2 is not the base64 of exactly 32 bytes/],
      [`a1:${keyA},`, /entry 2 is not <kid>:<base64 of 32 bytes>/],
      [`a1:${keyA},a1:${keyB}`, /entry 2 repeats a kid/],
    ];
    for (const [value, message] of cases) {
      process.env.TENANT_SECRETS_KEYS = value;
      expect(expectUnavailable(() => sealSecrets(tenant, owner, values)).message).toMatch(message);
      expectUnavailable(() =>
        openSecrets(tenant, owner, { v: 1, kid: 'a1', iv: '', tag: '', data: '' }),
      );
    }
  });

  it('puts no key and no value in any thrown message (runs last)', () => {
    // Its own failures, so the case holds alone too; then every error of the cases above.
    const box = sealSecrets(tenant, owner, values);
    caught(() => openSecrets(tenant, newId(), box));
    caught(() => openSecrets(tenant, owner, { ...box, data: flip(box.data) }));
    for (const value of [keyA, `a1:${keyA}x`, `a1:${keyA},${keyB}`, `${values.token}:${keyA}`]) {
      process.env.TENANT_SECRETS_KEYS = value;
      caught(() => sealSecrets(tenant, owner, values));
      caught(() => openSecrets(tenant, owner, box));
    }
    const planted = [keyA, keyB, values.token, values.password, 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYX'];
    for (const err of thrown) {
      const text = `${String(err)} ${(err as Error).stack ?? ''}`;
      for (const p of planted) expect(text).not.toContain(p);
    }
  });
});

describe('pnpm secrets:key', () => {
  it('prints one key line, kid k1 by default', () => {
    const out = execFileSync('node', ['tools/secrets/key.mjs'], { encoding: 'utf8' });
    expect(out).toMatch(/^k1:[A-Za-z0-9+/]{43}=\n$/);
    const line = out.trim();
    process.env.TENANT_SECRETS_KEYS = line;
    const box = sealSecrets(tenant, owner, values);
    expect(box.kid).toBe('k1');
    expect(openSecrets(tenant, owner, box)).toEqual(values);
  });

  it('takes a kid and refuses one outside the pattern', () => {
    const out = execFileSync('node', ['tools/secrets/key.mjs', 'k2'], { encoding: 'utf8' });
    expect(out).toMatch(/^k2:[A-Za-z0-9+/]{43}=\n$/);
    const bad = spawnSync('node', ['tools/secrets/key.mjs', 'Bad-Kid'], { encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stdout).toBe('');
  });
});
