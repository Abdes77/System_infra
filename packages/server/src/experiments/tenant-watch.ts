// The watch of one open test of a tenant (design part 43, 5.6 and 7.6): its rows are read, the rules say
// the next move (`lookAtTest` in watch-input.ts), and it is made in one change of the tenant with the
// `rev` that was read. The steps `returns` and `watch` of the hourly job (steps/) say which tests are
// looked at, and when; the platform's home is packages/server-admin/src/experiments/watch.ts.
//
// Mode, list, switches and the counted refusals are rows of the platform. When it cannot be read nothing
// is decided; a wanted return needs nothing of it. What staff have to hear that no index row says is
// counted there under two reserved codes (`tell`), after the commit of the tenant.
//
// The hourly job runs in every billing stage (`jobs/accounts.ts`). While the account is not open (stage
// `restricted` or `shut`, or a tenant that is not active) tests count as switched off here: no winner is
// applied, no test ends and its days stand still; a wanted return goes first all the same. Nobody
// confirms a test then, so after 3 hours the guard gives the old version: no winner stays unwatched.
import { type Actor, commitChange, ForbiddenError, platformApi, type TenantDb } from '@erp/db';
import { type Move, refusalsToJudge } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import { accountOpen } from '@erp/jobs';
import { withinDeadline } from '../deadline.ts';
import type { ApplyRecord } from './apply-fns.ts';
import type { By } from './by.ts';
import { ExperimentError, hasMovedOn } from './errors.ts';
import { isInUse } from './gates.ts';
import { type TestKind, testKind } from './kinds.ts';
import { dropMove, watchedUntil } from './moves.ts';
import { type Policy, policyOf, tenantOff } from './policy.ts';
import { isOpen, type TestRow } from './row.ts';
import { standingApply } from './tenant-applies.ts';
import {
  applyTenantVersion,
  declineTenantTest,
  endTenantApplied,
  returnTenantTest,
  waitTenantTest,
} from './tenant-apply.ts';
import {
  type Commit,
  commitMove,
  endOf,
  findTenantTest,
  locked,
  lockedForUse,
  moveStored,
  mustBeAllowed,
  mustBeOf,
  NothingToWrite,
  readerOver,
  stopTenantTest,
  testObject,
} from './tenant-store.ts';
import { keptTenantVerdictOf } from './tenant-verdict.ts';
import {
  BY_FIGURES,
  CHANGED_MEANWHILE,
  type CodedEvent,
  eventsLike,
  type Looked,
  lookAtTest,
  noteAfter,
  stateSince,
  WATCHED_EVENTS,
  type Watched,
  type WatchMoves,
} from './watch-input.ts';

const WATCH: By = { origin: 'watch' };
/** The platform, and the figures of a test, that answer nothing for so long do not answer. */
const ANSWER_MS = 2_000;
/** What was not told so long after it happened, the look that found it did not tell: it failed or died. */
const UNTOLD_MS = 10 * 60_000;

/**
 * The winner of staff turned worse, and something else in use that blocked an undo, or an apply: of that one
 * version `a` is told, which is in use no more, because no winner came into use.
 */
type Told = 'engine.worse' | 'engine.undo_blocked';
/** Whose test it is and which version won. */
type Winner = Pick<TestRow, 'id' | 'kind'> & { winner: VersionKey | null };

/** The code of an `off` note that no switch of staff caused. */
const NOT_OPEN = 'account_not_open';

/** Mode, limits and switches of a kind for one tenant; `off` too while its account is not open. */
export interface TenantPolicy extends Pick<Policy, 'mode' | 'limits' | 'off'> {
  isAccountOpen: boolean;
  offCode: string | null;
}

/** Whose tests are looked at, and how: a job hands over `commitIn` and policies it read once. */
export interface TenantWatch {
  db: TenantDb;
  /** The system: `mustBeSystem`. */
  actor: Actor;
  commit?: Commit;
  policy(kind: string): Promise<TenantPolicy>;
}

