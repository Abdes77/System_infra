// tenant/4535_staff_rights_narrowed.sql (T12HS05): the rights that 1511 to 1513 and 4531 to 4533 take
// from `erp_admin` by name are taken from `erp_ops` in a database that is in state B when those files
// arrive; in state A the file changes nothing. The database of state B is first migrated without the
// files of payments and invoicing and changes its state then, so that they arrive in state B. It
// cannot stop before them alone: the change needs `hosting.settings`, which a later file makes.
// tenant/4580_ads_funds_narrowed.sql does the same for 4105, which came with main later.
// tenant/4581_restore_rule_staff_role.sql gives the rule of the restore functions (3811 to 3815) the role
// whose rights count in the database: in state B `erp_admin` holds none, and every restore was refused.
// tenant/4582_experiments_and_stage_narrowed.sql (T12H repair 8) does what 4535 does for 3810, 4301 and
// 4305, and tenant/4585_invoicing_payments_narrowed.sql for 1520. 4583_restore_rule_payments.sql makes the
// rule once more as 4581, because main's 3816 had made it from 3815. 4587_experiment_applies_narrowed.sql and
// 4699_assistant_turns_narrowed.sql do what 4535 does for 4322 and 4610. 4588_restore_rule_visits.sql makes
// the rule once more as 4583, behind main's 3818. 4582's last case compares a database that was in state B before every later file with a new one.
import { describe, expect, it } from 'vitest';
import { newId } from '../../src/id.ts';
import { flipToOps, giveBack, lostRights, reachState } from '../../src/ops-reach.ts';
import { RESTORE_SWAP_SQL } from '../../src/restore.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../dated/scratch.ts';
import {
  cleanState,
  type Env,
  on,
  reachOf,
  someTenantFiles,
  tenantRights,
  tenantUrl,
} from './support.ts';

const scratch = scratchDatabases('erp_t12h_narrowed_');

const FILE = '4535_staff_rights_narrowed.sql';
/** The six files, and those that change what they made. */
const LATE = /^(?:151[1-8]|453[1-4])_/;

const some = someTenantFiles();
/** Applies those tenant files that `keep` takes and that are not applied yet; answers their names. */
const applyTenant = async (env: Env, keep: (name: string) => boolean): Promise<string[]> =>
  (await some(env, keep)).applied;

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

