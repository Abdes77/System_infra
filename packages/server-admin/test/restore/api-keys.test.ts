// The API keys of a workspace through a tenant restore (docs/design/part-38.md 2.4; track T09A,
// T09AS14): `tenant.api_keys` and `platform.api_key_hours` are kept live, so the swap back to an
// earlier moment neither revives a key revoked since nor takes away a key made since, and rewinds
// no count of their use. One tenant, one real run, asked with the keys' own texts as `/api/v1` does.
import { getTenantDb, platformApi, TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mintApiKey } from '../../../server/src/api-keys/format.ts';
import { apiKeyKind } from '../../../server/src/api-keys/kind.ts';
import { revokeApiKey } from '../../../server/src/api-keys/store.ts';
import { advanceRun, loadRestoreRun, requestRun } from '../../src/restore/engine.ts';
import { RESTORE_OUTSIDE } from '../../src/restore/outside.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { captureOf, liveRows, onTenant, snapshotRows, tenantState } from './swap-support.ts';

const kit = restoreKit('admin-restore-api-keys');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
const ROLE = newId();
/** A record of the tenant: made before the snapshot and deleted since. */
const RECORD = newId();
/** The record table of the tenant's layout: a restore leaves the one it does not use alone. */
let recordTable: string;

interface Key {
  id: string;
  key: string;
}
let staff: RestoreStaff;
let t: RestoreTestTenant;
let at: Date;
let captures: string[] = [];
/** Made before the snapshot: one untouched since, one revoked since; and one made since. */
let kept: Key;
let revoked: Key;
let later: Key;

async function makeKey(): Promise<Key> {
  const id = newId();
  const { key, secretHash, last4 } = mintApiKey(t.tenantId, id);
  await onTenant(t.tenantId, (q) =>
    q(
      `insert into tenant.api_keys
         (tenant_id, id, name, role_id, secret_hash, last4, created_by)
       values ($1::uuid, $2::uuid, 'Restore', $3::uuid, $4, $5, $6::uuid)`,
      [t.tenantId, id, ROLE, secretHash, last4, t.ownerId],
    ),
  );
  return { id, key };
}

/** Whether the credential check of `/api/v1` accepts the key now. */
const opens = async ({ key }: Key): Promise<boolean> =>
  (await apiKeyKind.verify(key, t.tenantId)) !== null;

const hourOf = (time: number): Date => new Date(Math.floor(time / 3_600_000) * 3_600_000);
const used = (key: Key, calls: number) =>
  platformApi().api_key_usage_add(t.tenantId, key.id, hourOf(Date.now()), calls, 0, null);
async function calls(): Promise<Record<string, number>> {
  const now = Date.now();
  const hours = await platformApi().api_key_usage_of(
    t.tenantId,
    new Date(now - 86_400_000),
    new Date(now + 3_600_000),
  );
  const sums: Record<string, number> = {};
  for (const { keyId, calls } of hours) sums[keyId] = (sums[keyId] ?? 0) + calls;
  return sums;
}

const records = async (): Promise<number> => {
  const [row] = await onTenant(t.tenantId, (q) =>
    q(`select count(*)::int as n from ${recordTable} where tenant_id = $1::uuid`, [t.tenantId]),
  );
  return Number(row?.n);
};

/** Advances a run to its end; the clock moves past the lease of the worker before. */
let ahead = 0;
async function runToEnd(runId: string) {
  for (let i = 0; i < 20; i++) {
    ahead += 61_000;
    const offset = ahead;
    const step = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (step.done || step.state === 'needs_command') break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
  return run;
}

beforeAll(async () => {
  await kit.cleanUp();
  [staff, t] = await Promise.all([restoreStaffOwner(), seedRestoreTenant('k')]);
  recordTable = (await recordTablesOf(getTenantDb(t.tenantId))).records;
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  [kept, revoked] = [await makeKey(), await makeKey()];
  await used(revoked, 3);
  await onTenant(t.tenantId, (q) =>
    q(
      `insert into ${recordTable} (tenant_id, id, type_id, data)
       values ($1::uuid, $2::uuid, $3::uuid, '{}'::jsonb)`,
      [t.tenantId, RECORD, newId()],
    ),
  );

  captures = await kit.capture(takenAt);

  const actor = { userId: t.ownerId, staffId: null, requestId: newId() };
  await revokeApiKey(getTenantDb(t.tenantId), actor, revoked.id);
  later = await makeKey();
  await used(revoked, 4);
  await used(later, 5);
  await onTenant(t.tenantId, (q) =>
    q(`delete from ${recordTable} where tenant_id = $1::uuid`, [t.tenantId]),
  );
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

it(
  'a key revoked after the snapshot stays revoked, and a key made after it stays',
  async () => {
    expect(TENANT_TABLES.api_keys?.restore).toBe('keep');
    expect(RESTORE_OUTSIDE['platform.api_key_hours']?.treatment).toBe('keep');
    // What the swap would bring back: in the snapshot both early keys are active and the later is not.
    const table = { api_keys: { where: `t.status = 'active'` } };
    const snapshot = await snapshotRows(t.tenantId, await captureOf(t.tenantId, captures), table);
    const idsIn = (rows: Record<string, Record<string, string>>) =>
      Object.keys(rows.api_keys ?? {}).map((k) => (JSON.parse(k) as string[])[1]);
    expect(idsIn(snapshot).sort()).toEqual([kept.id, revoked.id].sort());
    const before = await tenantState(t.tenantId);
    expect([await opens(kept), await opens(revoked), await opens(later)]).toEqual([
      true,
      false,
      true,
    ]);
    expect(await records()).toBe(0);

    const reason = 'API keys through a restore';
    const preview = await requestRun(
      { tenantId: t.tenantId, at: at.toISOString(), reason },
      staff.actor(),
      { source: kit.source },
    );
    await runToEnd(preview.runId);
    const real = await requestRun(
      { previewRunId: preview.runId, confirmSubdomain: t.subdomain, confirmAccessChanges: true },
      staff.actor(),
      { source: kit.source },
    );
    const run = await runToEnd(real.runId);

    // The swap took place: the deleted record is back.
    expect(run?.swappedAt).not.toBeNull();
    expect(await records()).toBe(1);
    expect([await opens(kept), await opens(revoked), await opens(later)]).toEqual([
      true,
      false,
      true,
    ]);
    expect(idsIn(await liveRows(t.tenantId, table)).sort()).toEqual([kept.id, later.id].sort());
    // Not one of the rows was written, and no count of use was rewound.
    const after = await tenantState(t.tenantId);
    const keyRows = (state: typeof before) =>
      [...state].filter(([k]) => k.startsWith('api_keys|')).map(([k, row]) => [k, row.print]);
    expect(keyRows(before)).toHaveLength(3);
    expect(keyRows(after).sort()).toEqual(keyRows(before).sort());
    expect(await calls()).toEqual({ [revoked.id]: 7, [later.id]: 5 });
  },
  RUN_CASE_MS,
);
