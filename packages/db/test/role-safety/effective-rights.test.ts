// What the check of a role finds since T12HS15b (docs/contracts/tenancy.md §4.3), each planted alone:
// - kind `admin`, in a database in state B: anything `erp_admin` still holds in effect;
// - every kind: a setting for everybody that starts sessions without the guard triggers;
// - kind `ops`: what walks past row security.
// Roles, settings of a database and rights on parameters are tried on a private cluster: they belong to
// the cluster, and other tests run beside this one.
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { type CheckedKind, unsafeRoleReason } from '../../src/role-check.ts';
import { assertSafeDbRole, assertSafeDbRoleAt } from '../../src/role-safety.ts';
import {
  type Env,
  makeOps,
  on,
  type RoleCluster,
  roleCluster,
  run,
  tenantUrl,
} from '../ops-role/support.ts';

const CLUSTER_MS = 240_000;
const KINDS = ['client', 'admin', 'ops'] as const;

let own: RoleCluster | undefined;
const cluster = (): RoleCluster => {
  if (!own) throw new Error('the cluster has not started');
  return own;
};
/** One database in each state, both with the platform's schemas beside the tenant's. */
let inA: Env;
let inB: Env;

beforeAll(async () => {
  own = await roleCluster();
  inA = await own.migrated('state_a');
  inB = await own.migrated('state_b');
  await own.sql(makeOps());
  await run(inA);
  await run(inB);
  await on(tenantUrl(inB), (sql) => flipToOps(sql, 'main'));
}, CLUSTER_MS);
afterAll(async () => {
  await own?.stop();
}, CLUSTER_MS);
afterEach(() => {
  vi.unstubAllEnvs();
  resetRegistryCaches();
});

const reasonOf = (check: Promise<unknown>): Promise<string> =>
  check.then(
    () => 'safe',
    (e: unknown) => (e as { reason?: string }).reason ?? `other: ${String(e)}`,
  );

/**
 * What every form of the check says of `kind` in the database of `env`: over its addresses, over one
 * address that is not in the environment yet, and of the named role over a connection of the owner.
 */
async function answers(kind: CheckedKind, env: Env): Promise<string[]> {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  const name = { client: 'CLIENT', admin: 'ADMIN', ops: 'OPS' } as const;
  return [
    await reasonOf(assertSafeDbRole(kind)),
    await reasonOf(assertSafeDbRoleAt(kind, [tenantUrl(env, name[kind])])),
    await on(
      tenantUrl(env),
      async (sql) => (await unsafeRoleReason(sql, `erp_${kind}`, kind)) ?? 'safe',
    ),
  ];
}
const all = (reason: string): string[] => [reason, reason, reason];

/** Statements as the superuser in a database of the cluster. */
async function plant(db: string, statements: readonly string[]): Promise<void> {
  for (const statement of statements) await cluster().cluster.query(db, statement);
}

interface Planted {
  title: string;
  make: string[];
  undo: string[];
}
/** Each is refused while it stands, and passes again after it was taken back. */
async function whilePlanted(
  db: string,
  env: Env,
  { make, undo }: Planted,
  kind: CheckedKind,
  reason: string,
): Promise<void> {
  await plant(db, make);
  try {
    expect(await answers(kind, env)).toEqual(all(reason));
  } finally {
    await plant(db, undo);
  }
  expect(await answers(kind, env)).toEqual(all('safe'));
}