describe('4585 and 4583: what came with the payments of invoices', () => {
  const NARROWED = '4585_invoicing_payments_narrowed.sql';
  const RULE = '4583_restore_rule_payments.sql';
  const LATER = /^(?:1520|1521|3816|4583|4584)_/;
  const TABLE = 'tenant.invoicing_payments';
  const held = async (sql: Parameters<typeof tenantRights>[0], role: string) =>
    (await tenantRights(sql, role)).filter((r) => r.endsWith(` on ${TABLE}`)).sort();
  const MEANT = [`INSERT on ${TABLE}`, `SELECT on ${TABLE}`, `UPDATE on ${TABLE}`];
  const rules = (url: string) =>
    on(url, async (sql) => {
      const rows = await sql.unsafe(
        `select t as name, tenant_fn.rule_of_restore(t) as rule
           from unnest(array['invoicing_payments', 'rt_invoice', 'user_roles']) t order by t`,
      );
      return Object.fromEntries(rows.map((r) => [r.name, r.rule]));
    });
  const RULES = { invoicing_payments: 'compare', rt_invoice: 'compare', user_roles: 'replace' };

  it(
    'in state B the delete goes from erp_ops, and a restore compares the payments and replaces the rest',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => name < NARROWED && !LATER.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      // Main's file arrives behind 4581: the rule asks erp_admin, which holds nothing here.
      await applyTenant(db.env, (name) => name < RULE);
      expect(await rules(url)).toMatchObject({ user_roles: 'refuse' });
      expect(await applyTenant(db.env, (name) => name <= RULE)).toEqual([RULE]);
      expect(await rules(url)).toMatchObject(RULES);
      await applyTenant(db.env, (name) => name < NARROWED);
      await on(url, async (sql) => {
        // The gap: the default privileges gave erp_ops what 1520 meant to take.
        expect(await held(sql, 'erp_ops')).toEqual([`DELETE on ${TABLE}`, ...MEANT]);
      });
      expect(await applyTenant(db.env, (name) => name <= NARROWED)).toEqual([NARROWED]);
      expect(await rules(url)).toMatchObject(RULES);
      await on(url, async (sql) => {
        expect(await held(sql, 'erp_ops')).toEqual(MEANT);
        expect(await held(sql, 'erp_admin')).toEqual([]);
        expect(await cleanState(sql)).toBe('B');
        await giveBack(sql, 'main');
        for (const role of ['erp_admin', 'erp_ops']) {
          expect([role, await held(sql, role)]).toEqual([role, MEANT]);
        }
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe('4588: the rule of the restore functions, behind what came with the visitors of websites', () => {
  const RULE = '4588_restore_rule_visits.sql';
  const CAME = /^(?:3818|452[0-5])_/;
  const withIt = (name: string) => name <= RULE;
  const rules = (url: string) =>
    on(url, async (sql) => {
      const rows = await sql.unsafe(
        `select t as name, tenant_fn.rule_of_restore(t) as rule
           from unnest(array['site_beacons', 'site_consents', 'site_visitors', 'invoicing_payments', 'user_roles']) t`,
      );
      return Object.fromEntries(rows.map((r) => [r.name, r.rule]));
    });
  const MEANT = {
    site_beacons: 'refuse',
    site_consents: 'refuse',
    site_visitors: 'replace',
    invoicing_payments: 'compare',
    user_roles: 'replace',
  };
  const rights = (url: string) =>
    on(url, async (sql) => [await reachOf(sql, 'erp_admin'), await reachOf(sql, 'erp_ops')]);

  it(
    'in a new database no restore takes the answers and the page views, whose guard lets its owner pass',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => name < RULE);
      const url = tenantUrl(db.env);
      // The gap: 4583 runs behind 3818 and lost the two names.
      expect(await rules(url)).toMatchObject({ site_beacons: 'replace', site_consents: 'replace' });
      const was = await rights(url);
      expect(await applyTenant(db.env, withIt)).toEqual([RULE]);
      expect(await rules(url)).toEqual(MEANT);
      expect(await rights(url)).toEqual(was);
      await on(url, async (sql) => expect(await cleanState(sql)).toBe('A'));
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'where 3818 arrives behind 4583 in state B restores go on, and after a give-back too',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => name < RULE && !CAME.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      await applyTenant(db.env, (name) => name < RULE);
      // The gap: the rule asks erp_admin, which holds nothing here.
      expect(await rules(url)).toMatchObject({ user_roles: 'refuse', site_visitors: 'refuse' });
      expect(await applyTenant(db.env, withIt)).toEqual([RULE]);
      expect(await rules(url)).toEqual(MEANT);
      await on(url, async (sql) => {
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
        await giveBack(sql, 'main');
      });
      expect(await rules(url)).toEqual(MEANT);
    },
    SCRATCH_TIMEOUT_MS,
  );
});

describe.each([
  {
    file: '4587_experiment_applies_narrowed.sql',
    /** What the file of the table and those after it that need it are. */
    late: /^(?:4322|4324|4328|458[67])_/,
    table: 'experiment_applies',
    meant: ['INSERT', 'SELECT', 'UPDATE'],
  },
  {
    file: '4699_assistant_turns_narrowed.sql',
    late: /^461[0-3]_/,
    table: 'assistant_turns',
    meant: [],
  },
])('$file: the rights that came with tenant.$table', ({ file, late, table, meant }) => {
  const held = async (sql: Parameters<typeof tenantRights>[0], role: string) =>
    (await tenantRights(sql, role)).filter((r) => r.endsWith(` on tenant.${table}`)).sort();
  const words = (rights: readonly string[]) => rights.map((r) => `${r} on tenant.${table}`);
  const ALL = words(['DELETE', 'INSERT', 'SELECT', 'UPDATE']);
  const ruleOf = (url: string) =>
    on(url, async (sql) => {
      const [row] = await sql.unsafe('select tenant_fn.rule_of_restore($1) as rule', [table]);
      return row?.rule;
    });

  it(
    'are taken from erp_ops in state B, no restore takes the table, and a give-back hands none of them on',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => name < file && !late.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      await applyTenant(db.env, (name) => name < file);
      // The gap: the default privileges gave erp_ops what the file of the table meant to take.
      await on(url, async (sql) => expect(await held(sql, 'erp_ops')).toEqual(ALL));
      expect(await ruleOf(url)).toBe('replace');
      expect(await applyTenant(db.env, (name) => name <= file)).toEqual([file]);
      expect(await ruleOf(url)).toBe('refuse');
      await on(url, async (sql) => {
        expect(await held(sql, 'erp_ops')).toEqual(words(meant));
        expect(await held(sql, 'erp_admin')).toEqual([]);
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
        await giveBack(sql, 'main');
        for (const role of ['erp_admin', 'erp_ops']) {
          expect([role, await held(sql, role)]).toEqual([role, words(meant)]);
        }
      });
    },
    SCRATCH_TIMEOUT_MS,
  );

  it(
    'changes no right in state A',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => name < file);
      const url = tenantUrl(db.env);
      const rights = () =>
        on(url, async (sql) => [await reachOf(sql, 'erp_admin'), await reachOf(sql, 'erp_ops')]);
      const was = await rights();
      await on(url, async (sql) => expect(await held(sql, 'erp_ops')).toEqual(words(meant)));
      expect(await applyTenant(db.env, (name) => name <= file)).toEqual([file]);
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
  /** Main's, merged later, with a rule of their own: the cases of 4583 and 4588. */
  const LATER = /^(?:1520|1521|3816|3818)_/;
  const before = (name: string) => name < RULE && !LATER.test(name);
  const withIt = (name: string) => name <= RULE && !LATER.test(name);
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
      const late = await some(db.env, before);
      expect(late.applied.every((name) => MADE.test(name))).toBe(true);
      // None of the five takes a right from erp_admin, and the run does not say so.
      expect(late.lines.filter((line) => line.includes('names erp_admin'))).toEqual(
        late.applied.map(
          (name) =>
            `migrate: tenant/${name} names erp_admin, and ${db.name} is in state B: it takes nothing ` +
            'from erp_admin, but code of it that asks what erp_admin may do finds no right',
        ),
      );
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

describe('4582: the rights 3810, 4301 and 4305 took by name', () => {
  const NARROWED = '4582_experiments_and_stage_narrowed.sql';
  /** The three, and those that change what they made. */
  const LATER = /^(?:381[0-9]|43[0-2][0-9]|4581)_/;
  const before = (name: string) => name < NARROWED;
  const withIt = (name: string) => name <= NARROWED;
  const TABLES = ['experiment_events', 'experiments', 'restore_stage'];
  const onThem = (rights: string[]) =>
    rights.filter((r) => TABLES.some((table) => r.endsWith(` on tenant.${table}`))).sort();
  /** Events are only added, a test is never deleted, and nobody reaches the stage but the functions. */
  const MEANT = [
    'INSERT on tenant.experiment_events',
    'INSERT on tenant.experiments',
    'SELECT on tenant.experiment_events',
    'SELECT on tenant.experiments',
    'UPDATE on tenant.experiments',
  ];
  const GAP = [
    'DELETE on tenant.experiment_events',
    'DELETE on tenant.experiments',
    'DELETE on tenant.restore_stage',
    'INSERT on tenant.restore_stage',
    'SELECT on tenant.restore_stage',
    'UPDATE on tenant.experiment_events',
    'UPDATE on tenant.restore_stage',
  ];
  const ruleOf = (url: string) =>
    on(url, async (sql) => {
      const rows = await sql.unsafe(
        `select t as name, tenant_fn.rule_of_restore(t) as rule from unnest($1::text[]) t order by t`,
        [TABLES],
      );
      return rows.map((r) => `${r.name} ${r.rule}`);
    });
  const REFUSED = TABLES.map((table) => `${table} refuse`);

  it(
    'are taken from erp_ops in state B, the record stays right, and a give-back hands none of them on',
    async () => {
      const db = await scratch.create();
      await applyTenant(db.env, (name) => before(name) && !LATER.test(name));
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      expect((await applyTenant(db.env, before)).every((name) => LATER.test(name))).toBe(true);
      await on(url, async (sql) => {
        expect(onThem(await tenantRights(sql, 'erp_ops'))).toEqual([...MEANT, ...GAP].sort());
      });
      expect(await ruleOf(url)).not.toEqual(REFUSED);
      expect(await applyTenant(db.env, withIt)).toEqual([NARROWED]);
      expect(await ruleOf(url)).toEqual(REFUSED);
      await on(url, async (sql) => {
        expect(onThem(await tenantRights(sql, 'erp_ops'))).toEqual(MEANT);
        expect(onThem(await tenantRights(sql, 'erp_admin'))).toEqual([]);
        expect(await cleanState(sql)).toBe('B');
        expect(await sql.begin((tx) => lostRights(tx))).toEqual({ rights: [], policies: [] });
        await giveBack(sql, 'main');
        for (const role of ['erp_admin', 'erp_ops']) {
          expect([role, onThem(await tenantRights(sql, role))]).toEqual([role, MEANT]);
        }
        expect(await cleanState(sql)).toBe('A');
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
      expect(onThem(was.ops)).toEqual(MEANT);
      expect(await applyTenant(db.env, withIt)).toEqual([NARROWED]);
      expect(await rights()).toEqual(was);
      expect(await ruleOf(url)).toEqual(REFUSED);
    },
    SCRATCH_TIMEOUT_MS,
  );

  // The first file after which the state can change is 3001. A file that takes a right by name and has no
  // narrowing file fails here.
  it(
    'with every file after 3001 arriving in state B, erp_ops holds what it holds in a new database',
    async () => {
      const early = (name: string) => name < '3002';
      const db = await scratch.create();
      await applyTenant(db.env, early);
      const url = tenantUrl(db.env);
      await on(url, (sql) => flipToOps(sql, 'main'));
      await applyTenant(db.env, () => true);
      const fresh = await scratch.createMigrated();
      const meant = await on(tenantUrl(fresh.env), (sql) => reachOf(sql, 'erp_ops'));
      await on(url, async (sql) => {
        expect((await reachOf(sql, 'erp_ops')).sort()).toEqual(meant.sort());
        expect(await cleanState(sql)).toBe('B');
        await giveBack(sql, 'main');
        expect((await reachOf(sql, 'erp_admin')).sort()).toEqual(meant);
      });
    },
    SCRATCH_TIMEOUT_MS,
  );
});
