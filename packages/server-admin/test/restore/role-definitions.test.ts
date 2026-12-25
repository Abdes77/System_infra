// What a role may do after a restore is reviewed (finding C-4; docs/DECISIONS.md KR3-26). The
// restore publishes the configuration of the point again: a role cut down since gives the API
// keys, portal users and members that hold it their old rights back. The dry run lists such roles
// with the keys and portal users bound to each, the start asks `confirmAccessChanges`, and the
// real run counts again. Tenant A changed its roles before the dry run; tenant B after it. One
// capture (tag `admin-restore-roles`), dropped in `afterAll`.
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { roleAccess } from '../../../server/src/role-access.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-roles');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;

const TYPE = newId();
const FIELD = newId();
/** Cut down since, its key untouched. */
const CUT = newId();
/** The same as at the point. */
const SAME = newId();
/** Removed since. */
const GONE = newId();
/** Its own text is the same; the field its tag rule hides got the tag since. */
const TAGGED = newId();
/** A portal role, cut down since. */
const PORTAL = newId();
/** Made since. */
const LATER = newId();

const en = (text: string) => ({ en: text });
const ALLOW = { allow: true };
const ALL = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW };
const READ = { read: ALLOW };
const role = (id: string, rule: object, more: object = {}) => ({
  id,
  kind: 'role',
  key: `x_r${id.replaceAll('-', '').slice(-12)}`,
  rev: 1,
  body: { name: en('Role'), grants: {}, rules: { [TYPE]: rule }, ...more },
});
const model = (tags?: string[]) => [
  {
    id: TYPE,
    kind: 'record_type',
    key: 'x_thing',
    rev: 1,
    body: { name: en('Thing'), pluralName: en('Things'), storage: 'json' },
  },
  {
    id: FIELD,
    kind: 'field',
    key: 'x_price',
    rev: 1,
    body: { typeId: TYPE, type: 'text', name: en('Price'), order: 1, ...(tags ? { tags } : {}) },
  },
];
const portal = { audience: 'portal' };
const hides = { tagRules: { secret: 'hidden' } };
const AT_POINT = [
  ...model(),
  role(CUT, ALL),
  role(SAME, ALL),
  role(GONE, READ),
  role(TAGGED, READ, hides),
  role(PORTAL, { read: ALLOW, update: ALLOW }, portal),
];
const SINCE = [
  ...model(['secret']),
  role(CUT, READ),
  role(SAME, ALL),
  role(TAGGED, READ, hides),
  role(PORTAL, READ, portal),
  role(LATER, ALL),
];

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let at: Date;

/** Publishes `objects` as the tenant's whole configuration. */
async function publish(t: RestoreTestTenant, objects: readonly object[]): Promise<void> {
  const db = getTenantDb(t.tenantId);
  const now = await getPublished(db);
  await commitVersion(db, { userId: t.ownerId, staffId: null, requestId: newId() }, {
    source: now === null ? 'provision' : 'upgrade',
    expectedVersion: now?.version ?? null,
    pins: [],
    doc: { schemaVersion: 1, objects },
  } as Parameters<typeof commitVersion>[2]);
}

const makeKey = (t: RestoreTestTenant, roleId: string, more = `'active', null`) =>
  onTenant(t.tenantId, (q) =>
    q(
      `insert into tenant.api_keys
         (tenant_id, id, name, role_id, secret_hash, last4, created_by, status, expires_at)
       values ($1::uuid, $2::uuid, 'Key', $3::uuid, repeat('a', 64), 'abcd', $4::uuid, ${more})`,
      [t.tenantId, newId(), roleId, t.ownerId],
    ),
  );
const makePortalUser = (t: RestoreTestTenant, roleIds: string[], status: string) =>
  onTenant(t.tenantId, (q) =>
    q(
      `insert into tenant.portal_users (tenant_id, id, email, name, status, role_ids)
       values ($1::uuid, $2::uuid, $3, 'Portal', $4, $5::uuid[])`,
      [t.tenantId, newId(), `p.${newId()}@restore-roles.test`, status, roleIds],
    ),
  );

