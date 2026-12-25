// What comes back is what was confirmed, and a swapped run always ends (docs/DECISIONS.md F12-1 to
// F12-5; findings L4-1 to L4-4 and L4-9). One capture (tag `admin-restore-confirmed`); one tenant
// per case, changed between the preview, the start and the swap. Dropped in `afterAll`.
import { commitVersion, getPublished } from '@erp/config/server';
import { getTenantDb, type JsonObject, TENANT_TABLES, type TenantTableInfo } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runTenantRestoreJob, setRestoreRuntime } from '../../src/jobs/tenant-restore.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { registerRestoreExcludedUsers, registerRestoreReplay } from '../../src/restore/replay.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-confirmed');
const HOOK_MS = 120_000;
const CASE_MS = 120_000;
const TYPE = newId();
const ROLE = newId();
const PAGE = newId();
const BLOCK = newId();
const UNITS = { top: newId(), other: newId(), team: newId() };

const en = (text: string) => ({ en: text });
const ALLOW = { allow: true };
const WIDE = { read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW };
const role = (rule: object) => ({
  id: ROLE,
  kind: 'role',
  key: 'x_clerk',
  rev: 1,
  body: { name: en('Clerk'), grants: {}, rules: { [TYPE]: rule } },
});
const page = (roles?: string[]) => ({
  id: PAGE,
  kind: 'page',
  key: 'x_page',
  rev: 1,
  body: {
    title: en('Page'),
    params: [],
    vars: [],
    root: { id: BLOCK, type: 'text', v: 1, settings: { text: en('Text') } },
    ...(roles ? { roles } : {}),
  },
});
const config = (rule: object, roles?: string[]) => [
  {
    id: TYPE,
    kind: 'record_type',
    key: 'x_thing',
    rev: 1,
    body: { name: en('Thing'), pluralName: en('Things'), storage: 'json' },
  },
  role(rule),
  page(roles),
];

let staff: RestoreStaff;
let late: RestoreTestTenant;
let twice: RestoreTestTenant;
let people: RestoreTestTenant;
let units: RestoreTestTenant;
let ends: RestoreTestTenant;
let guarded: RestoreTestTenant;
let at: Date;
const gone = { tenant: '', user: '' };
const group = newId();

type Q = (text: string, params?: readonly unknown[]) => Promise<Record<string, unknown>[]>;
const platform = <T>(fn: (q: Q) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', (conn) => fn((text, params) => conn.query(text, params ?? [])));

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
const rulesNow = async (t: RestoreTestTenant): Promise<string[]> => {
  const now = await getPublished(getTenantDb(t.tenantId));
  const { objects } = (now?.doc ?? { objects: [] }) as unknown as {
    objects: { id: string; body: JsonObject }[];
  };
  const rules = objects.find((o) => o.id === ROLE)?.body.rules as Record<string, object>;
  return Object.keys(rules[TYPE] ?? {}).sort();
};

async function addMember(tenantId: string, roleName: string): Promise<string> {
  const user = newId();
  await platform(async (q) => {
    await q(`insert into auth."user" (id, name, email) values ($1::uuid, 'Person', $2)`, [
      user,
      `p.${user}@restore-confirmed.test`,
    ]);
    await q(
      `insert into auth.member (id, organization_id, user_id, role, created_at)
       values ($1::uuid, $2::uuid, $3::uuid, $4, now())`,
      [newId(), tenantId, user, roleName],
    );
  });
  return user;
}
const removeMember = (tenantId: string, user: string) =>
  platform((q) =>
    q('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
      tenantId,
      user,
    ]),
  );
const membersOf = async (tenantId: string): Promise<Record<string, string>> => {
  const rows = await platform((q) =>
    q('select user_id::text as u, role from auth.member where organization_id = $1::uuid', [
      tenantId,
    ]),
  );
  return Object.fromEntries(rows.map((r) => [String(r.u), String(r.role)]));
};

