// The sealed credentials of the standbys (TS7CS03, docs/design/part-31.md 2.13, Q31.30): a value of
// `platform.standby_credentials` opens for its own row only, never as a registry credential and
// never the other way round; the upsert of a standby's row; the reseal under a new first key; and
// the roles that reach neither table. Rows of this file's own ids on the shared platform database;
// the reseal, which walks every row of the table, runs on a scratch platform database.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  credentialAad,
  type KeyRings,
  loadKeyRings,
  loadSecretKeys,
  openSecret,
  type RingKey,
  sealSecret,
  standbyCredentialAad,
} from '../../src/seal.ts';
import {
  type CredentialTable,
  listStandbyRows,
  openCredentials,
  openStandbyCredential,
  recordStandbyStatus,
  resealStandbyCredentials,
  retireStandby,
  StandbyRegistryError,
  saveStandby,
  setStandbyCredential,
  swapStandbyCredentials,
} from '../../src/standby-registry.ts';
import { createScratch, dropScratch, platformUrlFor, SCRATCH_TIMEOUT_MS } from './scratch.ts';

const RUN = `ts7cseal_${newId().replaceAll('-', '').slice(-10)}`;
let seq = 0;
const id = (): string => `${RUN}_${++seq}`;
const ring = (kid: string): RingKey[] =>
  loadSecretKeys({ DATABASE_SECRET_KEYS: `${kid}:${randomBytes(32).toString('base64')}` });
const K1 = ring('k1');
const K2 = ring('k2');
const MARKER = `marker${randomBytes(6).toString('hex')}`;
const url = (role: string, db = 'erp_b') =>
  `postgres://erp_${role}:${MARKER}@db.example.test:5432/${db}?sslmode=verify-full`;

const open = (role: DbRole, db?: string) =>
  postgres(platformUrlFor(role, db).toString(), { max: 1, onnotice: () => {} });
const sql = open('migrator');
const local = { host: 'local', region: 'eu' } as const;

/** The refusal of `run`: a StandbyRegistryError without the marker password or a sealed value. */
async function refusal(run: Promise<unknown>): Promise<string> {
  const e = await run.then(
    () => undefined,
    (error: unknown) => error,
  );
  expect(e).toBeInstanceOf(StandbyRegistryError);
  const { message, stack } = e as Error;
  expect(`${message}\n${stack}`).not.toMatch(new RegExp(`${MARKER}|postgres://|v1\\.k`));
  return message;
}
const sealedOf = async (table: CredentialTable, databaseId: string, role: string) => {
  const [row] = await sql.unsafe(
    `select sealed, key_id from platform.${table} where database_id = $1 and role = $2`,
    [databaseId, role],
  );
  return row as unknown as { sealed: string; key_id: string };
};
const put = (table: CredentialTable, databaseId: string, role: string, sealed: string) =>
  sql.unsafe(
    `insert into platform.${table} (database_id, role, sealed, key_id) values ($1, $2, $3, 'k1')`,
    [databaseId, role, sealed],
  );
const addRegistryRow = (databaseId: string) =>
  sql.unsafe(
    `insert into platform.databases (id, region, state, accepts_new) values ($1, 'eu', 'preparing', false)`,
    [databaseId],
  );

afterAll(async () => {
  for (const [table, column] of [
    ['standby_credentials', 'database_id'],
    ['database_credentials', 'database_id'],
    ['database_standbys', 'database_id'],
    ['databases', 'id'],
  ]) {
    await sql.unsafe(`delete from platform.${table} where starts_with(${column}, $1)`, [RUN]);
  }
  await sql.end({ timeout: 5 });
});

describe('the additional data of a standby credential', () => {
  it('is that of design 2.13, with the refusals of the registry credential', () => {
    expect(standbyCredentialAad('b', 'client')).toBe('erp-standby-credential:v1:b:client');
    expect(credentialAad('b', 'client')).toBe('erp-db-credential:v1:b:client');
    for (const [databaseId, role] of [
      ['', 'client'],
      ['b', ''],
      ['b:c', 'client'],
      ['b', 'cl:ient'],
    ] as const) {
      expect(() => standbyCredentialAad(databaseId, role)).toThrow(TypeError);
    }
  });
});

