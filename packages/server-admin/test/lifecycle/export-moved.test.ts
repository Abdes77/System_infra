// The export of a tenant whose record type moved to its own table (`tenant.rt_m_<40 hex>`,
// docs/design/part-33.md 2.3; main's TS10A, merged into T11F with 406ae9800): of the generated tables
// the archive names and holds only the one of a type of this tenant that is `moved` (TS10BS28).
//
// A generated table may exist on the target `moved` only, so the tenant of this file has its
// platform rows on `test` (where the operation runs) and, under the same id, a tenant row and its
// tenant rows on `moved`; the runner reads the tenant rows there through its `source` seam, with
// the product's own `tenantDbFor` on the admin role. Tenant B of `moved` has a table of the same
// type id, a row in it, and a row planted in the exported tenant's table. A second type of the
// exported tenant has a table that is only being filled.
//
// Other files make and drop generated tables on `moved` meanwhile, so the source hides the
// generated tables that are not this file's from the runner's list of tables; nothing else of the
// catalog walk is changed.
import type { Row } from '@erp/db';
import { closeConnections, createTestTenant, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { applyGeneratedMigrations } from '../../../db/src/generated/apply.ts';
import type { TypeTablePlan } from '../../../db/src/generated/plan.ts';
import { newId } from '../../../db/src/id.ts';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import {
  asMovedTenant,
  deleteMovedRows,
  deleteMovedTenants,
  dropGeneratedTables,
  ensureMoved,
  movedEnv,
  movedTenant,
  seedPlanned,
} from '../../../db/test/generated/support.ts';
import { createExportRunner, type ExportSource } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { stubStores } from './delete-support.ts';
import { exportedFile, lines, readArchive, runExport } from './export-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const START = new Date('2026-12-23T09:00:00.000Z');
const env = movedEnv();
const GENERATED = /^rt_m_[0-9a-f]{40}$/;

let a = '';
let b = '';
let tableA = '';
let tableB = '';
let tableFilling = '';
const typeId = newId();
const fillingTypeId = newId();
const textField = newId();
const moneyField = newId();
const columnOf = (fieldId: string) => `f_${fieldId.replaceAll('-', '')}`;
const rows = { a: newId(), b: newId(), bInA: newId(), filling: newId() };

/** The tenant rows of `moved`, with only this file's generated tables in the list of tables. */
const movedSource: ExportSource = {
  snapshot: 'live',
  async open() {
    return { ready: {} };
  },
  tenantDb: (tenantId) => {
    const db = tenantDbFor(tenantId, 'admin', env);
    return {
      read: (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: async <R extends Row = Row>(text: string, params?: readonly unknown[]) => {
              const found = await tx.query<R>(text, params);
              return found.filter((row) => {
                const name = (row as { name?: unknown }).name;
                const others =
                  typeof name === 'string' &&
                  GENERATED.test(name) &&
                  name !== tableA &&
                  name !== tableB &&
                  name !== tableFilling;
                return !others;
              });
            },
          }),
        ),
    };
  },
  async close() {},
};

