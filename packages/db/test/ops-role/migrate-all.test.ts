// A release migrates with `--all` (main's TS6BS07), an operator one database with `--database`; both must
// say and refuse of `erp_ops` what a run without them does (track T12H, merge of main 4321c84b0): the
// state of each database, a file that names `erp_admin` in state B, and a role that may not hold the
// rights of state B. A private cluster, because the last changes the role itself.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { flipToOps, reachState } from '../../src/ops-reach.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import {
  cleanState,
  type Env,
  makeOps,
  on,
  type RoleCluster,
  roleCluster,
  run,
  tenantFiles,
  tenantUrl,
} from './support.ts';

const files = tenantFiles();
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

/** A database in state B, whose own id is `main`. */
async function inB(name: string): Promise<Env> {
  const env = await own().migrated(name);
  await run(env);
  await on(tenantUrl(env), (sql) => flipToOps(sql, 'main'));
  return env;
}

describe.each([
  ['--all', { all: true }],
  ['--database', { databaseId: 'main' }],
] as const)('a run with %s', (flag, options) => {
  const name = `wide${flag.replaceAll('-', '_')}`;

  it(
    'keeps state B, names a file that names erp_admin and ends with the state of the database',
    async () => {
      const env = await inB(name);
      const ran = await run(env, {
        ...options,
        extraFiles: files({
          '9610_names.sql': `create table tenant.wide (tenant_id uuid primary key);
            select tenant_fn.protect('tenant.wide');
            revoke delete on tenant.wide from erp_admin;`,
        }),
      });
      expect(ran.failed).toEqual([]);
      // By its id, as every line of such a run, never by the name its URL holds.
      expect(ran.lines).toContain('migrate: applied tenant/9610_names.sql to main');
      expect(ran.lines).toContain('env main: B');
      expect(ran.lines).toContain(
        'migrate: tenant/9610_names.sql names erp_admin, and main is in state B: ' +
          'what the file takes from erp_admin was not taken from erp_ops',
      );
      expect(ran.lines.filter((line) => line.includes(name))).toEqual([]);
      await on(tenantUrl(env), async (sql) => expect(await cleanState(sql)).toBe('B'));
      await own().sql(`drop database ${name}`);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'is a failed one while erp_ops is no safe role there, with its files applied',
    async () => {
      const env = await inB(`${name}_unsafe`);
      await own().sql('create role somebody login; grant erp_ops to somebody');
      try {
        const ran = await run(env, {
          ...options,
          extraFiles: files({ '9611_a.sql': 'select 1;' }),
        });
        expect(ran.applied.map((f) => f.name)).toEqual(['9611_a.sql']);
        expect(ran.failed).toEqual([
          {
            databaseId: 'main',
            message: expect.stringMatching(/has-member.*holds the rights of a database in state B/),
          },
        ]);
      } finally {
        await own().sql('drop role somebody');
      }
      expect((await run(env, options)).failed).toEqual([]);
      await on(tenantUrl(env), async (sql) => expect(await reachState(sql)).toBe('B'));
      await own().sql(`drop database ${name}_unsafe`);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'with pending files and no role erp_ops it applies nothing and says why',
    async () => {
      const env = await inB(`${name}_gone`);
      await own().sql('alter role erp_ops rename to erp_ops_away');
      try {
        const ran = await run(env, {
          ...options,
          extraFiles: files({ '9612_a.sql': 'select 1;' }),
        });
        expect(ran.applied).toEqual([]);
        expect(ran.failed).toEqual([
          {
            databaseId: 'main',
            message: expect.stringContaining('the role erp_ops does not exist'),
          },
        ]);
      } finally {
        await own().sql('alter role erp_ops_away rename to erp_ops');
      }
      await own().sql(`drop database ${name}_gone`);
    },
    SCRATCH_TIMEOUT_MS,
  );
});
