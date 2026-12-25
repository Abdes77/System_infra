import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SecretsUnavailableError, sealSecrets } from '../../src/connectors/secret-box.ts';
import {
  openClientSecret,
  sealClientSecret,
  secretKeyIssue,
  warnSsoSecretsConfig,
} from '../../src/sso/secrets.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const original = process.env.TENANT_SECRETS_KEYS;
const key = randomBytes(32).toString('base64');
const secret = 'planted-client-secret-9c41e7';
const tenantA = newId();
const tenantB = newId();
const connX = newId();
const connY = newId();

let warn: ReturnType<typeof vi.spyOn>;
const thrown: unknown[] = [];

function caught(run: () => unknown): unknown {
  try {
    run();
  } catch (err) {
    thrown.push(err);
    return err;
  }
  throw new Error('expected a throw');
}

beforeEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${key}`);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.stubEnv('TENANT_SECRETS_KEYS', original);
  vi.restoreAllMocks();
});

describe('OIDC client secret sealing', () => {
  it('opens for its tenant and connection only', () => {
    const box = sealClientSecret(tenantA, connX, secret);
    expect(JSON.stringify(box)).not.toContain(secret);
    expect(openClientSecret(tenantA, connX, box)).toBe(secret);
    expect(caught(() => openClientSecret(tenantB, connX, box))).toBeInstanceOf(
      SecretsUnavailableError,
    );
    expect(caught(() => openClientSecret(tenantA, connY, box))).toBeInstanceOf(
      SecretsUnavailableError,
    );
  });

  it('refuses a box that opens but holds no client secret', () => {
    const other = sealSecrets(tenantA, connX, { token: secret });
    expect(caught(() => openClientSecret(tenantA, connX, other))).toBeInstanceOf(
      SecretsUnavailableError,
    );
  });

  it.each([
    ['without keys', ''],
    ['with a key that is not base64', `a1:${'!'.repeat(44)}`],
    ['with a key of 16 bytes', `a1:${randomBytes(16).toString('base64')}`],
    ['with no kid', randomBytes(32).toString('base64')],
  ])('refuses to seal %s and gives secret_key_missing', (_name, value) => {
    vi.stubEnv('TENANT_SECRETS_KEYS', value);
    const err = caught(() => sealClientSecret(tenantA, connX, secret));
    expect(err).toBeInstanceOf(SecretsUnavailableError);
    expect(secretKeyIssue(err)).toEqual({ path: 'oidc.clientSecret', code: 'secret_key_missing' });
  });

  it('gives no issue for an error that is not a missing key', () => {
    expect(secretKeyIssue(new TypeError('x'))).toBeNull();
    const err = caught(() => sealClientSecret('', connX, secret));
    expect(err).toBeInstanceOf(TypeError);
    expect(secretKeyIssue(err)).toBeNull();
    expect(secretKeyIssue(null)).toBeNull();
  });

  it('warns once without keys, once with a malformed key and never with valid keys', () => {
    warnSsoSecretsConfig();
    expect(warn).not.toHaveBeenCalled();

    vi.stubEnv('TENANT_SECRETS_KEYS', '');
    warnSsoSecretsConfig();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('TENANT_SECRETS_KEYS');

    warn.mockClear();
    vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${randomBytes(16).toString('base64')}`);
    warnSsoSecretsConfig();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('puts no secret or key in a thrown message or a logged line', () => {
    const badKey = randomBytes(16).toString('base64');
    vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${badKey}`);
    caught(() => sealClientSecret(tenantA, connX, secret));
    warnSsoSecretsConfig();
    vi.stubEnv('TENANT_SECRETS_KEYS', `a1:${key}`);
    const box = sealClientSecret(tenantA, connX, secret);
    caught(() => openClientSecret(tenantB, connX, box));
    const text = [
      ...thrown.map((e) => `${(e as Error).name} ${(e as Error).message}`),
      ...warn.mock.calls.map((c) => c.map(String).join(' ')),
    ].join('\n');
    expect(text).not.toContain(secret);
    expect(text).not.toContain(key);
    expect(text).not.toContain(badKey);
    expect(text).not.toContain(box.data);
  });
});
