// The reach of a tenant database (T12HS03, src/reach.ts): as which role `tenantReach` opens it for each
// state of the database and each way `erp_ops` can be wrong, the scope `withTickReach` with calls beside
// it, what follows a flip or a give-back, and what the openers with a role of their own do with a
// database that is not reached from here.
//
// The shared test databases are in the state of the run, so every case makes its database in the
// state it needs. A case that changes the role `erp_ops` itself runs on a private cluster.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startCluster } from '../../../../tools/standby/pg-local.mjs';
import { setDbRole } from '../../src/db-role.ts';
import {
  authDb,
  closeSnapshot,
  closeTenantToChanges,
  closeTenantUnless,
  commitChange,
  datedPartsByDatabase,
  datedPartsStatus,
  getTenantDb,
  probeIsolation,
  purgeOrder,
  purgeTenantBatch,
  purgeTenantData,
  SnapshotError,
  type SnapshotOverride,
  snapshotTenantDb,
  staffDatabaseIds,
  type TenantReach,
  TenantReachOffError,
  tenantIsOpen,
  tenantReach,
  tenantRowsLeft,
  withTickReach,
} from '../../src/index.ts';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import { forgetReach, opsAddressed, REACH_KEEP_MS } from '../../src/reach.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../../src/seal.ts';
import { endTenantPools, tenantDbFor } from '../../src/tenant-db.ts';
import { purgeTenant } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import {
  adminOnly,
  change,
  type Env,
  makeOps,
  on,
  only,
  open,
  platformUrl,
  processEnv,
  run,
  statesOfFile,
  tenantIn,
  tenantUrl,
} from '../ops-role/support.ts';

const inState = statesOfFile();
/** A table both roles may write. */
const TABLE = 'tenant.records';

/** The migrator's statements in the database of `env`, one after another. */
const asOwner = (env: Env, ...statements: string[]): Promise<void> =>
  on(tenantUrl(env), async (sql) => {
    for (const statement of statements) await sql.unsafe(statement);
  });

/** Makes the database of `env` say that it is `id`, as a migrate run of a further database does. */
const callIt = (env: Env, id: string): Promise<void> =>
  asOwner(
    env,
    `update hosting.settings set value = '${id}' where key = 'database_id'`,
    `update staff_reach.record set database_id = '${id}'`,
  );

/** One policy that names both roles: without `erp_ops`, or with it again. */
const policy = (env: Env, change: 'without' | 'with'): Promise<void> =>
  asOwner(
    env,
    `alter policy ticks_insert on feed.ticks
       to erp_migrator, erp_client, erp_admin${change === 'with' ? ', erp_ops' : ''}`,
  );

const WHO = 'select current_user::text as name';
/** The role a transaction of the tenant runs as, by a handle without a role. */
const who = async (tenantId: string): Promise<string> =>
  getTenantDb(tenantId).read(async (tx) => String((await tx.query(WHO))[0]?.name));
const whoIn = (tenantId: string): Promise<string> => withTickReach(() => who(tenantId));
const whoOnPlatform = async (): Promise<string> =>
  String((await authDb().query(WHO))[0]?.name ?? '');

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { code?: string };
  }
  throw new Error('expected a rejection');
}

/** How many audit rows of a tenant are in the database of `env`. */
const auditRows = (env: Env, tenantId: string): Promise<number> =>
  on(tenantUrl(env), async (sql) =>
    sql.begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const [row] = await tx.unsafe(
        `select (select count(*) from tenant.audit_log where tenant_id = $1::uuid)
              + (select count(*) from tenant.audit_log_v2 where tenant_id = $1::uuid) as n`,
        [tenantId],
      );
      return Number(row?.n);
    }),
  );

beforeAll(() => setDbRole('admin'));
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  setDbRole('client');
  resetRegistryCaches();
  await endTenantPools();
}, SCRATCH_TIMEOUT_MS);

type Case = [
  name: string,
  tables: (env: Env) => Env | Promise<Env>,
  a: TenantReach,
  b: TenantReach,
];

