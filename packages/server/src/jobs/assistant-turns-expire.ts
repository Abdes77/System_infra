// The job `assistant.turns.expire` (Q46.24, step TAS1S03d) ends the turns of the assistant that nobody
// ends, and deletes turns after their day. Two forms:
//
// - daily per tenant: one batch of turns past `expires_at`. Those left while working, or cancelled and
//   still owing their end, are ended: together, a few at a time, when they have proposed nothing, so that
//   nothing is to be told (`endQuiet`), and any other one by one. Then those of the batch that are ended
//   and owe nothing go, with their proposals that never got a conversation;
// - for one turn, `{ turnId }`: queued with the first proposal of a turn (`storeInTurn`), 15 minutes
//   later, so a save whose tab was closed is told without the user's next message. While the turn is
//   still worked on the job looks again later, at most until the turn is past its day.
//
// THE JOB IS NO USER. It runs no action and no model and reads no record; `endTurn` looks up only what a
// begun proposal has written. It does not know what the user may read now, so it gives the end the
// digest that stands in the turn: when their rights have changed, the conversation closes as they open
// it, and they are told of the save and of nothing else.
//
// No transaction is open around `endTurn`, which takes its own locks: a batch that held the turns would
// make it wait for its own caller. Only the deletion and `endQuiet`, which never calls it, lock several
// turns, and both pass over what is held.
//
// A turn that cannot be ended is logged by its id and stays: a save is never deleted untold. While the
// workspace's database is busy or away nothing can be, so the run fails and the runner repeats it.
//
// Its feature is `core`: the turns of a tenant that lost `assistant.core` must go too.
import { commitChange, type Json, platformApi } from '@erp/db';
import { defineJob, defineSchedule, type JobContext, type JobResult, jobByName } from '@erp/jobs';
import { conversationDaysOf } from '../ai/history.ts';
import { assistantText } from '../assistant/text.ts';
import { endTurn } from '../assistant/turns/end.ts';
import { atPoint } from '../assistant/turns/points.ts';
import { TURNS_EXPIRE_JOB } from '../assistant/turns/proposals.ts';
import {
  deleteExpired,
  type ExpiredTurn,
  endQuiet,
  expiredTurns,
  leftAlone,
  readTogether,
  readTurn,
  TurnLostError,
} from '../assistant/turns/store.ts';
import { reasonOf } from '../assistant/turns/tools.ts';
import { LEFT, LEFT_MS, leftEnd } from '../assistant/turns/work.ts';
import { tenantAllowance } from '../middleware/allowance.ts';
import { readUserSettings } from '../notifications/prefs.ts';

/** The most turns one daily run takes. */
export const TURNS_EXPIRE_BATCH = 500;
/** The time one run spends on ending turns: the deletion still fits in the runner's 20 seconds. */
export const TURNS_EXPIRE_SLICE_MS = 13_000;
/** The most turns that end in one transaction, which is over in a fraction of its 5 seconds. */
export const QUIET_AT_ONCE = 50;

export interface TurnsExpireOptions {
  batch?: number;
  sliceMs?: number;
  /** The clock the slice is measured with, in milliseconds (tests). */
  clock?: () => number;
}

type Ender = (turn: { turnId: string; userId: string; freeForMs?: number }) => Promise<boolean>;

/** Ends turns of the run's tenant; null when the tenant is gone. */
async function enderOf(ctx: JobContext): Promise<Ender | null> {
  const { db, actor, tenantId } = ctx;
  const runtime = await platformApi().tenant_runtime(tenantId);
  if (!runtime) return null;
  const keepDays = conversationDaysOf((await tenantAllowance(tenantId, runtime)).limits);
  /** False when somebody else took the turn, ended it or is at work on it. */
  return async ({ turnId, userId, freeForMs }) => {
    const [row, { locale }] = await readTogether(db, async (one) => [
      await readTurn(one, userId, turnId),
      await one.read((tx) => readUserSettings(tx, userId)),
    ]);
    if (!row) return false;
    const stoppedText = assistantText('assistant.turn.stopped', locale ?? 'en');
    // The row's own digest, never one worked out here (see the head of this file).
    const digest = row.accessDigest;
    const port = { db, actor, keepDays, stoppedText, digest, accessChanged: false };
    const left = { row, lease: null, ...(freeForMs === undefined ? {} : { freeForMs }) };
    try {
      await endTurn(port, left, leftEnd(row));
      return true;
    } catch (error) {
      if (error instanceof TurnLostError) return false;
      throw error;
    }
  };
}

/** What a log line says of an error: its class and SQLSTATE, never its text. */
const nameOf = (error: unknown) => ({
  error: error instanceof Error ? error.name : 'unknown',
  code: (error as { code?: unknown } | null)?.code ?? null,
});

