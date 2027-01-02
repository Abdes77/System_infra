// What a run takes from `erp_ops` while it may give it nothing (T12H repair 8, ops-reach.ts): a role that
// was safe and is not any more keeps its rights and the default privileges of `erp_migrator`, so a table of
// a later file comes with all four verbs. What the file then takes from the staff role must go from
// `erp_ops` too, and nothing may be given. The same while `erp_admin` is not a plain role.
//
// A private cluster, because each case changes a role itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import {
  differences,
  type Env,
  makeOps,
  on,
  type RoleCluster,
  reachOf,
  roleCluster,
  run,
  someTenantFiles,
  tenantFiles,
  tenantRights,
  tenantUrl,
} from './support.ts';

const files = tenantFiles();
const some = someTenantFiles();
let cluster: RoleCluster | undefined;
const own = () => {
  if (!cluster) throw new Error('no cluster');
  return cluster;
};
beforeAll(async () => {
  cluster = await roleCluster();
  await own().sql(makeOps());
}, SCRATCH_TIMEOUT_MS);
afterAll(() => cluster?.stop(), SCRATCH_TIMEOUT_MS);

/** A database in which `erp_ops` was safe once: it holds what `erp_admin` holds. */
async function wasSafe(name: string): Promise<Env> {
  const env = await own().migrated(name);
  await run(env);
  expect(await differences(env)).toEqual([]);
  return env;
}

/** What `erp_ops` holds beyond `erp_admin`, by name. */
const beyond = async (env: Env): Promise<string[]> =>
  (await differences(env))
    .filter((d) => d.change === 'beyond')
    .map((d) => `${d.right} on ${d.object}`);

/** Each way in which nothing may be given: how it comes, how it goes, and what the run says. */
const REASONS = [
  {
    name: 'setting',
    sql: `alter role erp_ops set work_mem = '5MB'`,
    undo: 'alter role erp_ops reset all',
    reason: 'erp_ops is not a safe role (has-setting)',
  },
  {
    name: 'member',
    sql: 'create role somebody login; grant erp_ops to somebody',
    undo: 'drop role somebody',
    reason: 'erp_ops is not a safe role (has-member)',
  },
  {
    name: 'powers',
    sql: 'grant pg_read_all_data to erp_admin',
    undo: 'revoke pg_read_all_data from erp_admin',
    reason: 'erp_admin is not a plain role (member-of-role)',
  },
];

