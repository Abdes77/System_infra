// The account facts of `signin.account` (docs/design/part-05.md 2.2 and 4.6; step T05S11),
// `accountFacts` of packages/server/src/auth/account.ts: each field from the person's own rows,
// read only through the keyed functions by user id (`auth_user_get`, `auth_account_by_user`,
// `auth_passkey_by_user`, seen through the census of ./census.test.ts); another person's rows are
// never returned; no secret, key or token is in any value.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { accountFacts } from '../../src/auth/account.ts';
import { createAuth, findOrCreateUser } from '../../src/auth/index.ts';
import { sql, unique } from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

/** Values that must never leave the server: each is stored in a row of one of the two people. */
const SECRETS = {
  passwordHash: `hash-${newId()}`,
  accessToken: `access-${newId()}`,
  refreshToken: `refresh-${newId()}`,
  idToken: `id-${newId()}`,
  googleSubject: `google-sub-${newId()}`,
  microsoftSubject: `microsoft-sub-${newId()}`,
  publicKey: `public-key-${newId()}`,
  credentialId: `credential-${newId()}`,
  totpSecret: `totp-${newId()}`,
  backupCodes: `backup-${newId()}`,
  otherPasskeyName: `other-${newId()}`,
};

let person = '';
let other = '';
let bare = '';
const passkeyIds = { first: newId(), second: newId(), other: newId() };

async function account(userId: string, provider: string, subject: string): Promise<void> {
  await sql(
    `insert into auth.account (id, account_id, provider_id, user_id, access_token, refresh_token,
       id_token, scope, password, created_at, updated_at)
     values ($1::uuid, $2, $3, $4::uuid, $5, $6, $7, 'openid email', $8, now(), now())`,
    [
      newId(),
      subject,
      provider,
      userId,
      SECRETS.accessToken,
      SECRETS.refreshToken,
      SECRETS.idToken,
      provider === 'credential' ? SECRETS.passwordHash : null,
    ],
  );
}

async function passkey(
  id: string,
  userId: string,
  name: string | null,
  createdAt: string,
  deviceType: string,
  backedUp: boolean,
): Promise<void> {
  await sql(
    `insert into auth.passkey (id, user_id, name, public_key, credential_id, counter, device_type,
       backed_up, transports, aaguid, created_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, 0, $6, $7, 'internal', 'aaguid', $8::timestamptz)`,
    [
      id,
      userId,
      name,
      SECRETS.publicKey,
      `${SECRETS.credentialId}-${id}`,
      deviceType,
      backedUp,
      createdAt,
    ],
  );
}

beforeAll(async () => {
  [person, other, bare] = await Promise.all([
    findOrCreateUser(`${unique('acct')}@example.test`),
    findOrCreateUser(`${unique('acct-other')}@example.test`),
    findOrCreateUser(`${unique('acct-bare')}@example.test`),
  ]);
  // The person: a password, Google, an authenticator and two passkeys.
  await account(person, 'credential', person);
  await account(person, 'google', SECRETS.googleSubject);
  await passkey(passkeyIds.second, person, null, '2026-12-02T10:00:00Z', 'multiDevice', true);
  await passkey(passkeyIds.first, person, 'Laptop', '2026-12-01T10:00:00Z', 'singleDevice', false);
  await sql(
    `insert into auth.two_factor (id, user_id, secret, backup_codes) values ($1::uuid, $2::uuid, $3, $4)`,
    [newId(), person, SECRETS.totpSecret, SECRETS.backupCodes],
  );
  await sql('update auth."user" set two_factor_enabled = true where id = $1::uuid', [person]);
  // The other person: Microsoft only, and a passkey of their own.
  await account(other, 'microsoft', SECRETS.microsoftSubject);
  await passkey(
    passkeyIds.other,
    other,
    SECRETS.otherPasskeyName,
    '2026-12-03T10:00:00Z',
    'singleDevice',
    false,
  );
}, 60_000);

describe('accountFacts', () => {
  it('gives each field from the person’s own rows', async () => {
    const facts = await accountFacts(person, createAuth());
    expect(facts).toEqual({
      password: true,
      authenticator: true,
      providers: ['google'],
      passkeys: [
        {
          id: passkeyIds.first,
          name: 'Laptop',
          createdAt: '2026-12-01T10:00:00.000Z',
          deviceType: 'singleDevice',
          backedUp: false,
        },
        {
          id: passkeyIds.second,
          name: null,
          createdAt: '2026-12-02T10:00:00.000Z',
          deviceType: 'multiDevice',
          backedUp: true,
        },
      ],
    });
  });

  it('never returns another person’s rows', async () => {
    const mine = await accountFacts(person);
    expect(mine.providers).not.toContain('microsoft');
    expect(mine.passkeys.map((p) => p.id)).not.toContain(passkeyIds.other);
    const theirs = await accountFacts(other);
    expect(theirs).toEqual({
      password: false,
      authenticator: false,
      providers: ['microsoft'],
      passkeys: [
        {
          id: passkeyIds.other,
          name: SECRETS.otherPasskeyName,
          createdAt: '2026-12-03T10:00:00.000Z',
          deviceType: 'singleDevice',
          backedUp: false,
        },
      ],
    });
    expect(await accountFacts(bare)).toEqual({
      password: false,
      authenticator: false,
      providers: [],
      passkeys: [],
    });
    // An id that names nobody, and one that is no id: nothing.
    const empty = { password: false, authenticator: false, providers: [], passkeys: [] };
    expect(await accountFacts(newId())).toEqual(empty);
    expect(await accountFacts('not-an-id')).toEqual(empty);
  });

  it('holds no secret, key or token in any value', async () => {
    for (const userId of [person, other]) {
      const text = JSON.stringify(await accountFacts(userId));
      for (const [name, value] of Object.entries(SECRETS)) {
        if (name === 'otherPasskeyName') continue;
        expect(text, name).not.toContain(value);
      }
      for (const field of ['secret', 'backupCodes', 'publicKey', 'credentialID', 'accessToken']) {
        expect(text, field).not.toContain(`"${field}"`);
      }
    }
  });

  describe('through the keyed functions by user id only', () => {
    const dir = mkdtempSync(join(tmpdir(), 'signin-account-census-'));
    const file = join(dir, 'census.jsonl');
    beforeAll(() => {
      vi.stubEnv('AUTH_CENSUS_FILE', file);
    });
    afterAll(() => {
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    });

    it('reads user by id, account and passkey by user id, and never the authenticator', async () => {
      await accountFacts(person);
      const calls = readFileSync(file, 'utf8')
        .split('\n')
        .filter((l) => l !== '')
        .map((l) => JSON.parse(l) as { model: string; operation: string; key: string });
      expect([...new Set(calls.map((c) => `${c.model} ${c.operation} ${c.key}`))].sort()).toEqual([
        'account findMany user_id',
        'passkey findMany user_id',
        'user findOne id',
      ]);
    });
  });
});
