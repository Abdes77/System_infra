// Two scratch tenant databases for the tests of the ticks and the reach (T12HS04a): `main`, which holds
// the platform too, always in state A, and `b` in the state a test names (`scratchInState`). A "host" is
// the environment the process has at that moment: with the addresses of `erp_ops`, or without, as a
// staff process nobody gave any. Without them `b` in state B is `off`, and `main` is opened as
// `erp_admin`.
import { vi } from 'vitest';
import { setDbRole } from '../../src/db-role.ts';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import { forgetReach } from '../../src/reach.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { type ScratchInState, scratchInState } from '../../src/testing.ts';
import { adminOnly, type Env, on, only, processEnv, tenantUrl } from './support.ts';

export const WORLD_MS = 240_000;
const ROLES = ['ADMIN', 'OPS', 'CLIENT', 'MIGRATOR', 'DISPATCH'] as const;

type Role = (typeof ROLES)[number];

/** The variable that holds an address of `role`: of the platform, or of a tenant database. */
const variable = (role: Role, of: string): string =>
  of === 'platform'
    ? `${role}_PLATFORM_DATABASE_URL`
    : `${role}_TENANT_DATABASE_URL${of === 'main' ? '' : `_${of.toUpperCase()}`}`;

export interface World {
  /** Every address of both databases. */
  all: Env;
  /** The names of the two databases on the server, by id. */
  names: { main: string; b: string };
  /**
   * Makes the process one of the staff side, of the role `admin`: with or without the addresses of
   * `erp_ops`, or without any address of `b`, which it knows from the registry then.
   */
  host(reaches: boolean | 'main alone'): void;
  /** The address of `role` of the platform or of a tenant database. */
  address(role: Role, of: 'platform' | 'main' | 'b'): string;
  /** Sets one address of the process, until the next `host` or `prepare`. */
  lead(role: Role, of: string, url: string): void;
  /** Every address and the role `client`, the tenant's own side: to prepare a case. */
  prepare(): void;
  /** Statements as the owner of the database `id`, inside `tenantId` when given. */
  owner(
    id: 'main' | 'b',
    text: string,
    params?: unknown[],
    tenantId?: string,
  ): Promise<Record<string, unknown>[]>;
  /** Brings `b` into `state`; what this process keeps about it stays, as after a flip elsewhere. */
  bInState(state: 'A' | 'B'): Promise<void>;
  drop(): Promise<void>;
}

/** Makes the two databases and prepares (`prepare`). */
export async function makeWorld(stateOfB: 'A' | 'B'): Promise<World> {
  const made: ScratchInState[] = await Promise.all([scratchInState('A'), scratchInState(stateOfB)]);
  const [main, b] = made as [ScratchInState, ScratchInState];
  const all: Env = { ...main.env };
  for (const role of ROLES) {
    all[`${role}_TENANT_DATABASE_URL_B`] = b.env[`${role}_TENANT_DATABASE_URL`] ?? '';
  }
  const owner: World['owner'] = (id, text, params = [], tenantId) =>
    on(tenantUrl((id === 'b' ? b : main).env), (sql) =>
      sql.begin(async (tx) => {
        if (tenantId) await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
        return [...(await tx.unsafe(text, params as never[]))];
      }),
    );
  // What a migrate run of a further database notes in it, and its row in the registry.
  await owner('b', `update hosting.settings set value = 'b' where key = 'database_id'`);
  await owner('b', `update staff_reach.record set database_id = 'b'`);
  await owner(
    'main',
    `insert into platform.databases (id, region, kind, host, state)
     select 'b', region, 'shared', 'local', 'active' from platform.databases where id = 'main'`,
  );
  const use = (env: Env, role: 'admin' | 'client'): void => {
    setDbRole(role);
    processEnv(env);
    for (const id of ['main', 'b']) forgetReach(id);
  };
  use(all, 'client');
  return {
    all,
    names: { main: main.name, b: b.name },
    host: (reaches) =>
      use(
        reaches === 'main alone'
          ? Object.fromEntries(
              Object.entries(adminOnly(all)).filter(([name]) => !name.endsWith('_B')),
            )
          : {
              ...adminOnly(all),
              ...only(all, 'DISPATCH'),
              ...(reaches ? only(all, 'OPS') : {}),
            },
        'admin',
      ),
    address: (role, of) => all[variable(role, of)] ?? '',
    lead: (role, of, url) => void vi.stubEnv(variable(role, of), url),
    prepare: () => use(all, 'client'),
    owner,
    async bInState(state) {
      const [now] = await owner('b', 'select state from staff_reach.state()');
      if (now?.state === state) return;
      await on(tenantUrl(b.env), (sql) =>
        state === 'B' ? flipToOps(sql, 'b') : giveBack(sql, 'b'),
      );
    },
    async drop() {
      resetRegistryCaches();
      await endTenantPools();
      vi.unstubAllEnvs();
      setDbRole('client');
      await Promise.all(made.map((db) => db.drop()));
    },
  };
}