/**
 * How a step of a job that makes many changes makes one. As by `ctx.commit` it is refused once the run was
 * cut off, also one under way. But it does not say that the job is done: a later step may still fail and
 * must then be tried again, and a run that asks for another must get it.
 */
export const commitIn =
  ({ db, signal }: { db: TenantDb; signal: AbortSignal }): Commit =>
  async (change) => {
    signal.throwIfAborted();
    return commitChange(db, {
      ...change,
      events: (result) => {
        signal.throwIfAborted();
        return change.events(result);
      },
    });
  };

/** Whether the tenant may write, as the runner of the jobs asks it; a tenant nobody knows may not. */
async function isAccountOpenNow(tenantId: string): Promise<boolean> {
  const api = platformApi();
  const runtime = await api.tenant_runtime(tenantId);
  if (runtime === null) return false;
  const { stage } = await api.billing_stage(tenantId);
  return accountOpen({ status: runtime.status, stage });
}

/** Read now, or an error when the platform does not answer. */
export async function tenantPolicyNow(kind: string, tenantId: string): Promise<TenantPolicy> {
  const opts = { fresh: true, withinMs: ANSWER_MS };
  const [{ mode, limits, off }, own, isAccountOpen] = await Promise.all([
    policyOf(kind, opts),
    tenantOff(kind, tenantId, opts),
    withinDeadline(isAccountOpenNow(tenantId), ANSWER_MS),
  ]);
  const isSwitchedOff = off || own.off;
  return {
    ...{ mode, limits, isAccountOpen },
    off: isSwitchedOff || !isAccountOpen,
    offCode: isSwitchedOff || isAccountOpen ? null : NOT_OPEN,
  };
}

/** Counts one event for the alerts of staff, which read rows of the platform only; it is no refusal. */
export async function tell(
  tenantId: string,
  { id, kind, winner }: Winner,
  code: Told,
): Promise<void> {
  if (winner === null) return;
  const counted = platformApi().experiment_touch(kind, id, winner, code, false, tenantId);
  await withinDeadline(counted, ANSWER_MS);
}

/** What the platform counted for a test since `day`. */
const countsOf = async (tenantId: string, testId: string, day: string) =>
  (await withinDeadline(
    platformApi().experiment_touch_counts(tenantId, testId, day),
    ANSWER_MS,
  )) as Watched['touches'];

const toldOf = (counted: Watched['touches'], code: Told): number =>
  counted.reduce((sum, row) => (row.code === code ? sum + row.refused : sum), 0);

/** Before this moment an event should have been told. */
export const untoldBefore = (now: Date): Date => new Date(now.getTime() - UNTOLD_MS);

/**
 * Tells that something else in use blocked an undo or an apply, unless that was told since `day`, the day on which
 * the test ended.
 */
export async function tellBlocked(tenantId: string, test: Winner, day: string): Promise<void> {
  const counted = await countsOf(tenantId, test.id, day);
  if (toldOf(counted, 'engine.undo_blocked') === 0)
    await tell(tenantId, test, 'engine.undo_blocked');
}

/** For how long an end that nobody told is looked for. */
const TELL_MS = 48 * 60 * 60_000;
export const tellSince = (now: Date): Date => new Date(now.getTime() - TELL_MS);

/** The tests `e` that the watch ended between `$2` and `$3` because something else was in use. */
export const BLOCKED_ENDS = `(e.state = 'ended' and e.outcome_code in ('undo_blocked', 'changed_since')
  and e.ended_at between $2::timestamptz and $3::timestamptz
  and exists (
    select 1 from tenant.experiment_events v
     where v.tenant_id = e.tenant_id and v.test_id = e.id
       and v.event = 'stopped' and v.origin = 'watch'))`;
/** The UTC day on which the test `e` ended. */
export const ENDED_ON = `to_char(e.ended_at at time zone 'UTC', 'YYYY-MM-DD')`;

