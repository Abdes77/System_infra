// What an export of a workspace holds of its advertising (tenant migrations 4110 to 4114): the rows
// are the customer's own; the id of a staff member, what staff wrote about their stop, our manager
// account at a platform and what a platform answered our app are in no entry (`export-columns.ts`).
import type { Json } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { createExportRunner } from '../../src/lifecycle/export.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import { inTenant, newTenant, stubStores } from './delete-support.ts';
import { type Archive, exportedFile, lines, readArchive, runExport } from './export-support.ts';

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

const START = new Date('2026-12-29T09:00:00.000Z');
const AT = '2026-12-28T12:00:00.000Z';
const STAFF = newId();
const MANAGER = 'zq-our-manager-7';
const HIDDEN = 'zq-for-staff-only';
const RAW = 'https://upload.example.test/zq-raw-answer';
const managed = newId();
const connected = newId();
const change = newId();
const undecided = newId();

/** A row of `tenant.<table>` from its factory, with `more` in place of what the factory gives. */
async function plant(tenantId: string, table: string, more: Record<string, Json>): Promise<void> {
  const made = tenantRows[table]?.(tenantId);
  if (!made) throw new Error(`no row factory of ${table}`);
  const row = { ...made.row, ...more };
  const columns = Object.keys(row)
    .map((c) => `"${c}"`)
    .join(', ');
  await inTenant(tenantId, (q) =>
    q(
      `insert into tenant.${table} (${columns})
       select ${columns} from jsonb_populate_record(null::tenant.${table}, $1::text::jsonb)`,
      [JSON.stringify(row)],
    ),
  );
}

let own: { tenantId: string };
let staffStop: Archive;
let ownStop: Archive;

async function exported(tenantId: string): Promise<Archive> {
  const op = await createOperation(tenantId, 'export', { notBefore: START });
  expect((await runExport(op.id, { runner: createExportRunner(), start: START })).state).toBe(
    'done',
  );
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  return readArchive(await exportedFile(op.id, store));
}

const rowsOf = (archive: Archive, table: string) =>
  archive.names
    .filter((n) => n.startsWith(`tenant/${table}/`))
    .flatMap((n) => lines(archive.entries.get(n)));

beforeAll(async () => {
  stubStores();
  const { tenantId } = await newTenant('xads', 'active');
  await plant(tenantId, 'ads_settings', {
    stopped_at: AT,
    stopped_by: STAFF,
    stopped_by_staff: true,
    stop_reason: HIDDEN,
  });
  await plant(tenantId, 'ads_accounts', {
    id: managed,
    origin: 'managed',
    connection_id: null,
    external_id: 'own-account-1',
    parent_external_id: MANAGER,
  });
  await plant(tenantId, 'ads_accounts', { id: connected, parent_external_id: 'own-manager-2' });
  await plant(tenantId, 'ads_plan_versions', { by: STAFF });
  await plant(tenantId, 'ads_changes', {
    id: change,
    state: 'waiting',
    wait_reason: 'account',
    approved_by: STAFF,
    approved_at: AT,
    decided_by_staff: STAFF,
    error: { code: 'policy' },
    error_message: HIDDEN,
    noted: { text: HIDDEN },
    steps: [{ key: 'image', value: RAW, at: AT }],
  });
  await plant(tenantId, 'ads_changes', { id: undecided });
  await plant(tenantId, 'ads_reads', { cursor: { page: RAW }, report_id: HIDDEN });
  staffStop = await exported(tenantId);

  own = await newTenant('xads', 'active');
  await plant(own.tenantId, 'ads_settings', {
    stopped_at: AT,
    stopped_by: connected,
    stopped_by_staff: false,
    stop_reason: 'too dear for us',
  });
  ownStop = await exported(own.tenantId);
}, 60_000);

describe('the advertising of a workspace in its export', () => {
  it('holds the rows, and no staff id, no word of staff, no manager of ours and no raw answer', () => {
    expect(rowsOf(staffStop, 'ads_settings')).toEqual([
      expect.objectContaining({ stopped_by: 'staff', stopped_by_staff: true, stop_reason: null }),
    ]);
    const accounts = rowsOf(staffStop, 'ads_accounts');
    expect(accounts).toHaveLength(2);
    expect(accounts.find((r) => r.id === managed)).toMatchObject({
      external_id: 'own-account-1',
      parent_external_id: null,
    });
    expect(accounts.find((r) => r.id === connected)).toMatchObject({
      parent_external_id: 'own-manager-2',
    });
    expect(rowsOf(staffStop, 'ads_plan_versions')).toEqual([
      expect.objectContaining({ source: 'staff', by: 'staff' }),
    ]);
    const changes = rowsOf(staffStop, 'ads_changes');
    expect(changes.find((r) => r.id === change)).toMatchObject({
      approved_by: 'staff',
      decided_by_staff: 'staff',
      error: { code: 'policy' },
    });
    expect(changes.find((r) => r.id === undecided)).toMatchObject({
      approved_by: null,
      decided_by_staff: null,
    });
    expect(rowsOf(staffStop, 'ads_reads')).toHaveLength(1);
    const found = [STAFF, HIDDEN, MANAGER, RAW].flatMap((value) =>
      [...staffStop.entries].filter(([, data]) => data.includes(value)).map(([name]) => name),
    );
    expect(found).toEqual([]);
  });

  it('keeps who of the workspace stopped it and why', () => {
    expect(rowsOf(ownStop, 'ads_settings')).toEqual([
      expect.objectContaining({
        stopped_by: connected,
        stopped_by_staff: false,
        stop_reason: 'too dear for us',
      }),
    ]);
  });
});