/** What gives `erp_admin` something in the tenant schemas. */
const RIGHTS: Planted[] = [
  {
    title: 'usage on a schema',
    make: ['grant usage on schema tenant to erp_admin'],
    undo: ['revoke usage on schema tenant from erp_admin'],
  },
  {
    title: 'a right on a table',
    make: ['grant delete on tenant.outbox to erp_admin'],
    undo: ['revoke delete on tenant.outbox from erp_admin'],
  },
  {
    title: 'a right on one column',
    make: ['grant select (tenant_id) on tenant.outbox to erp_admin'],
    undo: ['revoke select (tenant_id) on tenant.outbox from erp_admin'],
  },
  {
    title: 'a function',
    make: [
      `create function tenant.planted() returns int language sql as 'select 1'`,
      'revoke all on function tenant.planted() from public',
      'grant execute on function tenant.planted() to erp_admin',
    ],
    undo: ['drop function tenant.planted()'],
  },
  {
    title: 'a right on a sequence',
    make: [
      'create sequence tenant.planted_seq',
      'grant usage on sequence tenant.planted_seq to erp_admin',
    ],
    undo: ['drop sequence tenant.planted_seq'],
  },
  {
    title: 'a right on a table through PUBLIC',
    make: ['grant select on tenant.outbox to public'],
    undo: ['revoke select on tenant.outbox from public'],
  },
  {
    title: 'a right in a schema no migration made',
    make: [
      'create schema later',
      'create table later.t (a int)',
      'grant select on later.t to erp_admin',
    ],
    undo: ['drop schema later cascade'],
  },
  {
    title: 'the record of the state itself',
    make: ['grant select on staff_reach.record to erp_admin'],
    undo: ['revoke select on staff_reach.record from erp_admin'],
  },
  {
    title: 'a membership in pg_read_all_data, which no list of grants shows',
    make: ['grant pg_read_all_data to erp_admin'],
    undo: ['revoke pg_read_all_data from erp_admin'],
  },
  {
    title: 'a membership that gives nothing by itself',
    make: ['grant pg_monitor to erp_admin with inherit false, set false'],
    undo: ['revoke pg_monitor from erp_admin'],
  },
];

describe('what erp_admin holds in a database in state B', () => {
  it('is nothing after the flip, but for the bookkeeping where the platform is there too', async () => {
    const books = await on(tenantUrl(inB), (sql) =>
      sql.unsafe(
        `select n.nspname from pg_namespace n join pg_class c on c.relnamespace = n.oid
          where c.relname = 'online_steps' and has_schema_privilege('erp_admin', n.oid, 'USAGE')`,
      ),
    );
    expect(books.length).toBeGreaterThan(0);
    for (const kind of KINDS) expect(await answers(kind, inB), kind).toEqual(all('safe'));
  });

  it.each(RIGHTS)('$title: tenant-privilege, and safe without it', async (planted) => {
    await whilePlanted('state_b', inB, planted, 'admin', 'tenant-privilege');
  });

  it('counts for kind admin alone', async () => {
    await plant('state_b', ['grant delete on tenant.outbox to erp_admin']);
    try {
      for (const kind of ['client', 'ops'] as const) {
        expect(await answers(kind, inB), kind).toEqual(all('safe'));
      }
    } finally {
      await plant('state_b', ['revoke delete on tenant.outbox from erp_admin']);
    }
  });

  it('is not a default privilege, which gives nothing by itself', async () => {
    const defaults = 'alter default privileges for role erp_migrator in schema tenant';
    await plant('state_b', [`${defaults} grant select on tables to erp_admin`]);
    try {
      expect(await answers('admin', inB)).toEqual(all('safe'));
    } finally {
      await plant('state_b', [`${defaults} revoke select on tables from erp_admin`]);
    }
  });

  it('is not asked in state A, nor of a database without a record', async () => {
    await plant('state_a', ['grant pg_read_all_data to erp_admin']);
    try {
      expect(await answers('admin', inA)).toEqual(all('safe'));
      const bare = await cluster().empty('bare');
      expect(await answers('admin', bare)).toEqual(all('safe'));
    } finally {
      await plant('state_a', ['revoke pg_read_all_data from erp_admin']);
    }
  });

  it(
    'is refused no more once the rights were given back',
    async () => {
      const env = await cluster().migrated('back');
      await run(env);
      await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
      await plant('back', ['grant usage on schema tenant to erp_admin']);
      expect(await answers('admin', env)).toEqual(all('tenant-privilege'));
      await on(tenantUrl(env), (sql) => giveBack(sql, 'main'));
      expect(await answers('admin', env)).toEqual(all('safe'));
    },
    CLUSTER_MS,
  );

  it('a state that erp_admin may not ask for is an error, never safe', async () => {
    await plant('state_b', [
      'revoke execute on function staff_reach.state() from erp_admin',
      'grant usage on schema tenant to erp_admin',
    ]);
    try {
      const [environment, address] = await answers('admin', inB);
      expect(environment).toMatch(/^other: .*permission denied/);
      expect(address).toMatch(/^other: .*could not be checked [(]SQLSTATE 42501[)]/);
    } finally {
      await plant('state_b', [
        'revoke usage on schema tenant from erp_admin',
        'grant execute on function staff_reach.state() to erp_admin',
      ]);
    }
    expect(await answers('admin', inB)).toEqual(all('safe'));
  });

  it(
    'is none when the rights are given back while the check runs',
    async () => {
      const env = await cluster().migrated('while_back');
      await run(env);
      await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
      await on(tenantUrl(env), (owner) =>
        on(tenantUrl(env, 'ADMIN'), async (sql) => {
          let asked = 0;
          // The state is B when it is asked for, and A before the rights are looked at.
          const between = {
            unsafe: async (text: string, params?: never[]) => {
              const rows = await sql.unsafe(text, params);
              if (/from staff_reach[.]state[(][)]/.test(text) && ++asked === 1) {
                expect(rows).toMatchObject([{ state: 'B' }]);
                await giveBack(owner, 'main');
              }
              return rows;
            },
          } as unknown as typeof sql;
          expect(await unsafeRoleReason(between, 'erp_admin', 'admin')).toBeNull();
          expect(asked).toBeGreaterThan(0);
        }),
      );
    },
    CLUSTER_MS,
  );
});