/**
 * Tells of each such end of the last two days that nobody told yet. For the closing of a tenant whose own job, the
 * step `watch`, does not run any more; called again it tells what an earlier call could not.
 */
export async function tellBlockedEnds(db: TenantDb, now: Date): Promise<void> {
  const ends = await db.read((tx) =>
    tx.query<{ id: string; kind: string; winner: VersionKey | null; day: string }>(
      `select e.id::text as id, e.kind, e.winner, ${ENDED_ON} as day from tenant.experiments e
        where e.tenant_id = $1::uuid and ${BLOCKED_ENDS} order by e.id`,
      [tx.tenantId, tellSince(now).toISOString(), now.toISOString()],
    ),
  );
  // Without a winner in use it is version `a` that something else took the place of.
  for (const { day, ...test } of ends) {
    await tellBlocked(db.tenantId, { ...test, winner: test.winner ?? 'a' }, day);
  }
}

type Reads = Parameters<Parameters<TenantDb['read']>[0]>[0];

async function eventsOf(
  tx: Reads,
  testId: string,
  names: readonly string[],
): Promise<CodedEvent[]> {
  const rows = await tx.query<{ event: string; code: string | null; at: Date }>(
    `select event, detail ->> 'code' as code, at from tenant.experiment_events
      where tenant_id = $1::uuid and test_id = $2::uuid and event = any($3::text[])
      order by at, id`,
    [tx.tenantId, testId, names],
  );
  return rows.map((row) => ({ ...row, at: row.at.toISOString() }));
}

interface Stored {
  test: TestRow;
  /** The apply that stands. */
  apply: ApplyRecord | null;
  events: CodedEvent[];
}

const stored = (db: TenantDb, testId: string): Promise<Stored | null> =>
  db.read(async (tx) => {
    const found = await findTenantTest(tx, tx.tenantId, testId);
    if (!found) return null;
    const apply = await standingApply(tx, found.id, '');
    // Another process may have taken the winner back between the two statements. The test is over then, and its row
    // says so; one that is still watched really lacks its record.
    const isTakenBack = found.state === 'watching' && apply === null;
    const test = (isTakenBack && (await findTenantTest(tx, tx.tenantId, testId))) || found;
    return { test, apply, events: await eventsOf(tx, test.id, WATCHED_EVENTS) };
  });

/**
 * What the watch has to know beside the row. The units are counted only when a version was refused often
 * enough to be judged.
 */
async function watchedOf(
  db: TenantDb,
  { limits }: TestKind,
  { test, apply, events }: Stored,
): Promise<Watched> {
  const day = stateSince(test, events)?.day;
  const touches = day === undefined ? [] : await countsOf(db.tenantId, test.id, day);
  const units =
    refusalsToJudge(limits, touches).length === 0
      ? []
      : await db.read((tx) =>
          tx.query<{ version: VersionKey; n: number }>(
            `select version, count(*)::int as n from tenant.experiment_units
              where tenant_id = $1::uuid and test_id = $2::uuid and seen_at >= $3::timestamptz
              group by version`,
            [db.tenantId, test.id, `${day}T00:00:00Z`],
          ),
        );
  return {
    apply: apply && { id: apply.id, by: apply.by, winner: apply.version as VersionKey },
    events,
    touches,
    units: Object.fromEntries(units.map(({ version, n }) => [version, n])),
  };
}

type Changes = Pick<TenantWatch, 'db' | 'actor' | 'commit'>;

/** What a change answers that found nothing to write. */
async function unlessNothing<T>(change: Promise<T>): Promise<T | false> {
  try {
    return await change;
  } catch (error) {
    if (error instanceof NothingToWrite) return false;
    throw error;
  }
}