/** The daily form: one batch, and `again` while there may be more and this run got on. */
async function expireBatch(ctx: JobContext, options: TurnsExpireOptions): Promise<JobResult> {
  const { batch = TURNS_EXPIRE_BATCH, sliceMs = TURNS_EXPIRE_SLICE_MS, clock = Date.now } = options;
  const started = clock();
  const turns = await expiredTurns(ctx.db, batch);
  if (turns.length === 0) return;
  const toEnd = turns.filter((turn) => turn.toEnd);
  const end = toEnd.length > 0 ? await enderOf(ctx) : null;
  if (toEnd.length > 0 && !end) return;
  let more = turns.length === batch;
  const kept = new Set<string>();
  // First those that may have nothing to tell, some at a time. Then one by one: every other turn, and
  // whatever those left as it was.
  const quiet = toEnd.filter((turn) => turn.quiet);
  const work: (ExpiredTurn | ExpiredTurn[])[] = [];
  for (let at = 0; at < quiet.length; at += QUIET_AT_ONCE) {
    work.push(quiet.slice(at, at + QUIET_AT_ONCE));
  }
  work.push(...toEnd.filter((turn) => !turn.quiet));
  // Every run tries at least one turn by itself or ends some together: else a slow one gets nowhere.
  let hasTried = false;
  for (let next = work.shift(); next; next = work.shift()) {
    ctx.signal.throwIfAborted();
    if (hasTried && clock() - started >= sliceMs) {
      more = true;
      for (const { turnId } of [next, ...work].flat()) kept.add(turnId);
      break;
    }
    hasTried = true;
    try {
      if (Array.isArray(next)) {
        const ids = next.map(({ turnId }) => turnId);
        const done = new Set(await endQuiet(ctx.db, ctx.actor, ids, LEFT));
        work.push(...next.filter(({ turnId }) => !done.has(turnId)));
      } else await end?.(next);
      await atPoint('cleanup');
    } catch (error) {
      // No fault of this turn: there is no room for the others either, and the runner tries again.
      if (reasonOf(error) === 'busy') throw error;
      if (Array.isArray(next)) {
        // One of them cannot be ended: by itself it gets its line in the log, and stops no other. At
        // once, because what stopped these may stop the next ones too, until the time is over.
        work.unshift(...next);
        hasTried = false;
        continue;
      }
      const { turnId } = next;
      kept.add(turnId);
      console.error(JSON.stringify({ msg: 'assistant.turn_not_ended', turnId, ...nameOf(error) }));
    }
  }
  const ended = turns.flatMap(({ turnId }) => (kept.has(turnId) ? [] : [turnId]));
  if (ended.length === 0) return;
  ctx.signal.throwIfAborted();
  // Not `ctx.commit`: it would end an event of this run, and with it the runs after this one.
  const gone = await commitChange(ctx.db, {
    actor: ctx.actor,
    action: 'assistant.turns_expire',
    object: { kind: 'assistant_turn', id: ctx.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: (tx) => deleteExpired(tx, ended),
    audit: (counts) => ({ ...counts }),
    events: (counts) => [{ topic: 'assistant.turns_expired', payload: { ...counts } }],
  });
  // A batch of turns that cannot go would come again at once, for ever: the next day tries them.
  return more && gone.turns > 0 ? { again: { afterSeconds: 1 } } : undefined;
}

/** The form for one turn: ends it when it was left alone. A failure is the run's, which is repeated. */
async function endOne(ctx: JobContext, turnId: string): Promise<JobResult> {
  const turn = await leftAlone(ctx.db, turnId, { olderThanMs: LEFT_MS });
  if (!turn) return;
  if (turn.left) {
    const end = await enderOf(ctx);
    if (!end || (await end({ turnId, userId: turn.userId, freeForMs: LEFT_MS }))) return;
  }
  return { again: { afterSeconds: LEFT_MS / 1000 } };
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The turn an event names; undefined in the daily form. */
function turnIdOf(payload: Json | undefined): string | undefined {
  if (typeof payload !== 'object' || payload === null || !('turnId' in payload)) return undefined;
  const { turnId } = payload as { turnId: Json };
  if (typeof turnId !== 'string' || !UUID.test(turnId)) {
    throw new Error(`${TURNS_EXPIRE_JOB}: the event names no turn`);
  }
  return turnId;
}

/** One run of the job, in the form its event asks for. */
export async function turnsExpireRun(
  ctx: JobContext,
  options: TurnsExpireOptions = {},
): Promise<JobResult> {
  const turnId = turnIdOf(ctx.event?.payload);
  return turnId === undefined ? expireBatch(ctx, options) : endOne(ctx, turnId);
}

/** Defines the job and its daily schedule, unless this process knows it already. */
export function registerAssistantTurnsExpireJob(): void {
  if (jobByName(TURNS_EXPIRE_JOB)) return;
  const job = defineJob({
    name: TURNS_EXPIRE_JOB,
    queue: 'bulk',
    feature: 'core',
    // Retention by date, and what was saved is told, in every billing stage.
    account: 'records',
    handler: (ctx) => turnsExpireRun(ctx),
  });
  defineSchedule({ name: TURNS_EXPIRE_JOB, job, everySeconds: 86_400 });
}
