// tenant/4535_staff_rights_narrowed.sql (T12HS05): the rights that 1511 to 1513 and 4531 to 4533 take
// from `erp_admin` by name are taken from `erp_ops` in a database that is in state B when those files
// arrive; in state A the file changes nothing. The database of state B is first migrated without the
// files of payments and invoicing and changes its state then, so that they arrive in state B. It
// cannot stop before them alone: the change needs `hosting.settings`, which a later file makes.
// tenant/4580_ads_funds_narrowed.sql does the same for 4105, which came with main later.
// tenant/4581_restore_rule_staff_role.sql gives the rule of the restore functions (3811 to 3815) the role
// whose rights count in the database: in state B `erp_admin` holds none, and every restore was refused.
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { newId } from '../../src/id.ts';
import { defaultMigrationsDir, migrate } from '../../src/migrate.ts';
import { flipToOps, lostRights, reachState } from '../../src/ops-reach.ts';
import { RESTORE_SWAP_SQL } from '../../src/restore.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';
import { cleanState, on, reachOf, tenantRights, tenantUrl } from './support.ts';

const scratch = scratchDatabases('erp_t12h_narrowed_');

const FILE = '4535_staff_rights_narrowed.sql';
/** The six files, and those that change what they made. */
const LATE = /^(?:151[1-8]|453[1-4])_/;

const folders: string[] = [];
afterAll(() => {
  for (const dir of folders) rmSync(dir, { recursive: true, force: true });
});

/** A migrations folder with the platform files and those tenant files that `keep` takes. */
function folderOf(keep: (name: string) => boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 'erp-narrowed-'));
  folders.push(dir);
  symlinkSync(join(defaultMigrationsDir, 'platform'), join(dir, 'platform'));
  mkdirSync(join(dir, 'tenant'));
  for (const name of readdirSync(join(defaultMigrationsDir, 'tenant'))) {
    if (name.endsWith('.sql') && keep(name)) {
      copyFileSync(join(defaultMigrationsDir, 'tenant', name), join(dir, 'tenant', name));
    }
  }
  return dir;
}

/** Applies the files of `folderOf(keep)` that are not applied yet; answers their names. */
async function applyTenant(env: Record<string, string>, keep: (name: string) => boolean) {
  const run = await migrate({
    env,
    migrationsDir: folderOf(keep),
    generated: 'skip',
    log: () => {},
    retryPauseMs: 50,
  });
  return run.applied.filter((a) => a.kind === 'tenant').map((a) => a.name);
}

/** Every file before 4535; with `FILE` as well. Later files are never applied. */
const beforeFile = (name: string) => name < FILE;
const withFile = (name: string) => name <= FILE;

/** What the six files take from the staff role. */
const TAKEN = [
  ...[
    'period_locks',
    'rt_invoice',
    'rt_invoice_line',
    'rt_invoice_tax',
    'payments',
    'payment_refunds',
  ].map((table) => ({ table, rights: ['DELETE'] })),
  ...['document_renders', 'payment_events'].map((table) => ({
    table,
    rights: ['DELETE', 'UPDATE'],
  })),
];
const taken = TAKEN.flatMap(({ table, rights }) => rights.map((r) => `${r} on tenant.${table}`));
const onTables = (rights: string[]) =>
  rights.filter((r) => TAKEN.some(({ table }) => r.endsWith(` on tenant.${table}`))).sort();
const kept = TAKEN.flatMap(({ table, rights }) =>
  ['SELECT', 'INSERT', 'UPDATE']
    .filter((r) => !rights.includes(r))
    .map((r) => `${r} on tenant.${table}`),
).sort();