describe('a sealed standby credential', () => {
  it('opens in its own row and stores the id of the first key', async () => {
    const b = id();
    await saveStandby(sql, { id: b, ...local });
    expect(await setStandbyCredential(sql, { id: b, role: 'migrator' }, url('migrator'), K1)).toBe(
      'k1',
    );
    const row = await sealedOf('standby_credentials', b, 'migrator');
    expect(row.key_id).toBe('k1');
    expect(row.sealed).not.toContain(MARKER);
    expect(await openStandbyCredential(sql, { id: b, role: 'migrator' }, K1)).toBe(url('migrator'));
    // The upsert: a second value replaces the first, under the first key of the new list.
    const both = [...K2, ...K1];
    const next = url('migrator', 'erp_b2');
    expect(await setStandbyCredential(sql, { id: b, role: 'migrator' }, next, both)).toBe('k2');
    expect(await openStandbyCredential(sql, { id: b, role: 'migrator' }, K2)).toBe(next);
    expect((await sealedOf('standby_credentials', b, 'migrator')).key_id).toBe('k2');
  });

  it('must have a URL the registry would take, because a switch puts it there (finding TS7C-merge-2 M2)', async () => {
    const b = id();
    await saveStandby(sql, { id: b, ...local });
    const ref = { id: b, role: 'client' };
    const plain = url('client').split('?')[0] as string;
    const parameters =
      'may have no parameter but sslmode, channel_binding and connect_timeout, each once';
    for (const [bad, rule] of [
      [plain, 'must have sslmode=verify-full, because its server is not this machine'],
      [
        `${plain}?sslmode=require`,
        'must have sslmode=verify-full, because its server is not this machine',
      ],
      [`${url('client')}&user=erp_migrator`, parameters],
      [`${url('client')}&options=-c%20role%3Derp_client`, parameters],
      [`${url('client')}&sslmode=verify-full`, parameters],
      [`nowhere ${MARKER}`, 'is not a database URL'],
    ] as const) {
      expect(await refusal(setStandbyCredential(sql, ref, bad, K1))).toBe(
        `the standby client credential of ${b} ${rule}`,
      );
    }
    expect((await openCredentials(sql, b, K1, 'standby_credentials')).size).toBe(0);
    // This machine needs no certificate, as for a credential of the registry; the parameters count here too.
    const here = `postgres://erp_client:${MARKER}@127.0.0.1:5432/erp_b`;
    expect(await setStandbyCredential(sql, ref, here, K1)).toBe('k1');
    expect(await refusal(setStandbyCredential(sql, ref, `${here}?user=erp_admin`, K1))).toContain(
      parameters,
    );
  });

  it('does not open as a registry credential, nor a registry value as a standby one', async () => {
    const b = id();
    await addRegistryRow(b);
    await saveStandby(sql, { id: b, ...local });
    await setStandbyCredential(sql, { id: b, role: 'client' }, url('client'), K1);
    await put(
      'database_credentials',
      b,
      'admin',
      sealSecret(url('admin'), credentialAad(b, 'admin'), K1),
    );
    // Each value is copied, as it stands, into the other table under the same id and role.
    const standby = (await sealedOf('standby_credentials', b, 'client')).sealed;
    const registry = (await sealedOf('database_credentials', b, 'admin')).sealed;
    await put('database_credentials', b, 'client', standby);
    await put('standby_credentials', b, 'admin', registry);
    expect(() => openSecret(standby, credentialAad(b, 'client'), K1)).toThrow();
    expect(await refusal(openCredentials(sql, b, K1, 'database_credentials', ['client']))).toBe(
      `the registry credential of ${b} for role client does not open with the keys`,
    );
    expect(await refusal(openStandbyCredential(sql, { id: b, role: 'admin' }, K1))).toBe(
      `the standby credential of ${b} for role admin does not open with the keys`,
    );
    // The two in their own places still open.
    const opened = await openCredentials(sql, b, K1, 'database_credentials', ['admin']);
    expect([...opened]).toEqual([['admin', url('admin')]]);
    expect(await openStandbyCredential(sql, { id: b, role: 'client' }, K1)).toBe(url('client'));
  });

  it('does not open for another database or another role', async () => {
    const [b, c] = [id(), id()];
    await saveStandby(sql, { id: b, ...local });
    await setStandbyCredential(sql, { id: b, role: 'client' }, url('client'), K1);
    const { sealed } = await sealedOf('standby_credentials', b, 'client');
    await put('standby_credentials', c, 'client', sealed);
    await put('standby_credentials', b, 'admin', sealed);
    expect(await refusal(openStandbyCredential(sql, { id: c, role: 'client' }, K1))).toContain(
      `of ${c} for role client does not open`,
    );
    expect(await refusal(openStandbyCredential(sql, { id: b, role: 'admin' }, K1))).toContain(
      `of ${b} for role admin does not open`,
    );
  });

  it('needs the keys, the standby row and the value, and says which is missing', async () => {
    const b = id();
    const ref = { id: b, role: 'migrator' };
    expect(await refusal(setStandbyCredential(sql, ref, url('migrator'), []))).toBe(
      'DATABASE_SECRET_KEYS is not set',
    );
    expect(await refusal(setStandbyCredential(sql, ref, url('migrator'), K1))).toBe(
      `database ${b} has no standby in the registry`,
    );
    await saveStandby(sql, { id: b, ...local });
    expect(await refusal(openStandbyCredential(sql, ref, K1))).toBe(
      `the standby credential of ${b} for role migrator is missing`,
    );
    await setStandbyCredential(sql, ref, url('migrator'), K1);
    expect(await refusal(openStandbyCredential(sql, ref, []))).toBe(
      `DATABASE_SECRET_KEYS is not set, so the standby credential of ${b} for role migrator cannot be opened`,
    );
    expect(await refusal(openStandbyCredential(sql, ref, K2))).toContain('does not open');
  });

  it('openCredentials opens every role of one id, and reads the key ring only for a value', async () => {
    const b = id();
    let asked = 0;
    const keys = () => {
      asked += 1;
      return K1;
    };
    await saveStandby(sql, { id: b, ...local });
    expect((await openCredentials(sql, b, keys, 'standby_credentials')).size).toBe(0);
    expect(asked).toBe(0);
    for (const role of ['replicator', 'migrator', 'client']) {
      await setStandbyCredential(sql, { id: b, role }, url(role), K1);
    }
    const all = await openCredentials(sql, b, keys, 'standby_credentials');
    expect([...all.keys()]).toEqual(['client', 'migrator', 'replicator']);
    expect(all.get('replicator')).toBe(url('replicator'));
    expect(asked).toBe(1);
    // One value that does not open refuses the lot, and is no matter for who does not ask for it.
    await sql.unsafe(
      `update platform.standby_credentials set sealed = 'x' where database_id = $1 and role = 'client'`,
      [b],
    );
    expect(await refusal(openCredentials(sql, b, K1, 'standby_credentials'))).toContain(
      `of ${b} for role client`,
    );
    const two = await openCredentials(sql, b, K1, 'standby_credentials', [
      'migrator',
      'replicator',
    ]);
    expect(two.size).toBe(2);
    await expect(openCredentials(sql, b, K1, 'databases' as CredentialTable)).rejects.toThrow(
      TypeError,
    );
    const malformed = () => loadSecretKeys({ DATABASE_SECRET_KEYS: `k1:${MARKER}` });
    expect(await refusal(openCredentials(sql, b, malformed, 'standby_credentials'))).toContain(
      'DATABASE_SECRET_KEYS entry 1',
    );
  });
});

