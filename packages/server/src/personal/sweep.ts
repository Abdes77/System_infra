// One run of the daily sweep of the personal layer (autobuild/SPEC.md Q47.9; docs/design/part-47.md
// section 7): the tenant's users by oldest `swept_at`. Who is no member any more is noted, and
// forgotten after 30 days; for a member each part cleans up what they can no longer reach, whatever
// the features, the settings and the switch say: off means kept and still cleaned.
//
// - Reading comes first, outside any write. An error never counts as "gone": a membership that
//   cannot be read ends the run by a throw; a member whose access cannot be read, or a user one of
//   whose parts throws, is passed and not stamped, and the run throws when it has come to its end,
//   so that the queue tries again and reports it.
// - Finished users are stamped in one change at the end, so a run killed before it is repeated
//   whole. Everything done for a user can be done twice.
// - A run goes on in a next one (`again`) only when that one has less to do: this run finished
//   somebody, or a part wrote something and has more.
// - A member over whom the time runs out before anybody was finished would stand first for ever, and
//   nobody behind them would be swept. So they are moved behind those who wait, by `swept_at`.
//
// So `swept_at` is a user's place in the walk, and is no proof that they were judged then: nothing
// may read it as that. A value is deleted by its own `lost_since` alone (fields-sweep.ts).
import { PERSONAL_LIMITS } from '@erp/config';
import {
  ownRows,
  type PersonalUser,
  platformApi,
  TenantBusyError,
  type TenantWriteTx,
} from '@erp/db';
import { type JobContext, type JobResult, reportableError } from '@erp/jobs';
import { tenantMember } from '../auth/members.ts';
import { type Recipient, recipientAccess } from '../notifications/recipient.ts';
import { personalBatch } from './batch.ts';
import { forgetBatches } from './forget.ts';
import { type SweepPage, type SweepRow, stampSwept, sweepPage, sweepUser } from './makers.ts';
import { PERSONAL_PARTS, type PersonalPartEntry } from './parts.ts';

/** From this time on a run starts nothing new: the runner cuts every job at 20 s. */
export const SWEEP_BUDGET_MS = 12_000;
/** A user stamped less than this ago is left out, so that a chain of runs comes to its end. */
const SWEPT_LATELY_MS = 20 * 3_600_000;
const LOST_MS = PERSONAL_LIMITS.lostDays * 24 * 3_600_000;
const AGAIN: JobResult = { again: { afterSeconds: 1 } };

export interface SweepOptions {
  /** The time the sweep judges by; default: the current one. */
  now?: Date;
  /** Tests only; default `PERSONAL_PARTS`. */
  parts?: readonly PersonalPartEntry[];
  /** Milliseconds after which the run starts nothing new; default `SWEEP_BUDGET_MS`. */
  budgetMs?: number;
  /** Tests only: who says whether a user is a member; default `tenantMember`. */
  memberOf?: (tenantId: string, userId: string) => Promise<unknown>;
}

/**
 * What became of one user. `finished` is stamped, `forgotten` has no row left. The others are not
 * stamped: `failed`; `time`, the budget ran out over their parts; `forgetting`, it ran out over
 * forgetting them, which gets on with each run; `again`, a part wrote something and has more;
 * `not_set_up`, the tenant has no configuration, so nobody's reach can be judged.
 */
type Swept = 'finished' | 'forgotten' | 'failed' | 'time' | 'forgetting' | 'again' | 'not_set_up';

interface Run {
  ctx: JobContext;
  now: Date;
  parts: readonly PersonalPartEntry[];
  until: number;
  memberOf: NonNullable<SweepOptions['memberOf']>;
  /** What failed, by its place and the error's name alone: no user, no text, no number. */
  failures: Set<string>;
}

/** The users of the walk, page by page; the cursor passes those this run did not finish. */
async function* walk(ctx: JobContext, now: Date): AsyncGenerator<SweepRow> {
  const before = new Date(now.getTime() - SWEPT_LATELY_MS);
  let after: SweepRow | null = null;
  let more = true;
  while (more) {
    const cursor: SweepRow | null = after;
    const page: SweepPage = await ctx.db.read((tx) => sweepPage(tx, before, cursor));
    yield* page.rows;
    after = page.rows.at(-1) ?? null;
    more = page.more;
  }
}

/** Notes since when the user is gone, or with null that they are back. */
async function noteGone({ ctx }: Run, who: PersonalUser, since: Date | null): Promise<void> {
  const own = ownRows('personal_users', who);
  const apply = async (tx: TenantWriteTx) => {
    await tx.query(
      `update tenant.personal_users set gone_since = $3::timestamptz
        where ${own.text} and (gone_since is null) = ($3::timestamptz is not null)`,
      [...own.params, since?.toISOString() ?? null],
    );
  };
  await ctx.commit(personalBatch('mark', apply, { actor: ctx.actor }));
}

/** Notes a failure that is passed over; one that ends the whole run is thrown on. */
function noteFailure(run: Run, place: string, error: unknown): void {
  // A run that was cut off may write nothing more; a tenant without a free place waits its turn.
  if (run.ctx.signal.aborted || error instanceof TenantBusyError) throw error;
  run.failures.add(`${place}: ${reportableError(error, '').name}`);
}