/** The actions the role allows on the type, as a call of `/api/v1` with its key reads them. */
async function actionsOf(t: RestoreTestTenant, roleId: string): Promise<string[]> {
  const access = await roleAccess(getTenantDb(t.tenantId), roleId, newId());
  return Object.keys(access?.role.rules[TYPE] ?? {}).sort();
}

let ahead = 0;
async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let n = 0; n < 20; n++) {
    ahead += 61_000;
    const offset = ahead;
    const options: AdvanceOptions = {
      leaseOwner: newId(),
      now: () => new Date(Date.now() + offset),
      source: kit.source,
      objectStore: null,
      budgetMs: 20_000,
    };
    const step = await advanceRun(runId, options);
    if (step.done || step.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

async function preview(t: RestoreTestTenant): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'role definitions test' },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
const start = (t: RestoreTestTenant, dry: RestoreRun, confirmAccessChanges: boolean) =>
  requestRun(
    { previewRunId: dry.id, confirmSubdomain: t.subdomain, confirmAccessChanges },
    staff.actor(),
    { source: kit.source },
  );

const accessOf = (run: RestoreRun) =>
  run.report.access as { tenantRolesChanged: string[]; roleDefinitionsChanged: unknown };
const listed = (roleId: string, apiKeys: number, portalUsers: number) => ({
  roleId,
  apiKeys,
  portalUsers,
});
const byRole = (list: { roleId: string }[]) =>
  [...list].sort((x, y) => (x.roleId < y.roleId ? -1 : 1));

beforeAll(async () => {
  await kit.cleanUp();
  [staff, a, b] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('ra'),
    seedRestoreTenant('rb'),
  ]);
  for (const t of [a, b]) {
    await publish(t, AT_POINT);
    await makeKey(t, CUT);
  }
  await makeKey(a, SAME);
  // Neither of these can be used, so neither gains a right.
  await makeKey(a, CUT, `'revoked', null`);
  await makeKey(a, CUT, `'active', now() - interval '1 day'`);
  await makePortalUser(a, [PORTAL], 'active');
  await makePortalUser(a, [PORTAL], 'invited');
  await makePortalUser(a, [PORTAL], 'disabled');
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
  await publish(a, SINCE);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('a role that may do less now than at the restore point', () => {
  it(
    'is listed by the dry run, asked for at the start, and only then given back',
    async () => {
      expect(await actionsOf(a, CUT)).toEqual(['read']);
      const dry = await preview(a);
      // No user's own role rows changed; the role made since and the unchanged one are not listed.
      expect(accessOf(dry).tenantRolesChanged).toEqual([]);
      const expected = byRole([
        listed(CUT, 1, 0),
        listed(GONE, 0, 0),
        listed(TAGGED, 0, 0),
        listed(PORTAL, 0, 2),
      ]);
      expect(accessOf(dry).roleDefinitionsChanged).toEqual(expected);
      expect(await actionsOf(a, CUT)).toEqual(['read']);

      await expect(start(a, dry, false)).rejects.toMatchObject({ code: 'access_review_required' });
      const { runId } = await start(a, dry, true);
      const real = await runToEnd(runId);
      expect([real.state, real.errorCode]).toEqual(['done', null]);
      expect(accessOf(real).roleDefinitionsChanged).toEqual(expected);
      expect(await actionsOf(a, CUT)).toEqual(['create', 'delete', 'read', 'update']);
    },
    RUN_CASE_MS,
  );

  it(
    'cut down after the dry run: the real run refuses, with the confirmation too',
    async () => {
      const dry = await preview(b);
      expect(accessOf(dry).roleDefinitionsChanged).toEqual([]);
      await publish(b, [...model(), role(CUT, READ), ...AT_POINT.slice(3)]);
      for (const confirm of [false, true]) {
        const { runId } = await start(b, dry, confirm);
        const real = await runToEnd(runId);
        expect([real.state, real.errorCode, real.swappedAt]).toEqual([
          'failed',
          'access_review_required',
          null,
        ]);
        expect(accessOf(real).roleDefinitionsChanged).toEqual([listed(CUT, 1, 0)]);
      }
      expect(await actionsOf(b, CUT)).toEqual(['read']);
    },
    RUN_CASE_MS,
  );
});
