// The replay hook `voice.keep_recordings.off` (track TAS3, autobuild/SPEC.md Q46.77): after a
// tenant restore the workspace keeps no voice recordings until it decides so again. One capture
// (tag `admin-restore-voice`) and one real run of A, whose restore point holds the setting
// switched on: it ends `false` with a higher version, A's other settings are the restore point's
// and B's rows are untouched. The other stored values are given to the hook alone, in a change of
// the admin role as the swap makes one.
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '@erp/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerTenantRestoreJob } from '../../src/jobs/tenant-restore.ts';
import {
  type AdvanceOptions,
  advanceRun,
  loadRestoreRun,
  type RestoreRun,
  requestRun,
} from '../../src/restore/engine.ts';
import { restoreReplays } from '../../src/restore/replay.ts';
import { registerVoiceRestoreReplay, VOICE_KEEP_OFF } from '../../src/restore/voice.ts';
import {
  type RestoreStaff,
  type RestoreTestTenant,
  restoreKit,
  restoreStaffOwner,
  seedRestoreTenant,
} from './support.ts';
import { appliedEntries, onTenant } from './swap-support.ts';

const kit = restoreKit('admin-restore-voice');
const HOOK_MS = 120_000;
const RUN_CASE_MS = 120_000;
const REASON = `voice-restore-${newId().slice(-10)} restore`;

let staff: RestoreStaff;
let a: RestoreTestTenant;
let b: RestoreTestTenant;
let at: Date;

let ahead = 0;
const engine = (): AdvanceOptions => {
  ahead += 61_000;
  const offset = ahead;
  return {
    leaseOwner: newId(),
    now: () => new Date(Date.now() + offset),
    source: kit.source,
    objectStore: null,
    budgetMs: 20_000,
  };
};

async function runToEnd(runId: string): Promise<RestoreRun> {
  for (let i = 0; i < 20; i++) {
    const res = await advanceRun(runId, engine());
    if (res.done || res.state === 'needs_command') break;
  }
  return (await loadRestoreRun(runId)) as RestoreRun;
}

/** Stores a value (undefined: a reset one) of a setting at a version. */
const put = (tenantId: string, module: string, key: string, value: unknown, version: number) =>
  onTenant(tenantId, (q) =>
    q(
      `insert into tenant.module_settings (tenant_id, module, key, value, cleared_at, version)
       values ($1::uuid, $2, $3, $4::jsonb,
               case when $4::jsonb is null then now() end, $5)
       on conflict (tenant_id, module, key) do update
          set value = excluded.value, cleared_at = excluded.cleared_at,
              version = excluded.version`,
      [tenantId, module, key, value === undefined ? null : JSON.stringify(value), version],
    ),
  );

/** The tenant's settings: `<module> <key>` to the whole row, with its `xmin` when asked. */
async function settingsOf(tenantId: string, xmin = false) {
  const rows = await onTenant(tenantId, (q) =>
    q(
      `select s.module || ' ' || s.key as name, to_jsonb(s) as row, s.xmin::text as x
         from tenant.module_settings s where s.tenant_id = $1::uuid`,
      [tenantId],
    ),
  );
  return Object.fromEntries(
    rows.map((r) => [
      String(r.name),
      { ...(r.row as Record<string, unknown>), ...(xmin ? { x: r.x } : {}) },
    ]),
  );
}

const KEEP = `${ASSISTANT_MODULE} ${VOICE_KEEP_RECORDINGS}`;
/** Settings the hook must leave alone: another key of the module, the same key of another. */
const NEIGHBOURS: [string, string, unknown][] = [
  [ASSISTANT_MODULE, 'voice.other', true],
  ['shell', VOICE_KEEP_RECORDINGS, true],
  ['shell', 'navigation.desktop', 'both'],
];

let aPoint: Awaited<ReturnType<typeof settingsOf>>;
let bBefore: Awaited<ReturnType<typeof settingsOf>>;

beforeAll(async () => {
  await kit.cleanUp();
  // As the staff worker does; a second registration changes nothing.
  registerTenantRestoreJob();
  registerTenantRestoreJob();
  registerVoiceRestoreReplay();
  [staff, a, b] = await Promise.all([
    restoreStaffOwner(),
    seedRestoreTenant('va'),
    seedRestoreTenant('vb'),
  ]);
  const takenAt = new Date(Date.now() - 180_000);
  at = new Date(takenAt.getTime() + 30_000);
  // At the point: both workspaces keep recordings, among other settings.
  for (const tenant of [a, b]) {
    await put(tenant.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS, true, 3);
    for (const [module, key, value] of NEIGHBOURS)
      await put(tenant.tenantId, module, key, value, 2);
  }
  aPoint = await settingsOf(a.tenantId);
  await kit.capture(takenAt);
  // Since: A switched keeping off, and its navigation.
  await put(a.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS, false, 4);
  await put(a.tenantId, 'shell', 'navigation.desktop', 'side', 3);
  bBefore = await settingsOf(b.tenantId, true);
}, HOOK_MS);

afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await kit.cleanUp();
  expect(await kit.leftovers()).toEqual([]);
}, HOOK_MS);

describe('keeping voice recordings after a tenant restore', () => {
  it('the restore job registers the hook, once', () => {
    expect(restoreReplays().map((h) => h.name)).toEqual([
      'intake.stop',
      'knowledge.audience',
      'preparation.erasures',
      VOICE_KEEP_OFF,
    ]);
    expect(VOICE_KEEP_OFF).toBe('voice.keep_recordings.off');
  });

  it(
    'a restore point with keeping on ends with it off at a higher version, and nothing else changed',
    async () => {
      const dry = await requestRun(
        { tenantId: a.tenantId, at: at.toISOString(), reason: REASON },
        staff.actor(),
        { source: kit.source },
      );
      const preview = await runToEnd(dry.runId);
      expect([preview.state, preview.errorCode]).toEqual(['done', null]);
      const { runId } = await requestRun(
        { previewRunId: dry.runId, confirmSubdomain: a.subdomain, confirmAccessChanges: true },
        staff.actor(),
        { source: kit.source },
      );
      const run = await runToEnd(runId);
      expect([run.state, run.errorCode]).toEqual(['done', null]);

      // The swap gives every restored setting one version above the greatest live one (KR3-2: 4
      // before, so 5); the hook then changes the one row, which counts on from there.
      const raised = Object.fromEntries(
        Object.entries(aPoint).map(([name, row]) => [name, { ...row, version: 5 }]),
      );
      expect(await settingsOf(a.tenantId)).toEqual({
        ...raised,
        [KEEP]: { ...aPoint[KEEP], value: false, version: 6 },
      });
      expect(aPoint[KEEP]).toMatchObject({ value: true, version: 3 });
      expect(await settingsOf(b.tenantId, true)).toEqual(bBefore);

      const [detail] = (await appliedEntries(a.tenantId, runId)) as { replays: string[] }[];
      expect(detail?.replays).toContain(VOICE_KEEP_OFF);
    },
    RUN_CASE_MS,
  );
});

describe('the hook alone', () => {
  const runHook = (tenantId: string) =>
    commitChange(getTenantDb(tenantId, 'admin'), {
      actor: staffActor(),
      action: 'test.voice.hook',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const hook = restoreReplays().find((h) => h.name === VOICE_KEEP_OFF);
        await hook?.run(tx, { runId: newId(), tenantId, at }, undefined);
        return null;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.voice.hook', payload: {} }],
    });
  const staffActor = () => ({ userId: null, staffId: staff.staffId, requestId: newId() });

  it('sets any stored value that is not false to false', async () => {
    for (const [value, version] of [
      [true, 1],
      ['true', 5],
      [{ on: true }, 7],
    ] as [unknown, number][]) {
      await put(b.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS, value, version);
      const before = await settingsOf(b.tenantId);
      await runHook(b.tenantId);
      expect(await settingsOf(b.tenantId)).toEqual({
        ...before,
        [KEEP]: { ...before[KEEP], value: false, version: version + 1 },
      });
    }
  });

  it('leaves false, a reset value and a workspace without the row as they are', async () => {
    for (const value of [false, undefined]) {
      await put(b.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS, value, 9);
      const before = await settingsOf(b.tenantId, true);
      expect(before[KEEP]).toMatchObject({ value: value ?? null, version: 9 });
      await runHook(b.tenantId);
      expect(await settingsOf(b.tenantId, true)).toEqual(before);
    }
    await onTenant(b.tenantId, (q) =>
      q(
        `delete from tenant.module_settings
          where tenant_id = $1::uuid and module = $2 and key = $3`,
        [b.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS],
      ),
    );
    const without = await settingsOf(b.tenantId, true);
    await runHook(b.tenantId);
    expect(await settingsOf(b.tenantId, true)).toEqual(without);
    expect(Object.keys(without)).toHaveLength(NEIGHBOURS.length);
  });
});
