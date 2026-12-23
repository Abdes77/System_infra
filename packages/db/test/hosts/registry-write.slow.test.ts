// The registry's writes and the gate that opens a database (TS6BS06, finding TS6A-F1;
// docs/design/part-30.md 2.11): `set --state active` and `--accepts-new true` pass only when the
// stored `client` and `admin` credentials log in as safe roles. A slow test: collected only with
// ERP_SLOW_TESTS=1. The scratch database is the platform database and the tenant database of the
// row in one; its own id is set to the row's, and it is reached by a sealed migrator credential.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/databases.mjs';
import type { Env } from '../../src/env.ts';
import {
  addDatabase,
  DatabasesError,
  openCredential,
  setCredential,
  setDatabase,
} from '../../src/registry-write.ts';
import { assertSafeDbRoleAt } from '../../src/role-safety.ts';
import { loadSecretKeys, type RingKey } from '../../src/seal.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from '../registry/scratch.ts';

const CASE_MS = 60_000;
const ID = `w${randomBytes(4).toString('hex')}`;
const RING = `k1:${randomBytes(32).toString('base64')}`;
const KEYS = loadSecretKeys({ DATABASE_SECRET_KEYS: RING });
const OTHER_KEYS = loadSecretKeys({
  DATABASE_SECRET_KEYS: `k2:${randomBytes(32).toString('base64')}`,
});

let scratch = '';
let env: Env = {};
let owner: postgres.Sql | undefined;
const sql = (): postgres.Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};

const urlOf = (role: 'client' | 'admin' | 'migrator'): string =>
  platformUrlFor(role, scratch).toString();
/** A URL of `erp_client` with a password that is not its own. */
const wrongPassword = `wrong${randomBytes(9).toString('hex')}`;
const wrongUrl = (): string =>
  platformUrlFor('client', scratch, { name: 'erp_client', password: wrongPassword }).toString();

const store = (role: string, url: string, keys: RingKey[] = KEYS): Promise<string> =>
  setCredential(sql(), { id: ID, role }, url, keys);

const row = async () => {
  const [found] = await sql().unsafe(
    'select state, accepts_new, updated_at from platform.databases where id = $1',
    [ID],
  );
  return found;
};

/** Nothing of `text` is a URL, a password or a key of this file. */
function expectClean(text: string): void {
  const passwords = (['client', 'admin', 'migrator'] as const).map(
    (r) => new URL(urlOf(r)).password,
  );
  const secrets = [...passwords, wrongPassword, RING.slice(3)];
  expect(secrets.filter((secret) => text.includes(secret))).toEqual([]);
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  expect(text).not.toMatch(/\bv1\.k[12]\./);
}

async function refusal(run: Promise<unknown>): Promise<string> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof DatabasesError)) throw new Error('not refused with a DatabasesError');
  expect(error.cause).toBeUndefined();
  expectClean(`${error.stack}\n${inspect(error, { depth: 4 })}\n${JSON.stringify(error)}`);
  return error.message;
}

/** `pnpm db:databases set --id <ID> …` in this process. */
async function set(...options: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    ['set', '--id', ID, ...options],
    {
      stdout: { write: (t: string) => void out.push(t.trimEnd()) },
      stderr: { write: (t: string) => void err.push(t.trimEnd()) },
    },
    { ...env, DATABASE_SECRET_KEYS: RING },
  );
  expectClean([...out, ...err].join('\n'));
  return { code, out, err };
}

/** Both ways of opening are refused with `sentence`, and the row stays as it was. */
async function expectRefused(sentence: string): Promise<void> {
  const before = await row();
  for (const options of [
    ['--state', 'active'],
    ['--accepts-new', 'true'],
  ]) {
    expect(await set(...options)).toEqual({ code: 1, out: [], err: [`db:databases: ${sentence}`] });
  }
  const secrets: string[] = [];
  const ctx = { vars: env, keys: KEYS, secrets };
  expect(await refusal(setDatabase(sql(), { id: ID, state: 'active' }, ctx))).toBe(sentence);
  expect(await row()).toEqual(before);
  expect(before).toMatchObject({ state: 'preparing', accepts_new: false });
}

beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_regwrite_');
  env = envFor(scratch);
  owner = postgres(urlOf('migrator'), { max: 1, onnotice: () => {} });
  await addDatabase(owner, { id: ID, kind: 'dedicated', region: 'eu', host: 'local' });
  await owner.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [ID]);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await sql().unsafe('delete from platform.database_credentials where database_id = $1', [ID]);
  await sql().unsafe(
    `update platform.databases set state = 'preparing', accepts_new = false where id = $1`,
    [ID],
  );
  await store('migrator', urlOf('migrator'));
});

