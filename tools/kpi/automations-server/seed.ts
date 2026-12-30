// Fills the database of tools/kpi/automations-server.mjs: a plan, the tenants, the automations with
// their versions, the switches, the units of old days, and `tenant.kpi_acts`, the acts of the test
// automation. Every content passes `checkContent` first, or the runs would take another version.
import { type AutomationDef, checkContent } from '../../../packages/automations/src/index.ts';
import { newId } from '../../../packages/db/src/id.ts';
import type { SqlRunner } from '../../../packages/db/src/index.ts';
import { withConn } from '../../../packages/db/src/testing.ts';
import {
  PICK_KEYS,
  pickContent,
  pickDefinitions,
  plantVersions,
  SWITCH_KEYS,
  serve,
  switchDefinitions,
  textOf,
  unitDefinition,
} from './child.ts';

const PLAN = 'kpi';
const DAY_MS = 86_400_000;

async function plan(): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
    for (const feature of ['core', 'automations.trials']) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        feature,
      ]);
      await c.query('insert into platform.plan_features (plan_key, feature_key) values ($1, $2)', [
        PLAN,
        feature,
      ]);
    }
  });
}

/** `count` active tenants in one statement; `name` begins their subdomains. */
async function tenants(count: number, name: string): Promise<string[]> {
  const ids = Array.from({ length: count }, newId);
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       select t.id::uuid, $2 || t.n, $2 || t.n, 'active', d.region, d.id, $3
         from jsonb_array_elements_text($1::text::jsonb) with ordinality as t(id, n)
        cross join platform.databases d where d.id = 'main'`,
      [JSON.stringify(ids), name, PLAN],
    ),
  );
  return ids;
}

async function versions(
  def: AutomationDef,
  contents: AutomationDef['base'][],
  returned?: number[],
): Promise<void> {
  for (const content of contents) {
    const checked = checkContent(def, content);
    if (!checked.ok) throw new Error(`${def.key}: ${JSON.stringify(checked.problems)}`);
  }
  await plantVersions(def, contents, returned);
}

/** One transaction of the migrator as the tenant. */
const asTenant = (tenantId: string, work: (c: SqlRunner) => Promise<unknown>): Promise<void> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await work(c);
    await c.query('commit');
  });

export interface Based {
  tenantId: string;
  /** '': every automation of the tenant. */
  key: string;
}

/**
 * KSI 5. The switches are of so many different tenants, `freeze` and `base` in turn, for one
 * automation and for all of the tenant in turn. Answers which of them give the text of the code.
 */
async function pickRows(p: {
  tenants: number;
  versions: number;
  switches: number;
  putTenants: number;
  putUnits: number;
}) {
  const ids = await tenants(p.tenants, 'pick');
  const numbers = Array.from({ length: p.versions }, (_, at) => at + 1);
  for (const [at, def] of pickDefinitions().entries()) {
    const contents = numbers.map((number) => pickContent(at, number));
    await versions(def, contents, [2, 3, 4, 5]);
  }
  const switches = ids.slice(0, p.switches).map((tenantId, i) => ({
    tenantId,
    key: i % 4 < 2 ? '' : (PICK_KEYS[i % PICK_KEYS.length] as string),
    base: i % 2 === 0,
  }));
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.automation_switches (scope, key, tenant_id, base, "freeze", rev)
       select 'tenant', s.key, s."tenantId", s.base, not s.base, 1
         from jsonb_to_recordset($1::text::jsonb) as s("tenantId" uuid, key text, base boolean)`,
      [JSON.stringify(switches)],
    ),
  );
  // Of tenants without a switch: a day of units, as runs have written them.
  const putTenants = ids.slice(p.switches, p.switches + p.putTenants);
  for (const tenantId of putTenants) {
    await asTenant(tenantId, (c) =>
      c.query(
        `insert into tenant.automation_units
           (tenant_id, key, unit, number, runs, failures, tokens, began_at)
         select $1::uuid, $2, 'unit ' || n, $3::int, 1 + n % 3, n % 5 / 4, 900,
                date_trunc('day', now() at time zone 'UTC') at time zone 'UTC'
           from generate_series(1, $4::int) n`,
        [tenantId, PICK_KEYS[0], p.versions, p.putUnits],
      ),
    );
  }
  const based: Based[] = switches.filter((s) => s.base);
  return { tenants: ids, putTenants, based };
}

/** KSI 11: tenants of its own, three automations with five versions, one of them returned. */
async function switchRows(p: { tenants: number }) {
  for (const def of switchDefinitions()) {
    const contents = [2, 3, 4, 5].map((n) => ({ prompt: textOf(n), wording: 'Plain sentences.' }));
    await versions(def, [def.base, ...contents], [3]);
  }
  return { tenants: await tenants(p.tenants, 'switch'), keys: SWITCH_KEYS, versions: 5 };
}

/** KSI 3: the table of the acts, two versions, and per old unit its first run of `daysAgo`. */
async function unitRows(p: {
  tenants: number;
  old: { at: number; unit: string; daysAgo: number }[];
}) {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query(
      `create table tenant.kpi_acts (
         tenant_id uuid not null, run uuid not null, unit text not null, number int not null,
         failed boolean not null, touched boolean not null, tokens int not null,
         at timestamptz not null default now(), primary key (tenant_id, run))`,
    );
    await c.query(`select tenant_fn.protect('tenant.kpi_acts')`);
  });
  const def = unitDefinition();
  await versions(def, [def.base, { prompt: textOf(2), wording: 'Plain sentences.' }]);
  const ids = await tenants(p.tenants, 'unit');
  for (const { at, unit, daysAgo } of p.old) {
    const tenantId = ids[at] as string;
    const run = newId();
    const began = new Date(Date.now() - daysAgo * DAY_MS).toISOString();
    await asTenant(tenantId, async (c) => {
      await c.query(
        `insert into tenant.kpi_acts (tenant_id, run, unit, number, failed, touched, tokens, at)
         values ($1::uuid, $2::uuid, $3, 2, false, false, 100, $4::text::timestamptz)`,
        [tenantId, run, unit, began],
      );
      await c.query(
        `insert into tenant.automation_units
           (tenant_id, key, unit, number, runs, tokens, last_run, began_at, updated_at)
         values ($1::uuid, $2, $3, 2, 1, 100, $4::uuid, $5::text::timestamptz, $5::text::timestamptz)`,
        [tenantId, def.key, unit, run, began],
      );
    });
  }
  return { tenants: ids, key: def.key };
}

serve(
  async (r: {
    pick?: Parameters<typeof pickRows>[0];
    switches?: Parameters<typeof switchRows>[0];
    units?: Parameters<typeof unitRows>[0];
  }) => {
    await plan();
    return {
      pick: r.pick && (await pickRows(r.pick)),
      switches: r.switches && (await switchRows(r.switches)),
      units: r.units && (await unitRows(r.units)),
    };
  },
);