function movesOf({ db, actor, commit }: Changes): WatchMoves {
  const { tenantId } = db;
  const by = 'watch';
  return {
    verdict: ({ id }, now) =>
      withinDeadline(keptTenantVerdictOf({ db, actor, commit }, id, now), ANSWER_MS),
    async note(test, event, detail, now) {
      const decide: Parameters<typeof commitMove>[4] = async (tx) => {
        const row = await locked(tx, tenantId, test.id);
        const last = (await eventsOf(tx, test.id, eventsLike(event))).at(-1);
        const note = noteAfter(row, last, { event, detail, seen: test.rev }, now);
        if (note === null) throw new NothingToWrite(false);
        return { before: row, write: () => ({ moves: [], note }) };
      };
      const change = commitMove(db, actor, event, testObject(test.id), decide, commit);
      const isWritten = (await unlessNothing(change)) !== false;
      if (isWritten && event === 'worse') await tell(tenantId, test, 'engine.worse');
    },
    drop: ({ id, rev }, out, now) =>
      moveStored(db, actor, 'dropped', id, (row) => dropMove(row, out, now, rev), commit),
    waitForStaff: ({ id, rev }, winner, now) =>
      waitTenantTest(db, actor, id, winner, { by, now, rev, commit }),
    apply({ id, kind, subject, rev }, version, now) {
      const input = { kind, subject, testId: id, rev, version, reason: BY_FIGURES };
      return applyTenantVersion(db, actor, { ...input, by: 'ai', commit }, now);
    },
    async endOverChange(kind, { id, rev }, now) {
      const decide: Parameters<typeof commitMove>[4] = async (tx) => {
        const row = await lockedForUse(tx, tenantId, id);
        if (await isInUse(kind, row, readerOver(tx))) throw new NothingToWrite(false);
        return endOf(tx, row, CHANGED_MEANWHILE, { by: WATCH, now, rev });
      };
      const change = commitMove(db, actor, 'stop', testObject(id), decide, commit);
      if ((await unlessNothing(change)) === false) return false;
      await tell(tenantId, { id, kind: kind.key, winner: 'a' }, 'engine.undo_blocked');
      return true;
    },
    async bringBack(test, applyId, code, now) {
      const { rev } = test;
      const answer = await returnTenantTest(db, actor, applyId, code, { now, rev, commit });
      if (answer !== 'done') await tell(tenantId, test, 'engine.undo_blocked');
    },
    async end(test, as, now) {
      const { id, rev } = test;
      const opts = { by, now, rev, commit } as const;
      if (as === 'applied') {
        if (await endTenantApplied(db, actor, id, opts)) return;
        await tell(tenantId, test, 'engine.undo_blocked');
        return;
      }
      if (as === 'declined') return declineTenantTest(db, actor, id, opts);
      return stopTenantTest(db, actor, id, { outcome: as, code: as }, opts);
    },
  };
}

/**
 * The look at a test as it is stored now; `limitsRev`: the list it was decided by. Null: nobody may confirm
 * the test, because it was decided without a list or the account is not open.
 */
export async function lookAtTenantTest(
  watch: TenantWatch,
  testId: string,
  now: Date,
): Promise<Looked & { limitsRev: number | null }> {
  const { db, actor, commit } = watch;
  const found = await stored(db, testId);
  if (found === null) throw new ExperimentError('not_found');
  const { test, apply } = found;
  if (!isOpen(test.state)) return { did: 'stay', isLost: true, limitsRev: null };
  const kind = testKind(test.kind);
  if (!kind) throw new ExperimentError('unknown_kind');
  if (test.returnWanted !== null) {
    // Whatever moved it since, and whether or not the platform answers.
    if (apply === null) throw new ExperimentError('no_apply');
    const opts = { now, commit };
    try {
      const answer = await returnTenantTest(db, actor, apply.id, test.returnWanted, opts);
      if (answer !== 'done') await tell(db.tenantId, test, 'engine.undo_blocked');
    } catch (error) {
      if (!hasMovedOn(error)) throw error;
      return { did: 'stay', isLost: true, limitsRev: null };
    }
    return { did: 'return', isLost: false, limitsRev: null };
  }
  const policy = await watch.policy(kind.key);
  const watched = await watchedOf(db, kind, found);
  const looked = await lookAtTest(movesOf(watch), kind, test, watched, policy, now);
  // A look before this one wrote that the winner is worse, and then did not get to tell it.
  const before = untoldBefore(now).toISOString();
  const worse = watched.events.filter(({ event, at }) => event === 'worse' && at < before).length;
  for (let told = toldOf(watched.touches, 'engine.worse'); told < worse; told += 1) {
    await tell(db.tenantId, test, 'engine.worse');
  }
  return { ...looked, limitsRev: policy.isAccountOpen ? policy.limits.rev : null };
}