describe('a database is opened only when its stored client and admin credentials are safe', () => {
  it(
    'opens it with safe ones',
    async () => {
      await store('client', urlOf('client'));
      await store('admin', urlOf('admin'));
      const updated = { code: 0, out: [`database ${ID} updated`], err: [] };
      expect(await set('--state', 'active')).toEqual(updated);
      expect(await row()).toMatchObject({ state: 'active', accepts_new: false });
      expect(await set('--accepts-new', 'true')).toEqual(updated);
      expect(await row()).toMatchObject({ state: 'active', accepts_new: true });
    },
    CASE_MS,
  );

  it(
    'refuses a client or an admin credential that logs in as erp_migrator',
    async () => {
      await store('client', urlOf('migrator'));
      await store('admin', urlOf('admin'));
      await expectRefused(
        `the client credential of ${ID} logs in as a role that is not safe (owns-tenant-table)`,
      );
      await store('client', urlOf('client'));
      await store('admin', urlOf('migrator'));
      await expectRefused(
        `the admin credential of ${ID} logs in as a role that is not safe (owns-tenant-table)`,
      );
    },
    CASE_MS,
  );

  it(
    'refuses the credential of another app role where no schema "platform" or "staff" tells them apart',
    async () => {
      // A dedicated database has neither schema. The scratch database is the platform
      // database too, so the credentials name `erp_multi_b`, which holds tenant data only.
      const tenantOnly = (role: 'client' | 'admin'): string =>
        platformUrlFor(role, 'erp_multi_b').toString();
      await expect(assertSafeDbRoleAt('client', [tenantOnly('admin')])).resolves.toBeUndefined();
      await store('client', tenantOnly('admin'));
      await store('admin', tenantOnly('admin'));
      await expectRefused(
        `the client credential of ${ID} logs in as a role that is not safe (not erp_client)`,
      );
      await store('client', tenantOnly('client'));
      await store('admin', tenantOnly('client'));
      await expectRefused(
        `the admin credential of ${ID} logs in as a role that is not safe (not erp_admin)`,
      );
    },
    CASE_MS,
  );

  it(
    'refuses a client credential whose server cannot be reached',
    async () => {
      const url = platformUrlFor('client', scratch);
      url.port = '1';
      await store('client', url.toString());
      await expectRefused(`the client credential of ${ID} could not be checked`);
    },
    CASE_MS,
  );

  it(
    'refuses a client credential whose password is wrong',
    async () => {
      await store('client', wrongUrl());
      await store('admin', urlOf('admin'));
      await expectRefused(`the client credential of ${ID} could not be checked`);
    },
    CASE_MS,
  );

  it(
    'refuses a client credential sealed under a key it does not have',
    async () => {
      await store('client', urlOf('client'), OTHER_KEYS);
      await store('admin', urlOf('admin'));
      await expectRefused(`the client credential of ${ID} does not open with the keys`);
    },
    CASE_MS,
  );

  it(
    'closes a database whatever its credentials are',
    async () => {
      await store('client', wrongUrl());
      expect(await set('--accepts-new', 'false')).toMatchObject({ code: 0 });
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });
      expect(await row()).toMatchObject({ state: 'disabled' });
    },
    CASE_MS,
  );
});

describe('openCredential', () => {
  it('answers the stored URL, and null without a row', async () => {
    expect(await store('client', urlOf('client'))).toBe('k1');
    expect(await openCredential(sql(), { id: ID, role: 'client' }, KEYS)).toBe(urlOf('client'));
    expect(await openCredential(sql(), { id: ID, role: 'admin' }, KEYS)).toBeNull();
    expect(await openCredential(sql(), { id: ID, role: 'admin' }, [])).toBeNull();
  });

  it('names the id and the role of a row that does not open, or when no key is set', async () => {
    await store('client', urlOf('client'), OTHER_KEYS);
    const open = (keys: RingKey[]) => openCredential(sql(), { id: ID, role: 'client' }, keys);
    expect(await refusal(open(KEYS))).toBe(
      `the client credential of ${ID} does not open with the keys`,
    );
    expect(await refusal(open([]))).toBe(
      `the client credential of ${ID} cannot be opened: DATABASE_SECRET_KEYS is not set`,
    );
  });

  it('reads and writes inside a transaction of the caller', async () => {
    const stop = new Error('stop');
    const run = sql().begin(async (tx) => {
      await setCredential(tx, { id: ID, role: 'client' }, urlOf('client'), KEYS);
      expect(await openCredential(tx, { id: ID, role: 'client' }, KEYS)).toBe(urlOf('client'));
      throw stop;
    });
    await expect(run).rejects.toBe(stop);
    expect(await openCredential(sql(), { id: ID, role: 'client' }, KEYS)).toBeNull();
  });
});