describe('a setting that starts sessions without the guard triggers', () => {
  const REPLICA: Planted[] = [
    {
      title: 'of the database',
      make: [`alter database state_a set session_replication_role = 'replica'`],
      undo: ['alter database state_a reset session_replication_role'],
    },
    {
      title: 'of all roles',
      make: [`alter role all set session_replication_role = 'replica'`],
      undo: ['alter role all reset session_replication_role'],
    },
    {
      title: 'of all roles in the database',
      make: [`alter role all in database state_a set session_replication_role = 'Replica'`],
      undo: ['alter role all in database state_a reset session_replication_role'],
    },
    {
      title: 'of the database, to a value that is not origin either',
      make: [`alter database state_a set session_replication_role = 'local'`],
      undo: ['alter database state_a reset session_replication_role'],
    },
  ];
  it.each(REPLICA.flatMap((planted) => KINDS.map((kind) => ({ ...planted, kind }))))(
    '$title: refused for $kind, and safe after the reset',
    async ({ kind, ...planted }) => {
      await whilePlanted('state_a', inA, planted, kind, 'replica-mode');
    },
  );

  it.each(KINDS)('of the role %s alone is refused too', async (kind) => {
    const planted = {
      title: '',
      make: [`alter role erp_${kind} set session_replication_role = 'replica'`],
      undo: [`alter role erp_${kind} reset session_replication_role`],
    };
    await whilePlanted('state_a', inA, planted, kind, 'replica-mode');
  });

  it('of the server is seen by the role itself', async () => {
    const reload = 'select pg_reload_conf()';
    const seen = (value: string) =>
      vi.waitFor(async () =>
        expect(
          await on(tenantUrl(inA), (sql) => sql.unsafe('show session_replication_role')),
        ).toEqual([{ session_replication_role: value }]),
      );
    await plant('state_a', [`alter system set session_replication_role = 'replica'`, reload]);
    try {
      await seen('replica');
      for (const kind of KINDS) {
        expect((await answers(kind, inA)).slice(0, 2), kind).toEqual([
          'replica-mode',
          'replica-mode',
        ]);
      }
    } finally {
      await plant('state_a', ['alter system reset session_replication_role', reload]);
      await seen('origin');
    }
    for (const kind of KINDS) expect(await answers(kind, inA), kind).toEqual(all('safe'));
  });

  it('of the session that asks is not that of the role it names', async () => {
    const parameter = 'on parameter session_replication_role';
    await plant('state_a', [`grant set ${parameter} to erp_migrator`]);
    try {
      await on(tenantUrl(inA), async (sql) => {
        await sql.unsafe(`set session_replication_role = 'replica'`);
        for (const kind of KINDS) {
          expect(await unsafeRoleReason(sql, `erp_${kind}`, kind), kind).toBeNull();
        }
      });
    } finally {
      await plant('state_a', [`revoke set ${parameter} from erp_migrator`]);
    }
  });

  it('is none when it says origin, is of another database or sets something else', async () => {
    await plant('state_a', [
      `alter database state_a set session_replication_role = 'origin'`,
      `alter database state_b set session_replication_role = 'replica'`,
      `alter database state_a set statement_timeout = '1min'`,
      `alter role all set application_name = 'session_replication_role=replica'`,
    ]);
    try {
      for (const kind of KINDS) expect(await answers(kind, inA), kind).toEqual(all('safe'));
    } finally {
      await plant('state_a', [
        'alter database state_a reset all',
        'alter database state_b reset all',
        'alter role all reset all',
      ]);
    }
  });
});