describe('the row of a standby', () => {
  it('saveStandby inserts with the defaults, then changes what it is given and nothing else', async () => {
    const b = id();
    const rowOf = async () => (await listStandbyRows(sql)).find((r) => r.id === b);
    await saveStandby(sql, { id: b, ...local });
    const first = await rowOf();
    expect(first).toMatchObject({ ...local, state: 'preparing', providerRef: {}, error: null });
    expect(first).toMatchObject({ lagSeconds: null, checkedAt: null });

    const providerRef = { project: 'p1' };
    await saveStandby(sql, {
      id: b,
      host: 'neon',
      region: 'na',
      state: 'streaming',
      providerRef,
      error: 'late',
    });
    const second = await rowOf();
    expect(second).toMatchObject({ host: 'neon', region: 'na', state: 'streaming', providerRef });
    expect(second?.error).toBe('late');
    expect(second?.createdAt).toEqual(first?.createdAt);
    expect(second?.updatedAt.getTime()).toBeGreaterThan(first?.updatedAt.getTime() as number);

    await saveStandby(sql, { id: b, host: 'neon', region: 'na' });
    expect(await rowOf()).toMatchObject({ state: 'streaming', providerRef, error: 'late' });
    await saveStandby(sql, { id: b, host: 'neon', region: 'na', error: null });
    expect(await rowOf()).toMatchObject({ state: 'streaming', providerRef, error: null });
  });
});