describe('tenantReach, by the state of the database', () => {
  const states: Partial<Record<'A' | 'B', Env>> = {};
  beforeAll(async () => {
    states.A = (await inState('A')).env;
    states.B = (await inState('B')).env;
  }, SCRATCH_TIMEOUT_MS);

  const rows: Case[] = [
    [
      'the addresses of both roles',
      (env) => env,
      { role: 'ops', state: 'A' },
      { role: 'ops', state: 'B' },
    ],
    [
      'addresses of erp_ops alone',
      (env) => only(env, 'OPS'),
      { role: 'ops', state: 'A' },
      { role: 'ops', state: 'B' },
    ],
    [
      'addresses of erp_admin alone',
      (env) => adminOnly(env),
      { role: 'admin', why: 'no credential', state: 'A' },
      { role: 'off', why: 'no credential', state: 'B' },
    ],
    [
      'a wrong password of erp_ops',
      (env) => ({
        ...env,
        OPS_TENANT_DATABASE_URL: tenantUrl(env, 'OPS').replace(/:[^:@/]+@/, ':wrong@'),
      }),
      { role: 'admin', why: 'no credential', state: 'A' },
      { role: 'off', why: 'no credential', state: 'B' },
    ],
    [
      'another login behind the address of erp_ops',
      (env) => ({ ...env, OPS_TENANT_DATABASE_URL: tenantUrl(env, 'ADMIN') }),
      { role: 'admin', why: 'unsafe', state: 'A' },
      { role: 'off', why: 'unsafe', state: 'B' },
    ],
  ];
  it.each(rows)('%s', async (_name, addresses, a, b) => {
    expect(await tenantReach('main', await addresses(states.A as Env))).toEqual(a);
    expect(await tenantReach('main', await addresses(states.B as Env))).toEqual(b);
  });

  it('erp_ops without usage on schema tenant is incomplete: erp_admin in state A, off in state B', async () => {
    for (const state of ['A', 'B'] as const) {
      const env = states[state] as Env;
      await asOwner(env, 'revoke usage on schema tenant from erp_ops');
      try {
        forgetReach('main', env);
        expect(await tenantReach('main', env)).toEqual({
          role: state === 'A' ? 'admin' : 'off',
          why: 'incomplete',
          state,
        });
      } finally {
        await asOwner(env, 'grant usage on schema tenant to erp_ops');
        forgetReach('main', env);
      }
    }
  });

  it('in state A one right, one policy or the grant on state() that erp_ops lacks is incomplete', async () => {
    const env = states.A as Env;
    const incomplete = { role: 'admin', why: 'incomplete', state: 'A' };
    const lacks = async (take: () => Promise<void>, give: () => Promise<void>) => {
      await take();
      try {
        forgetReach('main', env);
        expect(await tenantReach('main', env)).toEqual(incomplete);
      } finally {
        await give();
        forgetReach('main', env);
      }
      expect(await tenantReach('main', env)).toEqual({ role: 'ops', state: 'A' });
      forgetReach('main', env);
    };
    await lacks(
      () => asOwner(env, `revoke insert on ${TABLE} from erp_ops`),
      () => asOwner(env, `grant insert on ${TABLE} to erp_ops`),
    );
    await lacks(
      () => policy(env, 'without'),
      () => policy(env, 'with'),
    );
    await lacks(
      () => asOwner(env, 'revoke execute on function staff_reach.state() from erp_ops'),
      () => asOwner(env, 'grant execute on function staff_reach.state() to erp_ops'),
    );
  });

  it('a database that has not noted its id yet is no other one: erp_admin, incomplete', async () => {
    const env = states.A as Env;
    await asOwner(env, 'update staff_reach.record set database_id = null');
    try {
      forgetReach('main', env);
      expect(await tenantReach('main', env)).toEqual({
        role: 'admin',
        why: 'incomplete',
        state: 'A',
      });
    } finally {
      await asOwner(env, `update staff_reach.record set database_id = 'main'`);
      forgetReach('main', env);
    }
  });

  it('a database without the function is opened as erp_admin, its state unknown', async () => {
    const env = states.A as Env;
    await asOwner(env, 'alter function staff_reach.state() rename to state_off');
    try {
      forgetReach('main', env);
      expect(await tenantReach('main', env)).toEqual({
        role: 'admin',
        why: 'missing',
        state: null,
      });
    } finally {
      await asOwner(env, 'alter function staff_reach.state_off() rename to state');
      forgetReach('main', env);
    }
  });

  it(
    'the address of erp_ops at another database is never used: erp_admin in state A, off in state B',
    async () => {
      const [a, b] = [states.A as Env, states.B as Env];
      const other = (await inState('A')).env;
      await callIt(other, 'other');
      const astray = { OPS_TENANT_DATABASE_URL: tenantUrl(other, 'OPS') };
      const why = 'other database';
      expect(await tenantReach('main', { ...a, ...astray })).toEqual({
        role: 'admin',
        why,
        state: 'A',
      });
      expect(await tenantReach('main', { ...b, ...astray })).toEqual({
        role: 'off',
        why,
        state: 'B',
      });

      // Both wrong: no pool of the two is used, and a purge says so instead of ending as done.
      const both = { ...a, ...astray, ADMIN_TENANT_DATABASE_URL: tenantUrl(other, 'ADMIN') };
      expect(await tenantReach('main', both)).toEqual({ role: 'off', why, state: null });
      const tenantId = await on(platformUrl(a), tenantIn);
      await commitChange(tenantDbFor(tenantId, 'admin', a), change());
      const before = await auditRows(a, tenantId);
      expect(before).toBeGreaterThan(0);
      for (const purge of [
        () => purgeTenantData(tenantId, both),
        () => purgeOrder('main', both),
        () => purgeTenantBatch(tenantId, 'audit_log', 10, both),
        () => closeTenantToChanges(tenantId, both),
        () => closeTenantUnless(tenantId, async () => false, both),
        () => tenantRowsLeft(tenantId, undefined, both),
      ]) {
        const error = await rejection(purge());
        expect(error).toBeInstanceOf(TenantReachOffError);
        expect(error).toMatchObject({ code: 'TENANT_REACH_OFF', databaseId: 'main', why });
        expect(error.message).not.toMatch(/postgres/);
      }
      expect(await auditRows(a, tenantId)).toBe(before);
      // The same purge by the right addresses, of a tenant that a deletion closed (3002).
      await closeTenantToChanges(tenantId, a);
      await purgeTenantData(tenantId, a);
      expect(await auditRows(a, tenantId)).toBe(0);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('purges in state B as erp_ops', async () => {
    const env = states.B as Env;
    const tenantId = await on(platformUrl(env), tenantIn);
    await commitChange(tenantDbFor(tenantId, 'ops', env), change());
    expect(await auditRows(env, tenantId)).toBeGreaterThan(0);
    expect(await purgeOrder('main', env)).not.toEqual([]);
    expect(await rejection(purgeTenantData(tenantId, env))).toMatchObject({
      name: 'TenantNotBeingDeletedError',
    });
    expect(await closeTenantToChanges(tenantId, env)).toBe(true);
    await purgeTenantData(tenantId, env);
    expect(await auditRows(env, tenantId)).toBe(0);
  });

  it('closes a tenant to changes and looks for its last rows in both states as erp_ops', async () => {
    for (const env of [states.A, states.B] as Env[]) {
      const tenantId = await on(platformUrl(env), tenantIn);
      const db = tenantDbFor(tenantId, 'ops', env);
      await commitChange(db, change());
      // No look at the rows of a tenant that no deletion closed: it is a purge, taken back.
      expect(await rejection(tenantRowsLeft(tenantId, undefined, env))).toMatchObject({
        name: 'TenantNotBeingDeletedError',
      });

      const roles: string[] = [];
      const kept = (keep: boolean) =>
        closeTenantUnless(
          tenantId,
          async (tx) => {
            roles.push(String((await tx.query(WHO))[0]?.name));
            return keep;
          },
          env,
        );
      expect(await kept(true)).toBe(false);
      await commitChange(db, change()); // still open
      expect(await kept(false)).toBe(true);
      expect(roles).toEqual(['erp_ops', 'erp_ops']);
      expect(await rejection(commitChange(db, change()))).toMatchObject({
        name: 'TenantMovingError',
      });
      expect(await closeTenantToChanges(tenantId, env)).toBe(false); // closed already
      const held = await tenantRowsLeft(tenantId, undefined, env);
      expect(held.length).toBeGreaterThan(0);
      expect(await auditRows(env, tenantId)).toBeGreaterThan(0); // the look removed nothing

      await purgeTenantData(tenantId, env);
      expect(await tenantRowsLeft(tenantId, undefined, env)).toEqual([]);
    }
  });

  it('two targets that both call their database main never share an answer', async () => {
    const [a, b] = [adminOnly(states.A as Env), adminOnly(states.B as Env)];
    const answers = await Promise.all([a, b, a, b].map((env) => tenantReach('main', env)));
    expect(answers.map((r) => r.role)).toEqual(['admin', 'off', 'admin', 'off']);
    expect((await tenantReach('main', a)).role).toBe('admin');
    expect((await tenantReach('main', b)).role).toBe('off');
  });

  it('a database that does not answer is an error, not off', async () => {
    const gone = (url: string) => url.replace(/@[^/]+\//, '@127.0.0.1:1/');
    const a = states.A as Env;
    const env = { ...adminOnly(a), ADMIN_TENANT_DATABASE_URL: gone(tenantUrl(a, 'ADMIN')) };
    expect(await rejection(tenantReach('main', env))).toMatchObject({ code: 'ECONNREFUSED' });
    const ops = { ...a, OPS_TENANT_DATABASE_URL: gone(tenantUrl(a, 'OPS')) };
    expect(await rejection(tenantReach('main', ops))).toMatchObject({ code: 'ECONNREFUSED' });
  });

  it('the address of the local target counts beside local addresses only', () => {
    const named = (host: string): Env => {
      const url = `postgres://erp_admin:x@${host}/erp`;
      return { ADMIN_PLATFORM_DATABASE_URL: url, ADMIN_TENANT_DATABASE_URL: url };
    };
    expect(opsAddressed(named('localhost'))).toBe(true);
    expect(opsAddressed(named('127.0.0.1:5432'))).toBe(true);
    expect(opsAddressed(named('db.example.test'))).toBe(false);
    const away = named('db.example.test').ADMIN_TENANT_DATABASE_URL ?? '';
    expect(opsAddressed({ ...named('localhost'), ADMIN_TENANT_DATABASE_URL_B: away })).toBe(false);
  });
});

describe('withTickReach', () => {
  let env: Env = {};
  let tenantId = '';
  beforeAll(async () => {
    env = (await inState('A')).env;
    tenantId = await on(platformUrl(env), tenantIn);
  }, SCRATCH_TIMEOUT_MS);

  it('gives 50 interleaved calls inside and outside each its own role', async () => {
    processEnv(env);
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const names = await Promise.all(
      Array.from({ length: 50 }, async (_, i) => {
        await pause(i % 7);
        if (i % 2 === 0) return who(tenantId);
        return withTickReach(async () => {
          await pause(i % 5);
          const first = await who(tenantId);
          await pause(i % 3);
          return [first, await who(tenantId)].join();
        });
      }),
    );
    expect(names).toEqual(names.map((_, i) => (i % 2 === 0 ? 'erp_admin' : 'erp_ops,erp_ops')));
  });

  it('leaves the platform and a role that was named alone', async () => {
    processEnv(env);
    await withTickReach(async () => {
      expect(await whoOnPlatform()).toBe('erp_admin');
      expect(
        await getTenantDb(tenantId, 'admin').read(async (tx) => (await tx.query(WHO))[0]?.name),
      ).toBe('erp_admin');
      expect(await who(tenantId)).toBe('erp_ops');
    });
  });

  it('writes as erp_ops through commitChange', async () => {
    processEnv(env);
    const before = await auditRows(env, tenantId);
    const user = await withTickReach(() =>
      commitChange(getTenantDb(tenantId), {
        ...change(),
        apply: async (tx) => String((await tx.query(WHO))[0]?.name),
        audit: () => ({}),
      }),
    );
    expect(user).toBe('erp_ops');
    expect(await auditRows(env, tenantId)).toBe(before + 1);
  });

  it('ends with a throw, and a handle made inside it is an ordinary one afterwards', async () => {
    processEnv(env);
    expect(() =>
      withTickReach(() => {
        throw new Error('sync');
      }),
    ).toThrow('sync');
    expect(await who(tenantId)).toBe('erp_admin');
    await expect(
      withTickReach(async () => {
        expect(await who(tenantId)).toBe('erp_ops');
        throw new Error('later');
      }),
    ).rejects.toThrow('later');
    expect(await who(tenantId)).toBe('erp_admin');
    const handle = withTickReach(() => getTenantDb(tenantId));
    expect(await handle.read(async (tx) => (await tx.query(WHO))[0]?.name)).toBe('erp_admin');
  });

  it(
    'opens a tenant that moved to a database of another reach as that one is reached',
    async () => {
      const [from, to] = [(await inState('A')).env, (await inState('B')).env];
      await callIt(to, 'b');
      // `main` is not whole for erp_ops, so erp_admin opens it; `b` is erp_ops's alone.
      await policy(from, 'without');
      const both: Env = {
        ...from,
        ADMIN_TENANT_DATABASE_URL_B: tenantUrl(to, 'ADMIN'),
        OPS_TENANT_DATABASE_URL_B: tenantUrl(to, 'OPS'),
      };
      const moving = await on(platformUrl(from), tenantIn);
      processEnv(both);
      expect(await whoIn(moving)).toBe('erp_admin');
      await on(platformUrl(from), async (sql) => {
        await sql.unsafe(
          `insert into platform.databases (id, region) select 'b', region from platform.databases
          where id = 'main'`,
        );
        await sql.unsafe(`update platform.tenants set database_id = 'b' where id = $1`, [moving]);
      });
      await asOwner(from, `select hosting.set_state('${moving}'::uuid, 'moved', 'b')`);
      await asOwner(to, `select hosting.set_state('${moving}'::uuid, 'active', null)`);
      let ran = 0;
      const seen = await withTickReach(() =>
        getTenantDb(moving).read(async (tx) => {
          ran++;
          return (await tx.query('select current_user::text as name, current_database() as db'))[0];
        }),
      );
      expect(seen).toEqual({
        name: 'erp_ops',
        db: new URL(tenantUrl(to)).pathname.slice(1),
      });
      expect(ran).toBe(1);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('a state that changes under a running process', () => {
  let env: Env = {};
  let tenantId = '';
  const flip = () => on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
  const back = () => on(tenantUrl(env), (sql) => giveBack(sql, 'main'));
  beforeAll(async () => {
    env = (await inState('A')).env;
    tenantId = await on(platformUrl(env), tenantIn);
  }, SCRATCH_TIMEOUT_MS);

  it('meets a kept admin with a refusal before the function runs, and asks off anew each time', async () => {
    processEnv(adminOnly(env));
    expect(await whoIn(tenantId)).toBe('erp_admin');
    await flip();
    expect((await tenantReach('main')).role).toBe('admin'); // kept
    let ran = 0;
    const read = () =>
      withTickReach(() =>
        getTenantDb(tenantId).read(async () => {
          ran++;
        }),
      );
    const error = await rejection(read());
    expect(error).toBeInstanceOf(TenantReachOffError);
    expect(error).toMatchObject({ databaseId: 'main', why: 'no credential' });
    expect((await tenantReach('main')).role).toBe('off');
    expect(ran).toBe(0);
    await back();
    await read();
    expect(ran).toBe(1);
    expect(await tenantReach('main')).toEqual({
      role: 'admin',
      why: 'no credential',
      state: 'A',
    });
  });

  it('goes from a kept admin to erp_ops after a flip, and from a kept erp_ops to admin after a give-back', async () => {
    processEnv(env);
    // erp_ops lacks a policy in state A.
    await policy(env, 'without');
    expect(await whoIn(tenantId)).toBe('erp_admin');
    await policy(env, 'with');
    await flip();
    let ran = 0;
    const user = await withTickReach(() =>
      commitChange(getTenantDb(tenantId), {
        ...change(),
        apply: async (tx) => {
          ran++;
          return String((await tx.query(WHO))[0]?.name);
        },
        audit: () => ({}),
      }),
    );
    expect([user, ran]).toEqual(['erp_ops', 1]);
    expect(await tenantReach('main')).toEqual({ role: 'ops', state: 'B' });

    await back();
    await asOwner(env, 'revoke usage on schema hosting from erp_ops');
    expect((await tenantReach('main')).role).toBe('ops'); // kept
    expect(await whoIn(tenantId)).toBe('erp_admin');
    expect(await tenantReach('main')).toMatchObject({ role: 'admin', why: 'incomplete' });
    await asOwner(env, 'grant usage on schema hosting to erp_ops');
    forgetReach('main');
  });

  it('follows with a purge and the parts, whose one statement is refused whole', async () => {
    processEnv(env);
    await policy(env, 'without');
    expect((await tenantReach('main')).role).toBe('admin');
    await policy(env, 'with');
    await flip();
    expect(await datedPartsStatus('main')).not.toEqual([]);
    expect((await tenantReach('main')).role).toBe('ops');
    await back();
  });

  it('follows with each part of a deletion that is a transaction or closes the tenant', async () => {
    processEnv(env);
    const gone = await on(platformUrl(env), tenantIn);
    await commitChange(tenantDbFor(gone, 'admin', env), change());
    let asked = 0;
    const keep = async () => {
      asked++;
      return true;
    };
    for (const part of [
      async () => expect(await closeTenantUnless(gone, keep)).toBe(false),
      async () => expect(await tenantIsOpen(gone)).toBe(true),
      async () => expect(await closeTenantToChanges(gone)).toBe(true),
      async () => expect(await tenantIsOpen(gone)).toBe(false),
      async () => expect(await tenantRowsLeft(gone)).not.toEqual([]),
    ]) {
      await policy(env, 'without');
      forgetReach('main');
      expect((await tenantReach('main')).role).toBe('admin');
      await policy(env, 'with');
      await flip(); // the kept answer is wrong now
      await part();
      expect(await tenantReach('main')).toEqual({ role: 'ops', state: 'B' });
      await back();
      forgetReach('main');
    }
    expect(asked).toBe(1);
  });

  it('the purge of the test helpers works in both states: it goes as the owner', async () => {
    processEnv(env);
    for (const turn of [flip, back]) {
      const gone = await on(platformUrl(env), tenantIn);
      await commitChange(tenantDbFor(gone, 'client', env), change());
      expect(await auditRows(env, gone)).toBe(1);
      await purgeTenant(gone); // in state A, then in state B
      expect(await auditRows(env, gone)).toBe(0);
      await turn();
    }
  });

  it('asks once what may keep a tenant open, also when that meets a refusal itself', async () => {
    processEnv(env);
    const open = await on(platformUrl(env), tenantIn);
    let asked = 0;
    const error = await rejection(
      closeTenantUnless(open, async (tx) => {
        asked++;
        await tx.query('select 1 from staff_reach.record');
        return false;
      }),
    );
    // Proven open afterwards, over the pool of the reach.
    expect(error.name).toBe('TenantNotClosedError');
    expect([(error.cause as { code?: string }).code, asked]).toEqual(['42501', 1]);
  });

  it('never runs a function again that itself met a refusal', async () => {
    processEnv(env);
    let ran = 0;
    const error = await rejection(
      withTickReach(() =>
        getTenantDb(tenantId).read(async (tx) => {
          ran++;
          await tx.query('select 1 from staff_reach.record');
        }),
      ),
    );
    expect([error.code, ran]).toEqual(['42501', 1]);
  });

  it('asks again after a minute without any refusal', async () => {
    processEnv(env);
    forgetReach('main');
    expect((await tenantReach('main')).role).toBe('ops');
    await policy(env, 'without');
    expect((await tenantReach('main')).role).toBe('ops');
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + REACH_KEEP_MS);
    try {
      expect((await tenantReach('main')).role).toBe('admin');
    } finally {
      now.mockRestore();
      await policy(env, 'with');
      forgetReach('main');
    }
  });
});

describe('the list of databases, the probe and the parts', () => {
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  let env: Env = {};
  let main: Env = {};
  const others: Record<string, Env> = {};

  /** Registers a database with one sealed credential of `role`, or without any. */
  async function register(id: string, of: Env, role: 'admin' | 'ops' | null): Promise<void> {
    others[id] = of;
    await on(platformUrl(main), async (sql) => {
      await sql.unsafe(
        `insert into platform.databases (id, region, kind, host, state)
         select $1, region, 'shared', 'local', 'active' from platform.databases where id = 'main'`,
        [id],
      );
      if (!role) return;
      const url = tenantUrl(of, role === 'ops' ? 'OPS' : 'ADMIN');
      const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
      await sql.unsafe(
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ($1, $2, $3, 'k1')`,
        [id, role, sealSecret(url, credentialAad(id, role), keys)],
      );
    });
  }

  beforeAll(async () => {
    main = (await inState('A')).env;
    env = { ...only(main, 'ADMIN', 'OPS'), DATABASE_SECRET_KEYS: ring };
    // One with a credential of erp_admin only, one of erp_ops only, one that is off.
    for (const [id, state, role] of [
      ['p', 'A', 'admin'],
      ['q', 'B', 'ops'],
      ['z', 'B', 'admin'],
    ] as const) {
      const made = (await inState(state)).env;
      await callIt(made, id);
      await register(id, made, role);
    }
  }, SCRATCH_TIMEOUT_MS);

  it('staffDatabaseIds names each one, without asking for a credential', async () => {
    expect(await staffDatabaseIds(env)).toEqual(['main', 'p', 'q', 'z']);
    // No key ring, so no credential could be opened; and an address of any role names a database.
    const { DATABASE_SECRET_KEYS: _, ...bare } = env;
    bare.CLIENT_PLATFORM_DATABASE_URL = 'postgres://x@localhost/x';
    bare.CLIENT_TENANT_DATABASE_URL = 'postgres://x@localhost/x';
    bare.CLIENT_TENANT_DATABASE_URL_FAR = 'postgres://x@localhost/x';
    expect(await staffDatabaseIds(bare)).toEqual(['far', 'main', 'p', 'q', 'z']);
  });

  it('the probe and the status of the parts name all of them; the one that is off with the reason', async () => {
    const report = await probeIsolation({ env });
    expect(report.databases.map((d) => [d.id, d.defects])).toEqual([
      ['main', []],
      ['p', []],
      ['q', []],
    ]);
    for (const d of report.databases) expect(d.relations, d.id).toBeGreaterThan(0);
    expect(report.unreached).toEqual([{ id: 'z', reason: 'no credential' }]);
    expect(report.ok).toBe(false);

    const parts = await datedPartsByDatabase({ env });
    expect(parts.map((p) => [p.databaseId, p.parts.length > 0, p.unreached])).toEqual([
      ['main', true, null],
      ['p', true, null],
      ['q', true, null],
      ['z', false, 'no credential'],
    ]);
    expect(await rejection(datedPartsStatus('z', { env }))).toBeInstanceOf(TenantReachOffError);
  });

  it('a database that cannot be opened is unreached too, with a code and no address', async () => {
    const url = 'postgres://erp_ops:secret@127.0.0.1:1/gone';
    const broken = { ...env, OPS_TENANT_DATABASE_URL_X: url, ADMIN_TENANT_DATABASE_URL_X: url };
    const report = await probeIsolation({ env: broken, databaseIds: ['main', 'x'] });
    expect(report.databases.map((d) => d.id)).toEqual(['main']);
    expect(report.unreached).toEqual([{ id: 'x', reason: 'ECONNREFUSED' }]);
    expect(report.ok).toBe(false);
  });

  it.each([
    ['A', 'p'],
    ['B', 'q'],
  ])('finds a table without protection and a wrong policy in state %s', async (_state, id) => {
    const of = others[id] as Env;
    await asOwner(
      of,
      'create table tenant.zz_open (tenant_id uuid not null, id uuid not null, primary key (tenant_id, id))',
      'create table tenant.zz_wrong (tenant_id uuid not null, id uuid not null, primary key (tenant_id, id))',
      `select tenant_fn.protect('tenant.zz_wrong')`,
      `alter policy tenant_isolation on tenant.zz_wrong using (true)`,
    );
    try {
      const report = await probeIsolation({ env, databaseIds: [id] });
      const found = report.databases[0]?.defects.map((d) => `${d.code} ${d.relation}`);
      expect(found).toContain('rls_off tenant.zz_open');
      expect(found).toContain('policy_text tenant.zz_wrong');
      expect(report.unreached).toEqual([]);
      expect(report.ok).toBe(false);
    } finally {
      await asOwner(of, 'drop table tenant.zz_open, tenant.zz_wrong');
    }
  });

  it(
    'the probe asks the reach anew: a kept admin after a flip would only see less',
    async () => {
      const own = (await inState('A')).env;
      const alone = adminOnly(own);
      expect((await tenantReach('main', alone)).role).toBe('admin');
      await on(tenantUrl(own), (sql) => flipToOps(sql, 'main'));
      expect((await tenantReach('main', alone)).role).toBe('admin'); // kept
      const report = await probeIsolation({ env: alone, databaseIds: ['main'] });
      expect(report.databases).toEqual([]);
      expect(report.unreached).toEqual([{ id: 'main', reason: 'no credential' }]);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('a tenant in a snapshot', () => {
  let live: Env = {};
  let copy: Env = {};
  let tenantId = '';
  const named = (env: Env): SnapshotOverride => ({
    database: new URL(tenantUrl(env)).pathname.slice(1),
  });
  const read = async (override: SnapshotOverride): Promise<unknown[]> => {
    try {
      return await snapshotTenantDb(tenantId, override).read(async (tx) => {
        const [row] = await tx.query('select current_user::text as name, current_database() as db');
        return [row?.name, row?.db];
      });
    } finally {
      await closeSnapshot(override);
    }
  };
  beforeAll(async () => {
    live = (await inState('B')).env;
    copy = (await inState('A')).env;
    tenantId = await on(platformUrl(live), tenantIn);
  }, SCRATCH_TIMEOUT_MS);

  it('is read as erp_ops where the copy has its grant, else as erp_admin, whatever the live state', async () => {
    processEnv(live);
    const override = named(copy);
    expect(await read(override)).toEqual(['erp_ops', override.database]);
    // A copy of a moment before the grant: the live database has long been erp_ops's alone.
    await asOwner(copy, 'revoke usage on schema tenant from erp_ops');
    try {
      expect(await read(override)).toEqual(['erp_admin', override.database]);
      // A process without the address of erp_ops reads such a copy as well.
      processEnv(adminOnly(live));
      expect(await read(override)).toEqual(['erp_admin', override.database]);
    } finally {
      await asOwner(copy, 'grant usage on schema tenant to erp_ops');
    }
  });

  it('is refused on the live database itself without the grant, under every name of it', async () => {
    processEnv(live);
    expect(await read(named(live))).toEqual(['erp_ops', named(live).database]);
    await asOwner(live, 'revoke usage on schema tenant from erp_ops');
    try {
      for (const override of [{}, named(live), { host: 'localhost' }]) {
        const error = await rejection(read(override));
        expect(error).toBeInstanceOf(SnapshotError);
        expect(error.code).toBe('snapshot_live_refused');
        expect(error.message).not.toMatch(/postgres|localhost/);
      }
    } finally {
      await asOwner(live, 'grant usage on schema tenant to erp_ops');
    }
  });
});

describe('on a cluster of its own, where the role erp_ops itself changes', () => {
  let cluster: Awaited<ReturnType<typeof startCluster>>;
  /** Databases `a` and `b` of the cluster, in state A and B. */
  const states: Partial<Record<'A' | 'B', Env>> = {};
  const urls = (db: string): Env => ({
    ...Object.fromEntries(
      (['migrator', 'client', 'admin', 'ops'] as const).flatMap((role) => [
        [`${role.toUpperCase()}_PLATFORM_DATABASE_URL`, cluster.url(db, role)],
        [`${role.toUpperCase()}_TENANT_DATABASE_URL`, cluster.url(db, role)],
      ]),
    ),
  });
  const sql = (statement: string) => cluster.query('postgres', statement);

  beforeAll(async () => {
    cluster = await startCluster();
    await cluster.createDatabase('a');
    await run(urls('a'));
    await sql('create database b template a owner erp_migrator');
    await sql(`update pg_database set datacl = (select datacl from pg_database where datname = 'a')
                where datname = 'b'`);
    states.A = urls('a');
    states.B = urls('b');
    const owner = open(tenantUrl(states.B));
    try {
      await flipToOps(owner, 'main');
    } finally {
      await owner.end({ timeout: 5 });
    }
  }, SCRATCH_TIMEOUT_MS);
  afterAll(async () => {
    await endTenantPools();
    await cluster?.stop();
  }, SCRATCH_TIMEOUT_MS);

  const both = async (): Promise<TenantReach[]> => {
    const out: TenantReach[] = [];
    for (const state of ['A', 'B'] as const) {
      forgetReach('main', states[state]);
      out.push(await tenantReach('main', states[state]));
    }
    return out;
  };
  const WHOLE = [
    { role: 'ops', state: 'A' },
    { role: 'ops', state: 'B' },
  ];

  it.each([
    ['may make databases', 'alter role erp_ops createdb', 'alter role erp_ops nocreatedb'],
    ['reads past row security', 'alter role erp_ops bypassrls', 'alter role erp_ops nobypassrls'],
    ['is a member of a role', 'grant erp_client to erp_ops', 'revoke erp_client from erp_ops'],
  ])('one that %s is unsafe: erp_admin in state A, off in state B', async (_what, make, undo) => {
    expect(await both()).toEqual(WHOLE);
    await sql(make);
    try {
      expect(await both()).toEqual([
        { role: 'admin', why: 'unsafe', state: 'A' },
        { role: 'off', why: 'unsafe', state: 'B' },
      ]);
    } finally {
      await sql(undo);
    }
    expect(await both()).toEqual(WHOLE);
  });

  it(
    'a database of the registry whose erp_ops is not plain is not opened as erp_ops',
    async () => {
      const ring = `k1:${randomBytes(32).toString('base64')}`;
      const main = (await inState('A')).env;
      const url = cluster.url('a', 'ops');
      await asOwner(states.A as Env, `update staff_reach.record set database_id = 'far'`);
      await on(platformUrl(main), async (platform) => {
        await platform.unsafe(
          `insert into platform.databases (id, region, kind, host, state)
         select 'far', region, 'shared', 'local', 'active' from platform.databases where id = 'main'`,
        );
        const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
        await platform.unsafe(
          `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ('far', 'ops', $1, 'k1')`,
          [sealSecret(url, credentialAad('far', 'ops'), keys)],
        );
      });
      const env = { ...main, DATABASE_SECRET_KEYS: ring };
      try {
        expect(await tenantReach('far', env)).toEqual({ role: 'ops', state: 'A' });
        await sql('alter role erp_ops createrole');
        forgetReach('far', env);
        // The registry has no credential of erp_admin for it, so nobody opens it.
        expect(await tenantReach('far', env)).toEqual({ role: 'off', why: 'unsafe', state: 'A' });
      } finally {
        await sql('alter role erp_ops nocreaterole');
        await asOwner(states.A as Env, `update staff_reach.record set database_id = 'main'`);
      }
    },
    SCRATCH_TIMEOUT_MS,
  );

  it('without a login of erp_ops state B is off by one call of state(), as erp_admin alone', async () => {
    const env = adminOnly(states.B as Env);
    await sql(`alter system set log_connections = on`);
    await sql(`alter system set log_line_prefix = '%u@%d '`);
    await sql(`alter system set log_statement = 'all'`);
    await sql('select pg_reload_conf()');
    await new Promise((r) => setTimeout(r, 300));
    // New connections, so that the log has them.
    await endTenantPools();
    const log = () => readFileSync(join(cluster.dir, 'postgres.log'), 'utf8');
    const start = log().length;
    try {
      expect(await tenantReach('main', env)).toEqual({
        role: 'off',
        why: 'no credential',
        state: 'B',
      });
    } finally {
      await sql('alter system reset all');
      await sql('select pg_reload_conf()');
    }
    const lines = log().slice(start).split('\n');
    expect(lines.filter((l) => /erp_ops/.test(l) && /connection|^erp_ops@/.test(l))).toEqual([]);
    expect(lines.some((l) => /connection authorized: user=erp_admin database=b/.test(l))).toBe(
      true,
    );
    const ran = lines.filter((l) => /^erp_admin@b LOG: {2}(statement|execute)/.test(l));
    expect(ran.length).toBeGreaterThan(0);
    // The driver's own look at the array types of a new connection is the only other one.
    const own = ran.filter((l) => !/pg_catalog\.pg_type/.test(l));
    expect(own).toHaveLength(1);
    expect(log().slice(start)).toContain('from staff_reach.state() s');
  });

  it('a role that does not exist is missing: erp_admin in state A, off in state B', async () => {
    await endTenantPools();
    await sql('alter role erp_ops rename to erp_gone');
    try {
      expect(await both()).toEqual([
        { role: 'admin', why: 'missing', state: 'A' },
        { role: 'off', why: 'missing', state: 'B' },
      ]);
      // Made again without its grants, as the way back leaves it until the next migrate run.
      await sql(makeOps().replace('erp_ops_local', new URL(cluster.url('a', 'ops')).password));
      expect(await both()).toEqual([
        { role: 'admin', why: 'incomplete', state: 'A' },
        { role: 'off', why: 'incomplete', state: 'B' },
      ]);
    } finally {
      await sql('drop role if exists erp_ops');
      await sql('alter role erp_gone rename to erp_ops');
    }
  });
});