let ahead = 0;
const engine = (extra: Partial<AdvanceOptions> = {}): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
    ...extra,
  };
};
async function runToEnd(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<RestoreRun> {
  for (let n = 0; n < 20; n++) {
    const step = await advanceRun(runId, engine(extra));
    if (step.done || step.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}
async function runToSwap(runId: string, extra: Partial<AdvanceOptions> = {}): Promise<void> {
  for (let n = 0; n < 400; n++) {
    const run = (await loadRestoreRun(runId)) as RestoreRun;
    if (run.state === 'swapping') return;
    expect(run.errorCode).toBeNull();
    await advanceRun(runId, engine({ budgetMs: 0, ...extra }));
  }
  throw new Error('the run did not reach its swap');
}
async function preview(
  t: RestoreTestTenant,
  extra: Partial<AdvanceOptions> = {},
): Promise<RestoreRun> {
  const { runId } = await requestRun(
    { tenantId: t.tenantId, at: at.toISOString(), reason: 'confirmed access test' },
    staff.actor(),
    { source: kit.source },
  );
  const run = await runToEnd(runId, extra);
  expect([run.state, run.errorCode]).toEqual(['done', null]);
  return run;
}
const start = async (t: RestoreTestTenant, dry: RestoreRun, options: object = {}) =>
  (
    await requestRun(
      { previewRunId: dry.id, confirmSubdomain: t.subdomain, ...options },
      staff.actor(),
      { source: kit.source },
    )
  ).runId;
const ended = (run: RestoreRun) => [run.state, run.errorCode, run.swappedAt];
const REFUSED = ['failed', 'access_review_required', null];
const accessOf = (run: RestoreRun) => run.report.access as Record<string, unknown>;

const placeTeam = (t: RestoreTestTenant, parent: string) =>
  onTenant(t.tenantId, async (q) => {
    await q('update tenant.org_units set parent_id = $3::uuid where tenant_id = $1 and id = $2', [
      t.tenantId,
      UNITS.team,
      parent,
    ]);
    await q(
      `delete from tenant.org_unit_closure
        where tenant_id = $1::uuid and descendant_id = $2::uuid and depth > 0`,
      [t.tenantId, UNITS.team],
    );
    await q('insert into tenant.org_unit_closure values ($1, $2, $3, 1)', [
      t.tenantId,
      parent,
      UNITS.team,
    ]);
  });

beforeAll(async () => {
  await kit.cleanUp();
  [staff, late, twice, people, units, ends, guarded] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('cl'),
    seedRestoreTenant('ct'),
    seedRestoreTenant('cp'),
    seedRestoreTenant('cu'),
    seedRestoreTenant('ce'),
    seedRestoreTenant('cg'),
  ]);
  for (const t of [late, twice, units]) await publish(t, config(WIDE));
  await onTenant(units.tenantId, async (q) => {
    for (const id of Object.values(UNITS)) {
      await q(
        `insert into tenant.org_units (tenant_id, id, kind, name)
         values ($1::uuid, $2::uuid, 'team', '{"en":"Unit"}')`,
        [units.tenantId, id],
      );
      await q('insert into tenant.org_unit_closure values ($1, $2, $2, 0)', [units.tenantId, id]);
    }
  });
  await placeTeam(units, UNITS.top);
  gone.user = await addMember(people.tenantId, 'admin');
  await onTenant(guarded.tenantId, (q) =>
    q(
      `insert into tenant.user_groups (tenant_id, id, key, name)
       values ($1::uuid, $2::uuid, 'g', '{"en":"Group"}')`,
      [guarded.tenantId, group],
    ),
  );
  const takenAt = new Date(Date.now() - 120_000);
  at = new Date(takenAt.getTime() + 30_000);
  await kit.capture(takenAt);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('what came after the look of the counting phase', () => {
  it(
    'a role cut down while the run waits for the command: the swap refuses it',
    async () => {
      const dry = await preview(late);
      const runId = await start(late, dry);
      await runToSwap(runId);
      let slow = true;
      const off = registerRestoreReplay({
        name: 'test.confirmed.slow',
        run: async (tx) => {
          if (slow && tx.tenantId === late.tenantId) await tx.query('select pg_sleep(4)');
        },
      });
      const limit = process.env.TENANT_TX_LIMIT_MS;
      try {
        process.env.TENANT_TX_LIMIT_MS = '2000';
        expect((await runToEnd(runId)).state).toBe('needs_command');
      } finally {
        if (limit === undefined) delete process.env.TENANT_TX_LIMIT_MS;
        else process.env.TENANT_TX_LIMIT_MS = limit;
        slow = false;
        off();
      }
      await publish(late, config({ read: ALLOW }));
      const run = await runToEnd(runId);
      expect(ended(run)).toEqual(REFUSED);
      expect(run.report.notConfirmed).toEqual([expect.stringMatching(`^role:${ROLE}:`)]);
      expect(await rulesNow(late)).toEqual(['read']);
    },
    CASE_MS,
  );

  it(
    'a role cut down once more after the preview named it: refused with the confirmation',
    async () => {
      await publish(twice, config({ read: ALLOW, update: ALLOW }));
      const dry = await preview(twice);
      await publish(twice, config({ read: ALLOW }));
      const run = await runToEnd(await start(twice, dry, { confirmAccessChanges: true }));
      expect(ended(run)).toEqual(REFUSED);
      expect(await rulesNow(twice)).toEqual(['read']);
    },
    CASE_MS,
  );
});

describe('a person removed after the preview', () => {
  it(
    'does not come back with restoreRemovedAccess, not even when removed just before the swap',
    async () => {
      const dry = await preview(people);
      await removeMember(people.tenantId, gone.user);
      const run = await runToEnd(await start(people, dry, { restoreRemovedAccess: true }));
      expect(ended(run)).toEqual(REFUSED);
      expect(await membersOf(people.tenantId)).toEqual({ [people.ownerId]: 'owner' });

      // The new preview names the person, so the start gives the membership back.
      const next = await preview(people);
      expect(accessOf(next).giveBack).toEqual([`member:${gone.user}:admin`]);
      const second = await runToEnd(await start(people, next, { restoreRemovedAccess: true }));
      expect([second.state, second.errorCode]).toEqual(['done', null]);
      expect((await membersOf(people.tenantId))[gone.user]).toBe('admin');
    },
    CASE_MS,
  );
});

describe('a unit moved and a page closed since the restore point', () => {
  it(
    'are in the preview, asked for at the start, and refused when they move again',
    async () => {
      await placeTeam(units, UNITS.other);
      await publish(units, config(WIDE, [ROLE]));
      const dry = await preview(units);
      expect(accessOf(dry)).toMatchObject({
        tenantRolesChanged: [],
        roleDefinitionsChanged: [],
        orgUnitsChanged: [UNITS.team],
        configAccessChanged: [{ kind: 'page', id: PAGE }],
      });
      await expect(start(units, dry)).rejects.toMatchObject({ code: 'access_review_required' });

      const runId = await start(units, dry, { confirmAccessChanges: true });
      await runToSwap(runId);
      const root = newId();
      await onTenant(units.tenantId, async (q) => {
        await q(
          `insert into tenant.org_units (tenant_id, id, kind, name)
           values ($1::uuid, $2::uuid, 'team', '{"en":"Root"}')`,
          [units.tenantId, root],
        );
        await q('insert into tenant.org_unit_closure values ($1, $2, $2, 0), ($1, $2, $3, 2)', [
          units.tenantId,
          root,
          UNITS.team,
        ]);
      });
      expect(ended(await runToEnd(runId))).toEqual(REFUSED);

      const again = await preview(units);
      const run = await runToEnd(await start(units, again, { confirmAccessChanges: true }));
      expect([run.state, run.errorCode]).toEqual(['done', null]);
    },
    CASE_MS,
  );
});

describe('a run past its swap', () => {
  it(
    'ends with the feature off and the copy gone, sees who joined since, and leaves an owner',
    async () => {
      const dry = await preview(ends);
      const runId = await start(ends, dry);
      await runToSwap(runId);
      let stop = true;
      const off = registerRestoreExcludedUsers(async (ctx) => {
        if (stop && ctx.tenantId === ends.tenantId) throw new Error('stopped');
        return [];
      });
      await expect(advanceRun(runId, engine())).rejects.toThrow();
      expect((await loadRestoreRun(runId))?.state).toBe('auth');
      stop = false;
      off();

      const joined = await addMember(ends.tenantId, 'member');
      const heir = await addMember(ends.tenantId, 'owner');
      await removeMember(ends.tenantId, ends.ownerId);
      expect(await kit.dropRunCopies()).toBeGreaterThan(0);

      const before = setRestoreRuntime({ source: kit.source });
      try {
        // The tenant's plan does not hold `tenant_restore`.
        const eventId = newId();
        for (let n = 0; n < 5; n++) {
          await runTenantRestoreJob({
            tenantId: ends.tenantId,
            attempt: 1,
            lastAttempt: true,
            signal: new AbortController().signal,
            event: { id: eventId, topic: 'test', payload: { runId }, createdAt: new Date() },
          } as unknown as JobContext);
          if ((await loadRestoreRun(runId))?.state === 'done') break;
        }
      } finally {
        setRestoreRuntime(before);
      }
      const run = (await loadRestoreRun(runId)) as RestoreRun;
      expect([run.state, run.errorCode]).toEqual(['done', null]);
      expect(await membersOf(ends.tenantId)).toEqual({ [heir]: 'owner' });
      expect(accessOf(run)).toMatchObject({ ownersKept: [heir], membersRemoved: [joined] });
      expect(run.sourceRef.accessPoint).toBeUndefined();
    },
    CASE_MS,
  );
});

describe('a guard table', () => {
  it(
    'changed between the check and the swap refuses the swap',
    async () => {
      const groups = TENANT_TABLES.user_groups as TenantTableInfo;
      const manifest = { ...TENANT_TABLES, user_groups: { ...groups, restore: 'guard' as const } };
      const dry = await preview(guarded, { manifest });
      const runId = await start(guarded, dry);
      await runToSwap(runId, { manifest });
      const rename = `update tenant.user_groups set key = 'later' where tenant_id = $1::uuid`;
      await onTenant(guarded.tenantId, (q) => q(rename, [guarded.tenantId]));
      const run = await runToEnd(runId, { manifest });
      expect(ended(run)).toEqual(['failed', 'changed_since:user_groups', null]);
      const [row] = await onTenant(guarded.tenantId, (q) =>
        q('select key from tenant.user_groups where tenant_id = $1::uuid', [guarded.tenantId]),
      );
      expect(row?.key).toBe('later');
    },
    CASE_MS,
  );
});