describe('what a check and a retirement write', () => {
  const rowOf = async (b: string) => (await listStandbyRows(sql)).find((r) => r.id === b);

  it('recordStandbyStatus writes all pairs at once, keeps a state it does not know and adds no row', async () => {
    const [b, c, none] = [id(), id(), id()];
    await saveStandby(sql, { id: b, ...local, state: 'copying', error: 'broken' });
    await saveStandby(sql, { id: c, ...local, state: 'disabled' });
    const written = await recordStandbyStatus(sql, [
      { id: b, state: 'streaming', lagSeconds: 3, error: null },
      { id: c, state: null, lagSeconds: null, error: "it's gone" },
      { id: none, state: 'streaming', lagSeconds: 0, error: null },
    ]);
    expect(written.sort()).toEqual([b, c].sort());
    const first = await rowOf(b);
    expect(first).toMatchObject({ state: 'streaming', lagSeconds: 3, error: null });
    expect(first?.checkedAt).toBeInstanceOf(Date);
    expect(await rowOf(c)).toMatchObject({
      state: 'disabled',
      lagSeconds: null,
      error: "it's gone",
    });
    expect(await rowOf(none)).toBeUndefined();
    expect(await recordStandbyStatus(sql, [])).toEqual([]);
  });

  it('recordStandbyStatus leaves a row that says preparing, switched or retired as it is', async () => {
    for (const state of ['preparing', 'switched', 'retired'] as const) {
      const b = id();
      await saveStandby(sql, { id: b, ...local, state });
      const before = await rowOf(b);
      expect(
        await recordStandbyStatus(sql, [{ id: b, state: 'streaming', lagSeconds: 0, error: null }]),
      ).toEqual([]);
      expect(await rowOf(b)).toEqual(before);
    }
  });

  it('retireStandby deletes the credentials after the work, and nothing when that is refused', async () => {
    const b = id();
    const providerRef = { project: 'p1' };
    await saveStandby(sql, { id: b, ...local, state: 'streaming', providerRef, error: 'late' });
    await setStandbyCredential(sql, { id: b, role: 'client' }, url('client'), K1);
    const count = async () => (await openCredentials(sql, b, K1, 'standby_credentials')).size;
    await expect(
      retireStandby(sql, b, async () => {
        throw new Error('the primary refuses');
      }),
    ).rejects.toThrow('the primary refuses');
    expect([await count(), (await rowOf(b))?.state]).toEqual([1, 'streaming']);

    const seen: string[] = [];
    const work = async (state: string) => {
      seen.push(state);
    };
    expect(await retireStandby(sql, b, work)).toEqual({ was: 'streaming', credentials: 1 });
    expect(await rowOf(b)).toMatchObject({ state: 'retired', providerRef, error: null });
    expect(await count()).toBe(0);
    expect(await retireStandby(sql, b, work)).toEqual({ was: 'retired', credentials: 0 });
    expect(seen).toEqual(['streaming', 'retired']);
    expect(await refusal(retireStandby(sql, id(), work))).toContain('has no standby');
  });
});