/**
 * Confirms the tests that were looked at, for 3 hours, in one change: a tenant's rows are written in no
 * other way, so a run has one audit row and one outbox entry for all of them, and none about a test. The
 * statement asks each row whether the steps before worked for it too: no return is wanted any more, and
 * it was checked against the list it was looked at with. A row that somebody holds is passed by, and
 * looked at first by the next run. The `rev` stays, so staff who look at a test are not refused for it.
 * Answers how many; without one nothing is written.
 */
export async function confirmTenantTests(
  { db, actor, commit = (change) => commitChange(db, change) }: Changes,
  tests: readonly { id: string; limitsRev: number }[],
  now: Date,
): Promise<number> {
  if (tests.length === 0) return 0;
  const confirmed = await unlessNothing(
    commit({
      actor,
      action: 'experiments.confirm',
      object: { kind: 'experiment', id: db.tenantId },
      authorize: async () => mustBeAllowed(actor),
      validate: async (tx) => mustBeOf(db, tx),
      async apply(tx) {
        const rows = await tx.query(
          `with looked_at as (
             select e.id
               from tenant.experiments e
               join unnest($2::uuid[], $3::int[]) as l(id, limits_rev) on l.id = e.id
              where e.tenant_id = $1::uuid
                and e.state in ('running', 'waits', 'watching') and e.watched_by = 'engine'
                and e.return_wanted is null and e.limits_rev = l.limits_rev
              order by e.id
                for update of e skip locked)
           update tenant.experiments e
              set watched_until = $4::timestamptz
             from looked_at
            where e.tenant_id = $1::uuid and e.id = looked_at.id
           returning 1`,
          [
            tx.tenantId,
            tests.map(({ id }) => id),
            tests.map(({ limitsRev }) => limitsRev),
            watchedUntil('tenant', now),
          ],
        );
        if (rows.length === 0) throw new NothingToWrite(false);
        return rows.length;
      },
      audit: (confirmed) => ({ confirmed }),
      events: (confirmed) => [{ topic: 'experiments.confirm', payload: { confirmed } }],
    }),
  );
  return confirmed || 0;
}

/** Every move of the watch is one of the system: with a staff member it would be his. */
function mustBeSystem({ userId, staffId }: Actor): void {
  if (userId !== null || staffId !== null) throw new ForbiddenError();
}

/**
 * What one tick does with one test; the hourly job and a kind may call it. It looks at the open test and
 * makes its next move; answers what was done, `stay` also when somebody else was first. When the platform
 * cannot be read it throws, but for a wanted return. It confirms nothing: that is the last thing the step
 * `watch` of the job does. It opens changes of its own: never call it inside an open transaction.
 */
export async function watchTenantTest(
  db: TenantDb,
  actor: Actor,
  testId: string,
  now: Date,
  commit: Commit = (change) => commitChange(db, change),
): Promise<Move['do']> {
  mustBeSystem(actor);
  const policy = (kind: string) => tenantPolicyNow(kind, db.tenantId);
  return (await lookAtTenantTest({ db, actor, commit, policy }, testId, now)).did;
}
