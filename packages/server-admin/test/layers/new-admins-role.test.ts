// An upgrade by staff brings a module's new role for admins: nobody writes a role then, and the job
// `industry.admins` gives it to those who manage members (Q48.807; docs/design/part-48.md D5).
import type { ConfigDoc, LayerManifest, RawLayer } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../server/src/jobs/index.ts';
import {
  ALPHA_ADMIN,
  ALPHA_UNIT,
  allow,
  alpha,
  base,
  changed,
  give,
  pinOf,
  publishLayer,
  publishLayers,
  purgeWorkspaces,
  ROLES,
  role,
  rolesOf,
  STAFF,
  type Workspace,
  workspace,
} from '../../../server/test/industry/support.ts';
import { applyUpgrade } from '../../src/config/index.ts';

// The list of jobs is module state: this file has modules of its own.
vi.hoisted(() => vi.resetModules());

const KEEPER = newId();
const newer: RawLayer = changed(alpha, 2, (copy) => {
  const doc = copy.doc as ConfigDoc;
  const keeper = role(KEEPER, 'alpha_keeper', { rules: { [ALPHA_UNIT]: { read: allow } } });
  copy.doc = { ...doc, objects: [...doc.objects, keeper as never] };
  const manifest = copy.manifest as LayerManifest;
  copy.manifest = { ...manifest, roles: [...manifest.roles, { id: KEEPER, for: 'admins' }] };
});

beforeAll(async () => {
  await publishLayers();
  await publishLayer(newer);
});
afterAll(async () => {
  await closeJobsHarness();
  await purgeWorkspaces();
  resetJobs();
  vi.resetModules();
});

/** A company with the module, upgraded to its second version by staff. */
async function upgraded(): Promise<Workspace> {
  const w = await workspace({ layers: [base, alpha] });
  await give(w, 'owner', ROLES.owner, ALPHA_ADMIN);
  const actor = { userId: null, staffId: STAFF, requestId: 'upgrade-test' };
  const [outcome] = await applyUpgrade([w.tenantId], pinOf(newer), actor);
  expect(outcome).toMatchObject({ ok: true, version: 2 });
  return w;
}
/** A process that has just started, and runs what waits in the company. */
async function started(w: Workspace): Promise<void> {
  resetJobs();
  registerServerJobs();
  await runJobsUntilIdle({ tenantIds: [w.tenantId] });
}
const owners = [ROLES.owner, ALPHA_ADMIN, KEEPER].toSorted();

describe('an upgrade with one module', () => {
  it('new admins role: everybody who manages members gets it, and nobody else', async () => {
    resetJobs();
    registerServerJobs();
    const w = await upgraded();
    await runJobsUntilIdle({ tenantIds: [w.tenantId] });
    expect(await rolesOf(w, 'owner')).toEqual(owners);
    expect(await rolesOf(w, 'office')).toEqual([ROLES.office, KEEPER].toSorted());
    expect(await rolesOf(w, 'builder')).toEqual([ROLES.builder]);
    expect(await rolesOf(w, 'seller')).toEqual([ROLES.seller]);
  });

  it('new admins role: the process stops between the version and the job, and the next one gives it', async () => {
    // No job is known to the process that writes the version, as when it ends right after.
    resetJobs();
    const w = await upgraded();
    expect(await rolesOf(w, 'owner')).toEqual([ROLES.owner, ALPHA_ADMIN].toSorted());
    await started(w);
    expect(await rolesOf(w, 'owner')).toEqual(owners);
    await started(w);
    expect(await rolesOf(w, 'owner')).toEqual(owners);
  });
});