describe('who reaches the tables through these functions', () => {
  it('erp_client and erp_admin get 42501; erp_admin only lists the standbys', async () => {
    const b = id();
    await saveStandby(sql, { id: b, ...local });
    await setStandbyCredential(sql, { id: b, role: 'client' }, url('client'), K1);
    const ref = { id: b, role: 'client' };
    const roles = [open('client'), open('admin')] as const;
    try {
      for (const app of roles) {
        for (const run of [
          () => openStandbyCredential(app, ref, K1),
          () => openCredentials(app, b, K1, 'standby_credentials'),
          () => openCredentials(app, b, K1, 'database_credentials'),
          () => saveStandby(app, { id: b, ...local }),
          () => resealStandbyCredentials(app, K1),
        ]) {
          await expect(run()).rejects.toMatchObject({ code: '42501' });
        }
      }
      const [client, admin] = roles;
      await expect(listStandbyRows(client)).rejects.toMatchObject({ code: '42501' });
      await expect(setStandbyCredential(client, ref, url('client'), K1)).rejects.toMatchObject({
        code: '42501',
      });
      // erp_admin finds the standby's row and is stopped at the credential.
      await expect(setStandbyCredential(admin, ref, url('client'), K1)).rejects.toMatchObject({
        code: '42501',
      });
      expect((await listStandbyRows(admin)).some((r) => r.id === b)).toBe(true);
    } finally {
      await Promise.all(roles.map((app) => app.end({ timeout: 5 })));
    }
  });
});

describe('resealStandbyCredentials', () => {
  let scratch = '';
  let db = sql;
  const rows = () =>
    db.unsafe(
      `select database_id, role, sealed, key_id from platform.standby_credentials order by 1, 2`,
    );
  beforeAll(async () => {
    scratch = await createScratch('erp_ts6a_stbseal_');
    db = open('migrator', scratch);
    for (const databaseId of ['b', 'c']) await saveStandby(db, { id: databaseId, ...local });
    await setStandbyCredential(db, { id: 'b', role: 'client' }, url('client'), K1);
    await setStandbyCredential(db, { id: 'b', role: 'migrator' }, url('migrator'), K2);
    await setStandbyCredential(db, { id: 'c', role: 'client' }, url('client', 'erp_c'), K1);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    if (db !== sql) await db.end({ timeout: 5 });
    dropScratch(scratch);
  }, SCRATCH_TIMEOUT_MS);

  it('stops at a value that opens with no key, with nothing changed', async () => {
    const before = await rows();
    // `b` is sealed again first, then `c` opens with neither key: the whole run is taken back.
    const K3 = ring('k3');
    await db.unsafe(
      `update platform.standby_credentials set sealed = $1, key_id = 'k3' where database_id = 'c'`,
      [sealSecret(url('client', 'erp_c'), standbyCredentialAad('c', 'client'), K3)],
    );
    const broken = await rows();
    expect(broken).not.toEqual(before);
    expect(await refusal(resealStandbyCredentials(db, [...K2, ...K1]))).toBe(
      'the standby credential of c for role client does not open with the keys',
    );
    expect(await rows()).toEqual(broken);
    expect(await refusal(resealStandbyCredentials(db, []))).toBe('DATABASE_SECRET_KEYS is not set');
    await setStandbyCredential(db, { id: 'c', role: 'client' }, url('client', 'erp_c'), K1);
  });

  it('seals every value under a new first key, and a second run changes nothing', async () => {
    const keys = [...K2, ...K1];
    expect(await resealStandbyCredentials(db, keys)).toEqual({
      first: 'k2',
      changed: { k1: 2 },
      unchanged: 1,
    });
    const after = await rows();
    expect(after.map((r) => r.key_id)).toEqual(['k2', 'k2', 'k2']);
    // The old key can go now.
    expect(await openStandbyCredential(db, { id: 'b', role: 'client' }, K2)).toBe(url('client'));
    expect(await openStandbyCredential(db, { id: 'c', role: 'client' }, K2)).toBe(
      url('client', 'erp_c'),
    );
    expect(await resealStandbyCredentials(db, keys)).toEqual({
      first: 'k2',
      changed: {},
      unchanged: 3,
    });
    expect(await rows()).toEqual(after);
  });
});