/** What the member can reach now; null when it cannot be read, which is a failure of the user. */
async function accessOf(run: Run, who: PersonalUser): Promise<Recipient | null> {
  const { ctx } = run;
  try {
    const access = await recipientAccess(ctx.db, who.tenantId, who.userId, ctx.actor.requestId);
    if (access === null) run.failures.add('access: none');
    return access;
  } catch (error) {
    noteFailure(run, 'access', error);
    return null;
  }
}

/** Every part's `sweep` for a member. One part that throws does not stop the others. */
async function sweepParts(run: Run, who: PersonalUser, access: Recipient): Promise<Swept> {
  const { ctx, now, until } = run;
  let failed = false;
  for (const part of run.parts) {
    if (!part.sweep) continue;
    if (Date.now() >= until) return 'time';
    try {
      const { db, commit, signal } = ctx;
      const answer = await part.sweep({ db, who, access, now, commit, signal, until });
      if (answer && 'again' in answer) return 'again';
      if (answer && 'time' in answer) return 'time';
    } catch (error) {
      noteFailure(run, part.key, error);
      failed = true;
    }
  }
  return failed ? 'failed' : 'finished';
}

/** Forgets who left long ago. A part that throws fails this user alone, as in `sweepParts`. */
async function forgetGone(run: Run, who: PersonalUser): Promise<Swept> {
  const { ctx, parts, until } = run;
  const { commit, actor } = ctx;
  try {
    const whole = await forgetBatches(who, { id: 'sweep', commit, actor, parts, until });
    return whole ? 'forgotten' : 'forgetting';
  } catch (error) {
    noteFailure(run, 'forget', error);
    return 'failed';
  }
}

async function sweepOne(run: Run, row: SweepRow): Promise<Swept> {
  const { now, memberOf } = run;
  const who = sweepUser(row);
  // Thrown on: whoever cannot be asked for is not "gone".
  const isMember = async () => (await memberOf(who.tenantId, who.userId)) !== null;
  if (!(await isMember())) {
    if (row.goneSince === null) {
      await noteGone(run, who, now);
      return 'finished';
    }
    if (now.getTime() - row.goneSince.getTime() < LOST_MS) return 'finished';
    // Asked once more right before the deletion: they may be back this very moment.
    if (!(await isMember())) return forgetGone(run, who);
  }
  // Before the access is read: an old date left behind would forget them at once when they leave.
  if (row.goneSince !== null) await noteGone(run, who, null);
  const access = await accessOf(run, who);
  if (access === null) return 'failed';
  if (access.access.configVersion === 0) return 'not_set_up';
  return sweepParts(run, who, access);
}

/**
 * Moves a user over whom the time ran out behind everybody who is due, and leaves them due: the
 * queue's next try begins with the others and comes to them last.
 */
async function moveBehind({ ctx, now }: Run, who: PersonalUser): Promise<void> {
  const place = new Date(now.getTime() - SWEPT_LATELY_MS - 1);
  await ctx.commit(
    personalBatch('stamp', (tx) => stampSwept(tx, [who], place), { actor: ctx.actor }),
  );
}

/** One run for the tenant of `ctx`. See the head of this file. */
export async function sweepRun(ctx: JobContext, options: SweepOptions = {}): Promise<JobResult> {
  const { budgetMs = SWEEP_BUDGET_MS, now = new Date(), parts = PERSONAL_PARTS } = options;
  const until = Date.now() + budgetMs;
  const runtime = await platformApi().tenant_runtime(ctx.tenantId);
  if (runtime?.status !== 'active') return;
  const failures = new Set<string>();
  const run: Run = {
    ctx,
    now,
    parts,
    until,
    memberOf: options.memberOf ?? ((tenantId, userId) => tenantMember(tenantId, userId)),
    failures,
  };

  const finished: PersonalUser[] = [];
  let forgotten = 0;
  // Whether the run ended before the walk did, and whether a part asked for the next one.
  let cutShort = false;
  let again = false;
  const rows = walk(ctx, now);
  for await (const row of rows) {
    ctx.signal.throwIfAborted();
    if (finished.length + forgotten >= PERSONAL_LIMITS.sweepUsers || Date.now() >= until) {
      cutShort = true;
      break;
    }
    const swept = await sweepOne(run, row);
    if (swept === 'not_set_up') return;
    if (swept === 'finished') finished.push(sweepUser(row));
    if (swept === 'forgotten') forgotten += 1;
    if (swept === 'time' || swept === 'forgetting') cutShort = true;
    // Whoever was finished before them is not due again: then they have the next run's whole time.
    if (swept === 'time' && finished.length + forgotten === 0 && !(await rows.next()).done) {
      await moveBehind(run, sweepUser(row));
    }
    if (swept === 'again') again = true;
    if (cutShort || again) break;
  }

  if (finished.length > 0) {
    await ctx.commit(
      personalBatch('stamp', (tx) => stampSwept(tx, finished, now), { actor: ctx.actor }),
    );
  }
  if (failures.size > 0) {
    console.error('personal.sweep_failed', {
      tenantId: ctx.tenantId,
      requestId: ctx.actor.requestId,
      failed: [...failures].sort(),
    });
  }
  if (again || (cutShort && finished.length + forgotten > 0)) return AGAIN;
  if (cutShort || failures.size > 0) {
    throw new Error('personal.sweep: users of the workspace were left unfinished');
  }
}
