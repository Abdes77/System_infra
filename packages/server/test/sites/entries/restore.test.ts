// What strangers sent to a website, after a restore of the workspace (track TWS8, step S05; docs/HOWTO.md,
// "Add a tenant table"): `site_entries` is a table of the kind `keep`. An entry that was erased since
// the restore point stays erased, and the lead itself comes back with the records. A lead that is newer than
// the point is gone, and its entry stays `done` with the id of a record that is not there. One
// capture (tag `admin-restore-entries`). Tenants of this file only.
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  advanceRun,
  loadRestoreRun,
  requestRun,
} from '../../../../server-admin/src/restore/engine.ts';
import {
  type RestoreStaff,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from '../../../../server-admin/test/restore/support.ts';
import { registerSites } from '../../../src/sites/index.ts';
import { makeSite } from '../support.ts';
import { EMPTY, erase, plant } from './erase-support.ts';
import {
  actor,
  bind,
  entriesOf,
  entryOf,
  type LeadSide,
  leadIds,
  leadObjects,
  leadStore,
  someone,
  staffLead,
} from './lead-support.ts';

const kit = restoreKit('admin-restore-entries');
let staff: RestoreStaff;
let side: LeadSide;
let subdomain = '';

beforeAll(async () => {
  await kit.cleanUp();
  registerSites();
  staff = await restoreStaffOwner();
  const made = await seedRestoreTenant('se');
  subdomain = made.subdomain;
  const t = { tenantId: made.tenantId, target: 'tenant' } as LeadSide['t'];
  const db = getTenantDb(made.tenantId);
  const ids = leadIds();
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects: leadObjects(ids) },
  });
  side = { t, db, site: await makeSite(t), ids };
  await bind(side, ids);
}, 180_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, 180_000);

let ahead = 0;
async function runToEnd(runId: string) {
  for (let n = 0; n < 400; n++) {
    ahead += 61_000;
    const offset = ahead;
    const { done, state } = await advanceRun(runId, {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    });
    if (done || state === 'needs_command') break;
  }
  const run = await loadRestoreRun(runId);
  expect([run?.state, run?.errorCode]).toEqual(['done', null]);
}

it('an erased entry stays erased; a lead that is newer than the point leaves its entry behind', async () => {
  const [erased, waits] = [someone(), someone()];
  const lead = await staffLead(side, erased);
  const [done, asked, other] = (await plant(side, [
    { person: erased, state: 'done', recordId: lead.id },
    { person: erased },
    { person: waits },
  ])) as [string, string, string];
  const takenAt = new Date(Date.now() - 5 * 60_000);
  await kit.capture(takenAt);

  await erase(side, lead.id);
  const newer = await staffLead(side, waits);
  const [late] = (await plant(side, [{ person: waits, state: 'done', recordId: newer.id }])) as [
    string,
  ];
  const before = await entriesOf(side);

  const source = { source: kit.source };
  const at = new Date(takenAt.getTime() + 30_000).toISOString();
  const preview = await requestRun(
    { tenantId: side.t.tenantId, at, reason: 'entries test' },
    staff.actor(),
    source,
  );
  await runToEnd(preview.runId);
  const real = await requestRun(
    { previewRunId: preview.runId, confirmSubdomain: subdomain },
    staff.actor(),
    source,
  );
  await runToEnd(real.runId);

  // Every entry is what it was before the restore.
  expect(await entriesOf(side)).toEqual(before);
  expect(await entryOf(side, done)).toMatchObject({ ...EMPTY, state: 'done' });
  expect(await entryOf(side, asked)).toMatchObject({ ...EMPTY, error_code: 'person_erased' });
  expect((await entryOf(side, other)).answers).not.toBeNull();
  // The restore did something: the lead made since is gone, and its entry names it still.
  const store = await leadStore(side);
  expect(await store.get(side.ids.typeId, lead.id)).not.toBeNull();
  expect(await store.get(side.ids.typeId, newer.id)).toBeNull();
  expect(await entryOf(side, late)).toMatchObject({ state: 'done', record_id: newer.id });
}, 240_000);