beforeAll(async () => {
  stubStores();
  await ensureMoved();
  const made = await createTestTenant();
  a = made.tenantId;
  // The same tenant on `moved`, on its database `main`.
  await withConn(
    'migrator',
    'platform',
    async (c) => {
      await c.query(
        `insert into platform.plans (key, name) values ('testing', 'Testing')
         on conflict (key) do nothing`,
      );
      await c.query(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         select $1::uuid, $2, $3, 'active', d.region, d.id, 'testing'
           from platform.databases d where d.id = 'main'`,
        [a, `Moved ${made.subdomain}`, made.subdomain],
      );
    },
    env,
  );
  b = await movedTenant();
  const plan: TypeTablePlan = {
    v: 1,
    typeId,
    columns: [
      { fieldId: textField, kind: 'text', text: true, indexed: true },
      { fieldId: moneyField, kind: 'money', text: false, indexed: false },
    ],
  };
  tableA = await seedPlanned(a, plan);
  tableB = await seedPlanned(b, plan);
  tableFilling = await seedPlanned(a, { ...plan, typeId: fillingTypeId });
  const phase = await applyGeneratedMigrations({
    env,
    tenantIds: [a, b],
    log: () => {},
    retryPauseMs: 50,
  });
  expect(phase.failed).toEqual([]);
  const insert = (table: string) =>
    `insert into tenant."${table}" (tenant_id, id, type_id) values ($1, $2, $3)`;
  await asMovedTenant(a, (c) =>
    c.query(
      `insert into tenant."${tableA}" (tenant_id, id, type_id, "${columnOf(textField)}",
         "${columnOf(moneyField)}", "${columnOf(moneyField)}_currency", extra)
       values ($1, $2, $3, 'Ada', 1250, 'EUR', '{"note":"kept"}')`,
      [a, rows.a, typeId],
    ),
  );
  // The type's records are read from its own table from `moved` on, never before.
  await asMovedTenant(a, async (c) => {
    for (const state of ['copying', 'ready', 'switching', 'moved']) {
      await c.query('update tenant.record_type_placements set state = $2 where type_id = $1', [
        typeId,
        state,
      ]);
    }
    await c.query(insert(tableFilling), [a, rows.filling, fillingTypeId]);
  });
  await asMovedTenant(b, async (c) => {
    await c.query(insert(tableB), [b, rows.b, typeId]);
    await c.query(insert(tableA), [b, rows.bInA, typeId]);
  });
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  const tenants = [a, b].filter((id) => id !== '');
  await dropGeneratedTables([tableA, tableB, tableFilling].filter((t) => t !== ''));
  await deleteMovedRows(tenants);
  await deleteMovedTenants(tenants);
}, 60_000);

describe('the export of a tenant with a moved record type (target moved)', () => {
  it("holds the tenant's rows of its generated table and of its placement, and nothing of B", async () => {
    const operation = await createOperation(a, 'export', { notBefore: START });
    const ran = await runExport(operation.id, {
      runner: createExportRunner({ source: movedSource, objects: () => null }),
      start: START,
    });
    expect(ran.state).toBe('done');
    const store = opsStore();
    if (!store) throw new Error('no ops store');
    const archive = readArchive(await exportedFile(operation.id, store));

    // The generated table of the tenant: one entry with its one row.
    expect(archive.manifest.counts[`tenant.${tableA}`]).toBe(1);
    expect(archive.names.filter((n) => n.startsWith(`tenant/${tableA}/`))).toEqual([
      `tenant/${tableA}/00001.jsonl`,
    ]);
    expect(lines(archive.entries.get(`tenant/${tableA}/00001.jsonl`))).toEqual([
      expect.objectContaining({
        ...{ tenant_id: a, id: rows.a, type_id: typeId, extra: { note: 'kept' } },
        [columnOf(textField)]: 'Ada',
        [`${columnOf(moneyField)}_currency`]: 'EUR',
      }),
    ]);
    const [moved] = lines(archive.entries.get(`tenant/${tableA}/00001.jsonl`));
    expect(Number(moved?.[columnOf(moneyField)])).toBe(1250);
    // The table of B is a table of the same database: not named anywhere.
    expect(archive.manifest.counts).not.toHaveProperty([`tenant.${tableB}`]);
    expect(archive.names.filter((n) => n.startsWith(`tenant/${tableB}/`))).toEqual([]);
    // Where the type lives goes with it; the ids noted during a move are no tenant content.
    expect(archive.manifest.counts).toMatchObject({
      'tenant.record_type_placements': 2,
      'tenant.record_type_columns': 4,
    });
    expect(archive.manifest.counts).not.toHaveProperty(['tenant.record_type_move_dirty']);
    const placements = lines(archive.entries.get('tenant/record_type_placements/00001.jsonl'));
    expect(placements.filter((p) => p.type_id === typeId)).toEqual([
      expect.objectContaining({ tenant_id: a, type_id: typeId, table_name: tableA }),
    ]);
    // Nothing of B: neither its id nor one of its rows, also not the one in this tenant's table.
    const text = [...archive.entries.values()].map((e) => e.toString('utf8')).join('\n');
    for (const foreign of [b, rows.b, rows.bInA, tableB]) {
      expect(text, foreign).not.toContain(foreign);
    }
  }, 60_000);

  it("a placement in 'created' or 'copying' leaves its table out", async () => {
    for (const state of ['created', 'copying']) {
      if (state === 'copying') {
        await asMovedTenant(a, (c) =>
          c.query(`update tenant.record_type_placements set state = 'copying' where type_id = $1`, [
            fillingTypeId,
          ]),
        );
      }
      const operation = await createOperation(a, 'export', { notBefore: START });
      const ran = await runExport(operation.id, {
        runner: createExportRunner({ source: movedSource, objects: () => null }),
        start: START,
      });
      expect(ran.state, state).toBe('done');
      const store = opsStore();
      if (!store) throw new Error('no ops store');
      const { manifest, names, entries } = readArchive(await exportedFile(operation.id, store));
      expect(manifest.counts, state).not.toHaveProperty([`tenant.${tableFilling}`]);
      expect(names.filter((n) => n.includes(tableFilling))).toEqual([]);
      expect(JSON.stringify(manifest)).not.toContain(tableFilling);
      expect(manifest.counts[`tenant.${tableA}`]).toBe(1);
      const placement = lines(entries.get('tenant/record_type_placements/00001.jsonl')).find(
        (p) => p.type_id === fillingTypeId,
      );
      expect(placement).toMatchObject({ state, table_name: tableFilling });
    }
  }, 60_000);
});