describe('4535: the rights the six files took by name', () => {
  it(
    'are taken from erp_ops in state B, and the record stays right',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => beforeFile(name) && !LATE.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      expect((await applyTenant(db.env, beforeFile)).every((name) => LATE.test(name))).toBe(true);
      await on(url, async (sql) => {
        // The gap: the default privileges gave erp_ops what the files meant to take.
        expect(onTables(await tenantRights(sql, 'erp_ops'))).toEqual([...kept, ...taken].sort());
      });
      expect(await applyTenant(db.env, withFile)).toEqual([FILE]);
      await on(url, async (sql) => {
        expect(onTables(await tenantRights(sql, 'erp_ops'))).toEqual(kept);
        expect(onTables(await tenantRights(sql, 'erp_admin'))).toEqual([]);
        // What `--check` asks: the list of the record and what the roles hold agree.
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
      });
      expect(await applyTenant(db.env, withFile)).toEqual([]);
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'changes no right in state A',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, beforeFile);
      const url = tenantUrl(db.env);
      const rights = () =>
        on(url, async (sql) => ({
          state: await reachState(sql),
          admin: await reachOf(sql, 'erp_admin'),
          ops: await reachOf(sql, 'erp_ops'),
        }));
      const before = await rights();
      expect(before.state).toBe('A');
      expect(onTables(before.ops)).toEqual(kept);
      expect(await applyTenant(db.env, withFile)).toEqual([FILE]);
      expect(await rights()).toEqual(before);
      await on(url, async (sql) => expect(await cleanState(sql)).toBe('A'));
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('4580: the rights 4105 took by name', () => {
  const NARROWED = '4580_ads_funds_narrowed.sql';
  /** 4105, and those that change what it made. */
  const FUNDS = /^410[5-9]_/;
  const before = (name: string) => name < NARROWED;
  const withIt = (name: string) => name <= NARROWED;
  const onLedger = (rights: string[]) =>
    rights.filter((r) => r.endsWith(' on tenant.ads_funds')).sort();
  const INSERT_ONLY = ['INSERT on tenant.ads_funds', 'SELECT on tenant.ads_funds'];

  it(
    'are taken from erp_ops in state B, and the record stays right',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => before(name) && !FUNDS.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      expect((await applyTenant(db.env, before)).every((name) => FUNDS.test(name))).toBe(true);
      await on(url, async (sql) => {
        // The gap: the ledger could be changed and emptied.
        expect(onLedger(await tenantRights(sql, 'erp_ops'))).toEqual(
          [...INSERT_ONLY, 'DELETE on tenant.ads_funds', 'UPDATE on tenant.ads_funds'].sort(),
        );
      });
      expect(await applyTenant(db.env, withIt)).toEqual([NARROWED]);
      await on(url, async (sql) => {
        expect(onLedger(await tenantRights(sql, 'erp_ops'))).toEqual(INSERT_ONLY);
        expect(onLedger(await tenantRights(sql, 'erp_admin'))).toEqual([]);
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'changes no right in state A',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, before);
      const url = tenantUrl(db.env);
      const rights = () =>
        on(url, async (sql) => ({
          state: await reachState(sql),
          admin: await reachOf(sql, 'erp_admin'),
          ops: await reachOf(sql, 'erp_ops'),
        }));
      const was = await rights();
      expect(was.state).toBe('A');
      expect(onLedger(was.ops)).toEqual(INSERT_ONLY);
      expect(await applyTenant(db.env, withIt)).toEqual([NARROWED]);
      expect(await rights()).toEqual(was);
      await on(url, async (sql) => expect(await cleanState(sql)).toBe('A'));
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('4581: whose rights the rule of the restore functions asks for', () => {
  const RULE = '4581_restore_rule_staff_role.sql';
  /** 3811 to 3815, which make the rule and the two functions that ask it. */
  const MADE = /^381[1-5]_/;
  const before = (name: string) => name < RULE;
  const withIt = (name: string) => name <= RULE;
  const FUNCTIONS = ['restore_stage_put', 'restore_swap'];

  /** What the rule says of every table of schema tenant, by its name. */
  const answers = (url: string) =>
    on(url, async (sql) => {
      const rows = await sql.unsafe(
        `select c.relname::text as name, tenant_fn.rule_of_restore(c.relname::text) as rule
           from pg_class c join pg_namespace n on n.oid = c.relnamespace
          where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition`,
      );
      return Object.fromEntries(rows.map((r) => [String(r.name), String(r.rule)]));
    });
  const count = (said: Record<string, string>, rule: string) =>
    Object.values(said).filter((r) => r === rule).length;
  const mayRun = (rights: string[]) =>
    FUNCTIONS.filter((name) => rights.includes(`EXECUTE on tenant_fn.${name}`));

  it(
    'erp_ops in state B, with the answers of state A, and both functions are run by it alone',
    async () => {
      const inA = await scratch.create();
      await applyTenant(inA.env, before);
      const urlA = tenantUrl(inA.env);
      const said = await answers(urlA);
      expect(count(said, 'replace')).toBeGreaterThan(50);
      const rights = () =>
        on(urlA, async (sql) => [await reachOf(sql, 'erp_admin'), await reachOf(sql, 'erp_ops')]);
      const held = await rights();
      expect(await applyTenant(inA.env, withIt)).toEqual([RULE]);
      expect(await answers(urlA)).toEqual(said);
      expect(await rights()).toEqual(held);
      await on(urlA, async (sql) => expect(await cleanState(sql)).toBe('A'));

      const db = await scratch.create();
      await applyTenant(db.env, (name) => before(name) && !MADE.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      expect((await applyTenant(db.env, before)).every((name) => MADE.test(name))).toBe(true);
      // The gap: only the tables the rule names were taken, so no restore got through.
      const gap = await answers(url);
      expect(count(gap, 'replace')).toBeLessThan(20);
      expect(count(gap, 'refuse')).toBeGreaterThan(50);
      expect(await applyTenant(db.env, withIt)).toEqual([RULE]);
      expect(await answers(url)).toEqual(said);
      await on(url, async (sql) => {
        expect(mayRun(await tenantRights(sql, 'erp_ops'))).toEqual(FUNCTIONS);
        expect(mayRun(await tenantRights(sql, 'erp_admin'))).toEqual([]);
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
      });
      // A page and the swap of a table, by the role a restore works as there.
      const [tenant, run] = [newId(), newId()];
      const restore = (address: string) =>
        on(address, async (sql) => {
          await sql.unsafe(
            `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, 'records_v2', 0, '{tenant_id}', '[]')`,
            [tenant, run],
          );
          const [row] = await sql.unsafe(RESTORE_SWAP_SQL, [tenant, run, ['records_v2'], '{}']);
          return row?.result;
        });
      expect(said.records_v2).toBe('replace');
      expect(await restore(String(db.env.OPS_TENANT_DATABASE_URL))).toEqual({
        records_v2: { deleted: 0, inserted: 0 },
      });
      await expect(restore(String(db.env.ADMIN_TENANT_DATABASE_URL))).rejects.toMatchObject({
        code: '42501',
      });
    },
    2 * SCRATCH_TIMEOUT_MS,
  );
});