// The merge of TS6B and TS7C: the credential of `dispatch` has a ring of its own (TS6BS14d), which
// only the job workers and the operator hold, also while the two sides of a database change places.
describe('the credential of `dispatch` and its own ring', () => {
  const text = (kid: string) => `${kid}:${randomBytes(32).toString('base64')}`;
  const [shared, own] = [text('k1'), text('k1')];
  const rings: KeyRings = loadKeyRings({
    DATABASE_SECRET_KEYS: shared,
    DATABASE_DISPATCH_SECRET_KEYS: own,
  });
  const ownKeys = loadSecretKeys({ DATABASE_SECRET_KEYS: own });
  const ROLES = ['migrator', 'replicator', 'client', 'admin'];
  const swapped = async () => 'swap' as const;

  /** A database in service with a standby: every role on both sides, `dispatch` in the registry. */
  async function paired(): Promise<string> {
    const b = id();
    await addRegistryRow(b);
    await sql.unsafe(`update platform.databases set state = 'active' where id = $1`, [b]);
    await sql.unsafe('insert into platform.database_checks (database_id) values ($1)', [b]);
    await saveStandby(sql, { id: b, ...local, state: 'streaming' });
    for (const role of ROLES) {
      await put(
        'database_credentials',
        b,
        role,
        sealSecret(url(role, 'first'), credentialAad(b, role), rings.keys),
      );
      await setStandbyCredential(sql, { id: b, role }, url(role, 'second'), rings);
    }
    const sealed = sealSecret(url('dispatch', 'first'), credentialAad(b, 'dispatch'), ownKeys);
    await put('database_credentials', b, 'dispatch', sealed);
    return b;
  }
  const checked = async (b: string) =>
    (await sql.unsafe('select 1 from platform.database_checks where database_id = $1', [b])).length;
  const rolesIn = async (table: CredentialTable, b: string) =>
    (
      await sql.unsafe(`select role from platform.${table} where database_id = $1 order by 1`, [b])
    ).map((r) => String(r.role));

  it('is stored under its own ring, and under no other', async () => {
    const b = id();
    await saveStandby(sql, { id: b, ...local });
    const ref = { id: b, role: 'dispatch' };
    await setStandbyCredential(sql, ref, url('dispatch'), rings);
    const { sealed } = await sealedOf('standby_credentials', b, 'dispatch');
    const aad = standbyCredentialAad(b, 'dispatch');
    expect(openSecret(sealed, aad, ownKeys)).toBe(url('dispatch'));
    expect(() => openSecret(sealed, aad, rings.keys)).toThrow();
    expect(await openStandbyCredential(sql, ref, rings)).toBe(url('dispatch'));
    // A plain list is DATABASE_SECRET_KEYS alone.
    for (const run of [
      () => setStandbyCredential(sql, ref, url('dispatch'), rings.keys),
      () => openStandbyCredential(sql, ref, rings.keys),
    ]) {
      expect(await refusal(run())).toContain('DATABASE_DISPATCH_SECRET_KEYS is not set');
    }
    const other = { ...rings, dispatchKeys: () => ring('k1') };
    expect(await refusal(openStandbyCredential(sql, ref, other))).toBe(
      `the standby credential of ${b} for role dispatch does not open with the keys of DATABASE_DISPATCH_SECRET_KEYS`,
    );
  });

  it('a swap seals it with its own ring again, and ends the gate staff open a database by', async () => {
    const b = await paired();
    expect(await swapStandbyCredentials(sql, b, () => rings, swapped)).toBe('swapped');
    const { sealed } = await sealedOf('standby_credentials', b, 'dispatch');
    const aad = standbyCredentialAad(b, 'dispatch');
    expect(openSecret(sealed, aad, ownKeys)).toBe(url('dispatch', 'first'));
    expect(() => openSecret(sealed, aad, rings.keys)).toThrow();
    expect(await rolesIn('database_credentials', b)).toEqual([...ROLES].sort());
    const now = await openCredentials(sql, b, rings, 'database_credentials');
    expect(now.get('client')).toBe(url('client', 'second'));
    expect(await checked(b)).toBe(0);
  });

  it('a swap without its ring changes nothing; in a disaster it goes on and the credential is gone', async () => {
    const b = await paired();
    const without: KeyRings = { keys: rings.keys, dispatchKeys: () => [] };
    const before = await sealedOf('database_credentials', b, 'client');
    expect(await refusal(swapStandbyCredentials(sql, b, () => without, swapped))).toBe(
      `DATABASE_DISPATCH_SECRET_KEYS is not set, so the registry credential of ${b} for role dispatch cannot be opened`,
    );
    expect(await sealedOf('database_credentials', b, 'client')).toEqual(before);
    expect(await checked(b)).toBe(1);

    let unopened: readonly string[] = [];
    const decide = async (sides: { unopened: readonly string[] }) => {
      unopened = sides.unopened;
      return 'swap' as const;
    };
    const options = { withoutDispatch: true };
    expect(await swapStandbyCredentials(sql, b, () => without, decide, options)).toBe('swapped');
    expect(unopened).toEqual(['dispatch']);
    // Never left in the registry, where it would lead the job workers to the old side.
    for (const table of ['database_credentials', 'standby_credentials'] as const) {
      expect(await rolesIn(table, b)).toEqual([...ROLES].sort());
    }
  });

  it('any other credential that does not open stops a disaster too, and so does a retired database', async () => {
    const b = await paired();
    const other = { ...rings, keys: ring('k1') };
    const options = { withoutDispatch: true };
    expect(await refusal(swapStandbyCredentials(sql, b, () => other, swapped, options))).toContain(
      'does not open with the keys',
    );
    await sql.unsafe(`update platform.databases set state = 'retired' where id = $1`, [b]);
    expect(await refusal(swapStandbyCredentials(sql, b, () => rings, swapped, options))).toBe(
      `database ${b} is retired in the registry`,
    );
    expect(await rolesIn('database_credentials', b)).toContain('dispatch');
  });

  it(
    'a reseal of one ring leaves the credentials of the other',
    async () => {
      const scratch = await createScratch('erp_ts6a_stbring_');
      const db = open('migrator', scratch);
      try {
        await saveStandby(db, { id: 'b', ...local });
        for (const role of ['client', 'dispatch']) {
          await setStandbyCredential(db, { id: 'b', role }, url(role), rings);
        }
        const next: KeyRings = {
          keys: [...ring('k2'), ...rings.keys],
          dispatchKeys: () => [...ring('k3'), ...ownKeys],
        };
        const result = { changed: { k1: 1 }, unchanged: 0 };
        expect(await resealStandbyCredentials(db, next)).toEqual({ first: 'k2', ...result });
        expect(await resealStandbyCredentials(db, next, 'dispatch')).toMatchObject(result);
        expect(await refusal(resealStandbyCredentials(db, rings.keys, 'dispatch'))).toBe(
          'DATABASE_DISPATCH_SECRET_KEYS is not set',
        );
      } finally {
        await db.end({ timeout: 5 });
        dropScratch(scratch);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );
});