describe.each(REASONS)('nothing may be given ($name)', ({ name, sql: unsafe, undo, reason }) => {
  it(
    'what a file narrows goes from erp_ops too, nothing is given, and the next safe run mends all',
    async () => {
      const env = await wasSafe(name);
      await own().sql(unsafe);
      try {
        const ran = await run(env, {
          extraFiles: files({
            '9600_narrows.sql': `
              create table tenant.ledger (tenant_id uuid primary key);
              select tenant_fn.protect('tenant.ledger');
              create table lifecycle.given (id int primary key);
              do $do$ declare r name := staff_reach.staff_role(); begin
                execute format('revoke update, delete on tenant.ledger from %I', r);
                execute format('revoke delete on tenant.records from %I', r);
                execute format('revoke execute on function tenant_fn.purge_tenant(uuid) from %I', r);
                execute format('alter default privileges in schema tenant
                                  revoke delete on tables from %I', r);
                execute format('alter policy ticks_read on feed.ticks to erp_client, erp_migrator');
                execute format('grant select on lifecycle.given to %I', r);
              end $do$;`,
            // Made after the default privileges were narrowed.
            '9601_by_default.sql': 'create table tenant.by_default (tenant_id uuid primary key);',
          }),
        });
        expect(ran.applied.map((f) => f.name)).toEqual(['9600_narrows.sql', '9601_by_default.sql']);
        expect(ran.lines).toContain(
          `migrate: reach ${name}: warning: ${reason}: nothing was given to it`,
        );
        // The default privileges that are left are said: they give without a run.
        expect(ran.lines).toContain(
          `migrate: reach ${name}: warning: the default privileges erp_ops was given before stay, as ` +
            'far as erp_admin has them: a new table comes with them',
        );
        expect(ran.lines.filter((l) => l.includes('holds beyond erp_admin'))).toEqual([]);
        expect(await beyond(env)).toEqual([]);
        await on(tenantUrl(env), async (sql) => {
          const held = await reachOf(sql, 'erp_ops');
          const of = (object: string) => held.filter((r) => r.endsWith(` on ${object}`));
          expect(of('tenant.ledger')).toEqual([
            'INSERT on tenant.ledger',
            'SELECT on tenant.ledger',
          ]);
          expect(of('tenant.records')).not.toContain('DELETE on tenant.records');
          expect(of('tenant_fn.purge_tenant')).toEqual([]);
          expect(of('tenant.by_default')).toEqual([
            'INSERT on tenant.by_default',
            'SELECT on tenant.by_default',
            'UPDATE on tenant.by_default',
          ]);
          expect(held).not.toContain('default DELETE on r in tenant');
          expect(held).not.toContain('policy ticks_read on feed.ticks');
          // Given to erp_admin by the file, and to erp_ops by nobody.
          expect(of('lifecycle.given')).toEqual([]);
        });
      } finally {
        await own().sql(...undo.split('; '));
      }
      await run(env);
      expect(await differences(env)).toEqual([]);
      await on(tenantUrl(env), async (sql) =>
        expect(await reachOf(sql, 'erp_ops')).toContain('SELECT on lifecycle.given'),
      );
      await own().sql(`drop database ${name}`);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

it(
  'the insert-only ledger of the advertising money: 4105 by name, in the order of a real run',
  async () => {
    const FUNDS = /^(?:410[5-9]|4580)_/;
    const env = await own().empty('ledger');
    await some(env, (name) => !FUNDS.test(name));
    expect(await differences(env)).toEqual([]);
    await own().sql(`alter role erp_ops set work_mem = '5MB'`);
    try {
      const { applied } = await some(env, () => true);
      expect(applied).toContain('4105_ads_funds.sql');
      expect(applied.every((name) => FUNDS.test(name))).toBe(true);
      await on(tenantUrl(env), async (sql) => {
        for (const role of ['erp_admin', 'erp_ops']) {
          const held = await tenantRights(sql, role);
          expect([role, held.filter((r) => r.endsWith(' on tenant.ads_funds'))]).toEqual([
            role,
            ['INSERT on tenant.ads_funds', 'SELECT on tenant.ads_funds'],
          ]);
        }
      });
      expect(await beyond(env)).toEqual([]);
    } finally {
      await own().sql('alter role erp_ops reset all');
    }
    await own().sql('drop database ledger');
  },
  SCRATCH_TIMEOUT_MS,
);

it(
  'a run without a file takes what was planted, on both sides, and names what no revoke takes',
  async () => {
    const env = await wasSafe('planted');
    await on(tenantUrl(env), async (sql) => {
      await sql
        .unsafe(
          `grant delete on tenant.audit_log to erp_ops;
           grant execute on function platform_api.resolve_host(text) to erp_ops;
           create policy only_ops on tenant.records for select to erp_ops using (true);
           create policy narrows on tenant.records as restrictive for select to erp_ops using (true);
           create policy staff on tenant.records as restrictive for select to erp_admin using (true)`,
        )
        .simple();
    });
    // A right through a membership: no revoke from erp_ops takes it.
    await own().sql('create role extra', 'grant extra to erp_ops');
    try {
      await on(tenantUrl(env), (sql) =>
        sql
          .unsafe(
            'grant usage on schema staff_reach to extra; grant select on staff_reach.record to extra',
          )
          .simple(),
      );
      const ran = await run(env);
      const left = 'erp_ops holds beyond erp_admin: SELECT on table staff_reach.record';
      expect(ran.lines).toContain(
        'migrate: reach planted: warning: erp_ops is not a safe role (member-of-role): nothing was ' +
          'given to it',
      );
      expect(ran.lines.filter((l) => l.includes('cannot take it'))).toEqual([
        `migrate: reach planted: warning: ${left}, and this run cannot take it`,
      ]);
      expect(ran.lines).toContain('migrate: reach planted: erp_ops: 0 right(s) given, 4 taken');
      expect(await beyond(env)).toEqual([
        // A restrictive policy takes rows away: without it erp_ops would read more.
        'narrows on tenant.records',
        'SELECT on staff_reach.record',
      ]);
      await on(tenantUrl(env), async (sql) => {
        const held = await reachOf(sql, 'erp_ops');
        expect(held).not.toContain('DELETE on tenant.audit_log');
        expect(held).not.toContain('policy only_ops on tenant.records');
        expect(held).toContain('policy staff on tenant.records');
      });
      // A second run has nothing more to take, and says the same.
      const again = await run(env);
      expect(again.lines.filter((l) => l.includes('taken'))).toEqual([]);
      expect(again.lines.filter((l) => l.includes('cannot take it'))).toHaveLength(1);
    } finally {
      await on(tenantUrl(env), (sql) => sql.unsafe('drop owned by extra').simple()).catch(() => {});
      await own().sql('drop database planted', 'drop role extra');
    }
  },
  SCRATCH_TIMEOUT_MS,
);

it(
  'while erp_admin has lost its usage nothing is taken from erp_ops either',
  async () => {
    const env = await wasSafe('broken');
    await own().sql(`alter role erp_ops set work_mem = '5MB'`);
    try {
      await on(tenantUrl(env), (sql) => sql.unsafe('revoke usage on schema tenant from erp_admin'));
      await expect(
        run(env, { extraFiles: files({ '9610_nothing.sql': 'select 1;' }) }),
      ).rejects.toThrow(/no usage on schema tenant /);
      await on(tenantUrl(env), async (sql) =>
        expect(await tenantRights(sql, 'erp_ops')).toContain('USAGE on schema tenant'),
      );
    } finally {
      await own().sql('alter role erp_ops reset all', 'drop database broken');
    }
  },
  SCRATCH_TIMEOUT_MS,
);

it(
  'without usage of erp_admin on tenant or tenant_fn a run stops before its first file, so nothing is left wider',
  async () => {
    const env = await wasSafe('unmeasured');
    const extraFiles = files({
      '9620_insert_only.sql': `create table tenant.only_in (tenant_id uuid primary key);
        select tenant_fn.protect('tenant.only_in');
        do $do$ begin
          execute format('revoke update, delete on tenant.only_in from %I', staff_reach.staff_role());
        end $do$;`,
    });
    for (const schema of ['tenant', 'tenant_fn']) {
      await on(tenantUrl(env), (sql) =>
        sql.unsafe(`revoke usage on schema ${schema} from erp_admin`),
      );
      await expect(run(env, { extraFiles })).rejects.toThrow(
        `erp_admin has no usage on schema ${schema} of a database in state A; its rights are the ` +
          'truth there, so no file was applied: give it back first, ' +
          `grant usage on schema ${schema} to erp_admin`,
      );
      await on(tenantUrl(env), async (sql) => {
        const [row] = await sql.unsafe(
          `select to_regclass('tenant.only_in') is null as gone,
                  not exists (select from meta.schema_migrations where name like '9620%') as unnoted`,
        );
        expect(row).toEqual({ gone: true, unnoted: true });
        await sql.unsafe(`grant usage on schema ${schema} to erp_admin`);
      });
    }
    const ran = await run(env, { extraFiles });
    expect(ran.applied.map((f) => f.name)).toEqual(['9620_insert_only.sql']);
    expect(await differences(env)).toEqual([]);
    await on(tenantUrl(env), async (sql) => {
      for (const role of ['erp_admin', 'erp_ops']) {
        const held = await tenantRights(sql, role);
        expect([role, held.filter((r) => r.endsWith(' on tenant.only_in'))]).toEqual([
          role,
          ['INSERT on tenant.only_in', 'SELECT on tenant.only_in'],
        ]);
      }
    });
    await own().sql('drop database unmeasured');
  },
  SCRATCH_TIMEOUT_MS,
);
