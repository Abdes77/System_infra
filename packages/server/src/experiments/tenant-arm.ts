// The ways to ask which version of a tenant's own thing does an act (design part 43, 7.3): the guard
// (guard-run.ts) over the open tests of one tenant. Nothing here writes a unit.
import type { TenantDb } from '@erp/db';
import {
  type Draw,
  drawTestUnit,
  type Json,
  type OpenTest,
  type PageAnswer,
} from '@erp/experiments';
import { tenantTakesPart } from './arm.ts';
import { type Arm, type GuardHome, runGuard, runGuardForPage } from './guard-run.ts';
import { keptReads, type ReadOpts } from './kept.ts';
import { type OpenTests, openTenantTests } from './open.ts';
import { tenantOff } from './policy.ts';
import { takesNewUnits } from './tenant-units.ts';
import { reportTouch, type Touch } from './touch.ts';
import { checkUnits } from './unit-name.ts';

/** What both ways read. A `tenantId` that is not the one of `db` is a mistake of the caller. */
function tenantHome(db: TenantDb, kind: string, tenantId: string) {
  if (tenantId !== db.tenantId) {
    throw new TypeError('the version of a tenant: `tenantId` is not the tenant of `db`');
  }
  return {
    read: { scope: 'tenant', tenantId, db },
    tests: (opts) => openTenantTests(db, opts),
    // Asked at every act, whatever the start of the test did.
    switchedOff: (opts) => tenantOff(kind, tenantId, opts),
    takesPart: (opts) => tenantTakesPart(tenantId, opts),
  } satisfies Partial<GuardHome>;
}

/**
 * The open tests for a unit that was drawn in `stage`. A stage that the list kept here does not have
 * was begun elsewhere since: the list is read now, else the unit would be drawn a second time, maybe
 * into a version that is out. Both reads together have the time of one.
 */
async function testsWithStage(
  db: TenantDb,
  { kind, subject, stage }: { kind: string; subject: string; stage: number | undefined },
  opts: ReadOpts,
): Promise<OpenTests> {
  const begun = performance.now();
  const tests = await openTenantTests(db, opts);
  const isAbout = (test: OpenTest) => test.kind === kind && test.subject === subject;
  const newest = tests.find(isAbout)?.stages.at(-1);
  if (stage === undefined || !newest || stage <= newest.no) return tests;
  const { withinMs } = opts;
  const left = withinMs === undefined ? {} : { withinMs: withinMs - (performance.now() - begun) };
  return openTenantTests(db, { ...opts, ...left, fresh: true });
}

/**
 * Which version of the tenant's own thing may do this act, in which version the unit counts, and in
 * which stage with which share it was drawn. As `armFor` it says no by the version in use or `none`,
 * never by an error; only a mistake of the caller is a `TypeError`.
 *
 * It notes no unit. The caller does, when `counts` is not null, with
 * `noteTenantUnits(tx, testId, [{ unit, version: counts, stage, seenAt }])` in the change that holds
 * what the version did, and goes on with `stored` of its answer: that version and stage hold, and a
 * unit that is missing there was not noted. Only a version this function answered may act: `stored` is
 * no leave for one that was not asked for here, it may be out. Then the caller keeps the stage of
 * `stored` beside the unit and hands it over from now on: a unit with a stage of the test is a known
 * one, any other is drawn anew and only while the test takes new units. A refusal that drops a version
 * is written here, in a change of its own: call this before the caller's change opens, never inside an
 * open transaction.
 */
export async function tenantArmFor(
  db: TenantDb,
  input: {
    /** The tenant of `db`. */
    tenantId: string;
    kind: string;
    subject: string;
    /** Null: nobody is known, or gave no consent. They get the version in use and are not counted. */
    unit: string | null;
    act: string;
    /** What the caller knows of the act. */
    facts?: Json;
    /** The stage the caller kept beside the unit, with the `testId` it is of: never one of an earlier test. */
    stage?: number;
  },
): Promise<Arm & { stage: number | null; share: number | null }> {
  const { tenantId, kind, subject, unit, act, facts, stage } = input;
  const home = tenantHome(db, kind, tenantId);
  checkUnits(unit);
  let drawn: Draw | null = null;
  const arm = await runGuard(
    { kind, subject, act, facts },
    {
      ...home,
      tests: (opts) => testsWithStage(db, { kind, subject, stage }, opts),
      takesPart: async (opts) => (unit === null ? { takesPart: false } : home.takesPart(opts)),
      draw: async (test, now) => {
        if (unit === null) return null;
        drawn = drawTestUnit(test, { unit, stage }, takesNewUnits(test, now.getTime()));
        return drawn?.version ?? null;
      },
    },
  );
  const counted = arm.counts === null ? null : (drawn as Draw | null);
  return { ...arm, stage: counted?.stage ?? null, share: counted?.share ?? null };
}

/** The refusals this process reported for pages, each kept for 10 seconds; one that failed is not. */
const reported = keptReads<{ reported: string }>();

const reportOnce = (db: TenantDb, subject: string, touch: Touch, now: Date) => {
  const { kind, test, key, answer } = touch;
  return reported(JSON.stringify([db.tenantId, kind, subject, test?.id, key, answer.code]), {
    name: 'experiments.arm:page_touch',
    what: `the answer to a touch of the kind "${kind}" was`,
    read: async () => ({ reported: await reportTouch({ scope: 'tenant', db }, touch, now) }),
  });
};

/**
 * What the guard allows for the act `use`, for a page that is made or kept near the visitor: until
 * `validUntil`, 10 seconds after the oldest read behind it at the latest, the page gives with `pageArm` what this
 * answer holds, and asks again. For a paused, returning or switched off test, and for a tenant
 * without the feature, that is `a` alone. The page's server notes the unit as with `tenantArmFor`.
 *
 * `testId` IS FOR THAT SERVER: it must not reach the visitor, who is never told that a test runs. A
 * refusal is reported once in 10 seconds, in a change of its own: never call this inside an open
 * transaction. Only a `tenantId` that is not the one of `db` is an error, a `TypeError`.
 */
export async function tenantArmsFor(
  db: TenantDb,
  { tenantId, kind, subject }: { tenantId: string; kind: string; subject: string },
): Promise<PageAnswer> {
  return runGuardForPage(
    { kind, subject, act: 'use' },
    {
      ...tenantHome(db, kind, tenantId),
      // Never asked: the page draws.
      draw: async () => null,
      report: (touch, now) => reportOnce(db, subject, touch, now),
    },
  );
}