describe('what walks past row security, for erp_ops', () => {
  const onTable = (right: string, table: string, to = 'erp_ops'): Planted => ({
    title: `${right} on ${table} to ${to}`,
    make: [`grant ${right} on ${table} to ${to}`],
    undo: [`revoke ${right} on ${table} from ${to}`],
  });
  const CASES: (Planted & { reason: string })[] = [
    { ...onTable('truncate', 'tenant.outbox'), reason: 'table-privilege' },
    { ...onTable('references', 'tenant.outbox'), reason: 'table-privilege' },
    { ...onTable('references (tenant_id)', 'tenant.outbox'), reason: 'table-privilege' },
    { ...onTable('trigger', 'tenant.outbox'), reason: 'table-privilege' },
    { ...onTable('truncate', 'tenant.outbox', 'public'), reason: 'table-privilege' },
    {
      title: 'TRIGGER on a table of a schema no migration made',
      make: ['create table public.t (a int)', 'grant trigger on public.t to erp_ops'],
      undo: ['drop table public.t'],
      reason: 'table-privilege',
    },
    {
      title: 'TRUNCATE on a partitioned table',
      make: [
        'create table public.parts (a int) partition by list (a)',
        'grant truncate on public.parts to erp_ops',
      ],
      undo: ['drop table public.parts'],
      reason: 'table-privilege',
    },
    {
      title: 'a function that reads a file of the server',
      make: ['grant execute on function pg_read_file(text) to erp_ops'],
      undo: ['revoke execute on function pg_read_file(text) from erp_ops'],
      reason: 'system-function',
    },
    {
      title: 'SET on a parameter',
      make: ['grant set on parameter log_statement to erp_ops'],
      undo: ['revoke set on parameter log_statement from erp_ops'],
      reason: 'parameter-privilege',
    },
    {
      title: 'ALTER SYSTEM on a parameter, through PUBLIC',
      make: ['grant alter system on parameter log_statement to public'],
      undo: ['revoke alter system on parameter log_statement from public'],
      reason: 'parameter-privilege',
    },
    {
      title: 'CREATE on pg_toast',
      make: ['grant create on schema pg_toast to erp_ops'],
      undo: ['revoke create on schema pg_toast from erp_ops'],
      reason: 'may-create',
    },
  ];
  it.each(CASES)('$title: $reason, and safe without it', async ({ reason, ...planted }) => {
    await whilePlanted('state_b', inB, planted, 'ops', reason);
  });

  it(
    'stays safe for the role a role with CREATEROLE made, in a database that one owns',
    async () => {
      // The layout of a host: no superuser for anybody, the owner role makes the others.
      const env = await cluster().migrated('hosted');
      await run(env);
      await plant('hosted', [
        `create role host_owner login createrole createdb password 'x'`,
        'grant erp_ops to host_owner with admin true, inherit false, set false',
        'alter database hosted owner to host_owner',
      ]);
      for (const kind of KINDS) expect(await answers(kind, env), kind).toEqual(all('safe'));
      await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
      for (const kind of KINDS) expect(await answers(kind, env), kind).toEqual(all('safe'));
    },
    CLUSTER_MS,
  );
});

describe('on a hot standby, where nothing can be written', () => {
  it(
    'answers the same: safe in either state, and refused for a right that stands',
    async () => {
      const server = cluster().cluster;
      const signal = join(server.dir, 'data', 'standby.signal');
      const between = async (change: () => void) => {
        await server.kill();
        change();
        await server.restart();
      };
      const everywhere = async (admin: string) => {
        const [row] = await on(tenantUrl(inB), (sql) =>
          sql.unsafe('select pg_is_in_recovery() as r'),
        );
        expect(row?.r).toBe(true);
        for (const env of [inA, inB]) {
          for (const kind of KINDS) {
            const expected = env === inB && kind === 'admin' ? admin : 'safe';
            expect(await answers(kind, env), kind).toEqual(all(expected));
          }
        }
      };
      await between(() => writeFileSync(signal, ''));
      await everywhere('safe');
      await between(() => rmSync(signal));
      await plant('state_b', ['grant usage on schema tenant to erp_admin']);
      await between(() => writeFileSync(signal, ''));
      await everywhere('tenant-privilege');
      await between(() => rmSync(signal));
      await plant('state_b', ['revoke usage on schema tenant from erp_admin']);
    },
    CLUSTER_MS,
  );
});
