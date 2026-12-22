import { execFileSync, spawnSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  openSecrets,
  type SecretBox,
  SecretsUnavailableError,
  sealSecrets,
} from '../../src/connectors/secret-box.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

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

/** The key of design 2.14, derived here and not by the code under test. */
function keyByHand(master: string, info: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(master, 'base64'), 'erp-tenant-secrets-v1', info, 32),
  );
}

/** A box made here with Node's crypto alone: the key info and the additional data as given. */
function sealByHand(kid: string, master: string, info: string, aad: string, json: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyByHand(master, info), iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const data = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  return {
    v: 1,
    kid,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  } as SecretBox;
}

/** The text of a box opened here with Node's crypto alone; throws when the key or data is wrong. */
function openByHand(box: SecretBox, key: Buffer, aad: string): string {
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'), {
    authTagLength: 16,
  });
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(Buffer.from(box.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(box.data, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}

beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${keyA}`);
});
afterEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', original);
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
    vi.stubEnv('TENANT_SECRETS_KEYS', original);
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
    vi.stubEnv('TENANT_SECRETS_KEYS', `b1:${keyB}`);
    expectUnavailable(() => openSecrets(tenant, owner, box));
    // The same key under another name is still an unknown kid.
    vi.stubEnv('TENANT_SECRETS_KEYS', `zz:${keyA}`);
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
    vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${keyA},b1:${keyB}`);
    const old = sealSecrets(tenant, owner, values);
    expect(old.kid).toBe('a1');
    vi.stubEnv('TENANT_SECRETS_KEYS', `b1:${keyB}, a1:${keyA}`);
    const fresh = sealSecrets(tenant, owner, { token: 'next' });
    expect(fresh.kid).toBe('b1');
    expect(openSecrets(tenant, owner, old)).toEqual(values);
    expect(openSecrets(tenant, owner, fresh)).toEqual({ token: 'next' });
  });

  it('refuses to seal or open when the variable is missing or empty', () => {
    const box = sealSecrets(tenant, owner, values);
    for (const value of [undefined, '', '  ']) {
      vi.stubEnv('TENANT_SECRETS_KEYS', value);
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
      vi.stubEnv('TENANT_SECRETS_KEYS', value);
      expect(expectUnavailable(() => sealSecrets(tenant, owner, values)).message).toMatch(message);
      expectUnavailable(() =>
        openSecrets(tenant, owner, { v: 1, kid: 'a1', iv: '', tag: '', data: '' }),
      );
    }
  });

  it('seals with the key and the additional data of design 2.14, checked by hand', () => {
    const box = sealSecrets(tenant, owner, values);
    const aad = `${tenant}:${owner}`;
    expect(JSON.parse(openByHand(box, keyByHand(keyA, tenant), aad))).toEqual(values);
    // The key belongs to the tenant: with the right additional data, another tenant's key and
    // the master key itself still do not open the box.
    expect(() => openByHand(box, keyByHand(keyA, newId()), aad)).toThrow();
    expect(() => openByHand(box, Buffer.from(keyA, 'base64'), aad)).toThrow();
    expect(() => openByHand(box, keyByHand(keyA, tenant), `${tenant}:${newId()}`)).toThrow();
    // And a box made by hand that way opens.
    const made = sealByHand('a1', keyA, tenant, aad, JSON.stringify(values));
    expect(openSecrets(tenant, owner, made)).toEqual(values);
  });

  it('opens a box stored by an earlier build (the stored format is pinned)', () => {
    // Made once with Node's crypto alone from the key of .env.test. If this stops opening, every
    // box in a database stops opening too: change the format only with a new `v`.
    vi.stubEnv('TENANT_SECRETS_KEYS', 't1:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=');
    const stored: SecretBox = {
      v: 1,
      kid: 't1',
      iv: 'AAECAwQFBgcICQoL',
      tag: 'bmNG5pOg7Il7h9G6yupZhA==',
      data: 'JUGbqx6eRxKgRATXPXwvtxdOROJeJnUl+ZwsDArOUl3XBPJ5dNlkFcZumGI3Ycc=',
    };
    expect(openSecrets('golden-tenant-01', 'golden-owner-01', stored)).toEqual({
      token: 'golden-token',
      password: 'p@ss:word',
    });
    expectUnavailable(() => openSecrets('golden-tenant-02', 'golden-owner-01', stored));
    expectUnavailable(() => openSecrets('golden-tenant-01', 'golden-owner-02', stored));
  });

  it('refuses to seal without a tenant id or an owner id', () => {
    const missing: unknown[] = ['', undefined, null, 42];
    for (const id of missing) {
      for (const run of [
        () => sealSecrets(id as string, owner, values),
        () => sealSecrets(tenant, id as string, values),
      ]) {
        const err = caught(run);
        expect(err).toBeInstanceOf(TypeError);
        expect((err as Error).message).toBe('sealSecrets needs a tenant id and an owner id');
      }
    }
    // The missing key still comes first: nothing about the call matters without it.
    vi.stubEnv('TENANT_SECRETS_KEYS', undefined);
    expectUnavailable(() => sealSecrets('', '', values));
  });

  it('does not open a box that is bound to no tenant or to no owner row', () => {
    const json = JSON.stringify(values);
    const tampered = sealSecrets(tenant, owner, values);
    const message = expectUnavailable(() =>
      openSecrets(tenant, owner, { ...tampered, tag: flip(tampered.tag) }),
    ).message;
    // Boxes made by hand the way a caller without an id would have had them sealed.
    const noTenant = sealByHand('a1', keyA, '', `:${owner}`, json);
    const noOwner = sealByHand('a1', keyA, tenant, `${tenant}:`, json);
    const undefinedOwner = sealByHand('a1', keyA, tenant, `${tenant}:undefined`, json);
    const refused = [
      () => openSecrets('', owner, noTenant),
      () => openSecrets(tenant, '', noOwner),
      () => openSecrets(tenant, undefined as unknown as string, undefinedOwner),
      () => openSecrets(undefined as unknown as string, owner, tampered),
      () => openSecrets(tenant, null as unknown as string, tampered),
    ];
    for (const run of refused) expect(expectUnavailable(run).message).toBe(message);
    // The hand-made box is a real one: for an owner whose id is that text it opens.
    expect(openSecrets(tenant, 'undefined', undefinedOwner)).toEqual(values);
  });

  it('refuses to seal what would not open again or would open without a value', () => {
    const bad: unknown[] = [
      { token: 42 },
      { token: values.token, password: undefined },
      { token: null },
      { token: { nested: values.token } },
      { token: [values.token] },
      null,
      undefined,
      [values.token],
      values.token,
    ];
    for (const b of bad) {
      const err = caught(() => sealSecrets(tenant, owner, b as Record<string, string>));
      expect(err).toBeInstanceOf(TypeError);
      expect((err as Error).message).toBe(
        'sealSecrets takes a map of secret names to string values',
      );
    }
    // What was checked is what is sealed: an inherited toJSON puts nothing else in the box.
    const inherited = Object.assign(Object.create({ toJSON: () => ({ other: 'swapped' }) }), {
      token: 't',
    }) as Record<string, string>;
    expect(openSecrets(tenant, owner, sealSecrets(tenant, owner, inherited))).toEqual({
      token: 't',
    });
  });

  it('puts no key and no value in any thrown message (runs last)', () => {
    // Its own failures, so the case holds alone too; then every error of the cases above.
    const box = sealSecrets(tenant, owner, values);
    caught(() => openSecrets(tenant, newId(), box));
    caught(() => openSecrets(tenant, owner, { ...box, data: flip(box.data) }));
    for (const value of [keyA, `a1:${keyA}x`, `a1:${keyA},${keyB}`, `${values.token}:${keyA}`]) {
      vi.stubEnv('TENANT_SECRETS_KEYS', value);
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
    vi.stubEnv('TENANT_SECRETS_KEYS', line);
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
