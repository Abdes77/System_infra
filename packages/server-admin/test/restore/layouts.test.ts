// The records of a workspace through a real restore, in both record layouts
// (docs/contracts/tenancy.md §2.5): every record is again as it was at the moment, whether it was
// made, changed or deleted since, with its search values (only its version goes up, which
// `record-version.test.ts` is about). A workspace in the layout `split` keeps
// its records in `records_v2` and `record_index_v2`; the restore leaves its old tables alone
// (`tenant_fn.rule_of_restore`). So a test that asks the old table of such a workspace whether a
// restore took place asks the wrong one: `recordTablesOf` names the right one.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-layouts');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
const LAYOUTS = ['split', 'legacy'] as const;
type Layout = (typeof LAYOUTS)[number];

const TYPE = newId();
const FIELD = newId();
/** Made before the moment: one untouched since, one changed since, one deleted since. */
const [SAME, CHANGED, DELETED] = [newId(), newId(), newId()];
/** Made since. */
const LATER = newId();
/** A row of the tables a `split` workspace does not use, made since too. */
const UNUSED = newId();

let staff: RestoreStaff;
const tenants = {} as Record<Layout, RestoreTestTenant>;
const then = {} as Record<Layout, string[]>;
let at: Date;

type Tables = { records: string; index: string };
const OLD: Tables = { records: 'tenant.records', index: 'tenant.record_index' };

async function tablesOf(layout: Layout): Promise<Tables> {
  const { records } = await recordTablesOf(getTenantDb(tenants[layout].tenantId));
  const split = { records: 'tenant.records_v2', index: 'tenant.record_index_v2' };
  const tables = layout === 'split' ? split : OLD;
  expect(records).toBe(tables.records);
  return tables;
}

async function add(layout: Layout, tables: Tables, id: string, name: string): Promise<void> {
  const { tenantId } = tenants[layout];
  await onTenant(tenantId, async (q) => {
    await q(
      `insert into ${tables.records} (tenant_id, id, type_id, data)
       values ($1::uuid, $2::uuid, $3::uuid, jsonb_build_object('name', $4::text))`,
      [tenantId, id, TYPE, name],
    );
    await q(
      `insert into ${tables.index} (tenant_id, type_id, record_id, field_id, v_text)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5)`,
      [tenantId, TYPE, id, FIELD, name],
    );
  });
}

/** Every record of the type, without its version, and every search value of it, as text. */
async function rowsOf(layout: Layout, tables: Tables): Promise<string[]> {
  const { tenantId } = tenants[layout];
  const rows = await onTenant(tenantId, (q) =>
    q(
      `select 'record ' || (to_jsonb(r) - 'version')::text as row from ${tables.records} r
        where r.tenant_id = $1::uuid and r.type_id = $2::uuid
       union all
       select 'value ' || to_jsonb(i)::text from ${tables.index} i
        where i.tenant_id = $1::uuid and i.type_id = $2::uuid
       order by 1`,
      [tenantId, TYPE],
    ),
  );
  return rows.map((r) => String(r.row));
}

async function runToEnd(runId: string) {
  const leaseOwner = newId();
  for (let i = 0; i < 20; i++) {
    const step = await advanceRun(runId, { leaseOwner, source: kit.source });
    if (step.done) break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
  return run;
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, tenants.split, tenants.legacy] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('ls'),
    seedRestoreTenant('ll'),
  ]);
  for (const layout of LAYOUTS) {
    await setRecordStorage(tenants[layout].tenantId, layout);
    const tables = await tablesOf(layout);
    await add(layout, tables, SAME, 'same');
    await add(layout, tables, CHANGED, 'before');
    await add(layout, tables, DELETED, 'deleted');
    then[layout] = await rowsOf(layout, tables);
    expect(then[layout]).toHaveLength(6);
  }
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);

  for (const layout of LAYOUTS) {
    const { tenantId } = tenants[layout];
    const tables = await tablesOf(layout);
    await add(layout, tables, LATER, 'later');
    await onTenant(tenantId, async (q) => {
      await q(
        `update ${tables.records} set data = '{"name":"after"}'::jsonb, version = version + 1
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tenantId, CHANGED],
      );
      await q(
        `update ${tables.index} set v_text = 'after'
          where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
        [tenantId, TYPE, CHANGED],
      );
      await q(
        `delete from ${tables.index}
          where tenant_id = $1::uuid and type_id = $2::uuid and record_id = $3::uuid`,
        [tenantId, TYPE, DELETED],
      );
      await q(`delete from ${tables.records} where tenant_id = $1::uuid and id = $2::uuid`, [
        tenantId,
        DELETED,
      ]);
    });
  }
  await add('split', OLD, UNUSED, 'unused');
}, HOOK_MS);

afterAll(async () => {
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

it.each(LAYOUTS)(
  'a real restore of a workspace in the layout %s takes away, puts back and rewinds its records',
  async (layout) => {
    const tenant = tenants[layout];
    const tables = await tablesOf(layout);
    const live = await rowsOf(layout, tables);
    expect(live).not.toEqual(then[layout]);
    expect(live.join('\n')).toContain(LATER);
    const unused = layout === 'split' ? await rowsOf(layout, OLD) : null;

    const preview = await requestRun(
      { tenantId: tenant.tenantId, at: at.toISOString(), reason: 'records in both layouts' },
      staff.actor(),
      { source: kit.source },
    );
    await runToEnd(preview.runId);
    const real = await requestRun(
      {
        previewRunId: preview.runId,
        confirmSubdomain: tenant.subdomain,
        confirmAccessChanges: true,
      },
      staff.actor(),
      { source: kit.source },
    );
    expect((await runToEnd(real.runId))?.swappedAt).not.toBeNull();

    expect(await rowsOf(layout, tables)).toEqual(then[layout]);
    if (unused) {
      expect(unused).toHaveLength(2);
      expect(await rowsOf(layout, OLD)).toEqual(unused);
    }
  },
  RUN_CASE_MS,
);
