// The pieces of a turn put together (docs/design/part-46.md D10, Q46.22 to Q46.25; track TAS1), so that
// a procedure only checks, calls one of these and answers `showTurn`. Whose the conversation of a new
// turn is, and whether the assistant may start at all, the procedure has asked before.
//
// A TURN IS NEVER RUN FOR FREE OR TWICE: its row is looked for first, then a stored question with its
// id (the row goes after a day), and only a new one is stored and counted (`startTurn`).
//
// WHAT IS SHOWN: the call that finished a turn shows its answer at once, as the chat does with a fresh
// one. Every later look reads the stored answer with the rights of now (`partsNow`).
//
// WHO STARTS THE MODEL: nobody in this file. `WorkDeps.run` is given by the procedure, whose name stands
// with the month's AI allowance (`QUOTA_SITES`); `test/ai/model-callers.test.ts` holds the two together.
import type { schemas } from '@erp/api-contract';
import { NotFoundError } from '@erp/records';
import {
  type AskedAnswer,
  actorOf,
  type ConverseAnswer,
  digestOf,
  findAsked,
} from '../../ai/conversations.ts';
import { conversationDaysOf } from '../../ai/history.ts';
import { partsNow, readableTypes, showParts } from '../../ai/shown.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { callClock } from './budget.ts';
import {
  type CallInput,
  type CallOutcome,
  RETRY_MOST_MS,
  reportRunError,
  retryAfterMs,
  type TurnDeps,
} from './call.ts';
import { type Ended, type EndPort, endTurn, type TurnEnd, type WrittenAnswer } from './end.ts';
import { atPoint } from './points.ts';
import { type Resumed, resumeTurn } from './resume.ts';
import {
  cancelTurn,
  hasEnded,
  insertTurn,
  type LastWrite,
  type Lease,
  leftTurns,
  readTogether,
  readTurn,
  releaseTurn,
  type TurnRow,
} from './store.ts';
import { ReadEndedError, reasonOf } from './tools.ts';
import { answerYes, sentenceAtEnd, statementNow, type YesAnswer, yesCalls } from './yes.ts';

type AssistantTurn = schemas.AssistantTurn;

/** How long a turn is left alone before the user's next message ends it. */
export const LEFT_MS = 120_000;
/** The code of a turn that was left alone. */
export const LEFT = 'left';
/** The most turns that one message ends. */
export const LEFT_AT_ONCE = 5;

export interface WorkDeps extends TurnDeps {
  /** One call of the model on the turn: `runCall` of `./call.ts`; see the head of this file. */
  run(ctx: TenantContext, of: CallInput, deps: TurnDeps): Promise<CallOutcome>;
}

/** What a call on a turn leaves. */
export interface Worked extends Ended {
  /** Something was busy: the client waits so long, and does not count the try. */
  retryAfterMs?: number;
}

/** An end without an answer of the model. */
const without = (state: 'stopped' | 'cancelled' | 'failed', code?: string): TurnEnd => ({
  text: '',
  stopped: 'step_limit',
  state,
  model: '',
  ...(code === undefined ? {} : { code }),
});

/** What the end of a turn needs of a request; the text comes from the catalog. */
function portOf(
  ctx: TenantContext,
  row: TurnRow,
  stoppedText: EndPort['stoppedText'],
  accessChanged = false,
): EndPort {
  const digest = digestOf(ctx);
  return {
    db: ctx.db,
    actor: actorOf(ctx),
    keepDays: conversationDaysOf(ctx.limits),
    stoppedText,
    digest,
    accessChanged: accessChanged || digest !== row.accessDigest,
    sentence: (proposals) => sentenceAtEnd(ctx, proposals),
  };
}

const rowNow = async (ctx: TenantContext, row: TurnRow): Promise<TurnRow> =>
  (await readTurn(ctx.db, ctx.user.id, row.id)) ?? row;

// ---------- a new turn ----------

/**
 * Stores the turn of a message and gives it its first lease (null when the user has no room). The same
 * message again answers what is there, a stored answer also after the row is gone, and is not counted:
 * no lease then, so nothing of it is run. `counted` counts a new one, which is held for so long, with
 * or without room: no `continue` may ask the model for it before. What it refuses ends the turn as
 * `failed` with that code, also when a `continue` took it because the count outlasted the lease: that
 * call then loses it. An id that is not the user's to ask is `NotFoundError`.
 */
export async function startTurn(
  ctx: TenantContext,
  input: schemas.AssistantSend,
  counted: () => Promise<schemas.TurnRefusal | null>,
): Promise<{ row: TurnRow; lease: Lease | null } | { answer: AssistantTurn }> {
  const { turnId, conversationId, text, files, typed, place } = input;
  const { before, asked, calls } = await readTogether(ctx.db, async (db) => {
    const before = await readTurn(db, ctx.user.id, turnId);
    const asked = before ? null : await findAsked(db, ctx.user.id, turnId);
    // Only a new message is looked at.
    const calls = before || asked ? [] : await yesCalls({ ...ctx, db }, input);
    return { before, asked, calls };
  });
  if (before) return { row: before, lease: null };
  if (asked) {
    if (!asked.mine) throw new NotFoundError('no message of this user with that id');
    // How the turn ended went with its row; `stopped` of the message says it too.
    const { conversationId: at } = asked.answer;
    const message = await messageOf(ctx, asked);
    return { answer: { turnId, conversationId: at, state: 'done', progress: [], message } };
  }
  const { row, lease, created, waits } = await insertTurn(ctx.db, actorOf(ctx), {
    id: turnId,
    conversationId,
    text,
    files: files ?? [],
    typed: typed ?? null,
    place: placeOf(place),
    calls,
    accessDigest: digestOf(ctx),
    counting: true,
  });
  if (!created) return { row, lease };
  await atPoint('inserted');
  const refused = await counted();
  if (refused === null) {
    if (!waits || !lease) return { row, lease };
    await giveBackUnused(ctx, { row, lease });
    return { row: await rowNow(ctx, row), lease: null };
  }
  let held = lease;
  for (let tries = 1; ; tries += 1) {
    try {
      // A turn that has just begun has saved nothing, so its end has no text.
      const end = without('failed', refused);
      const ended = await endTurn(portOf(ctx, row, ''), { row, lease: held }, end);
      return { row: ended.row, lease: null };
    } catch (error) {
      // Left `working` it would be run without having been counted.
      if (isLost(error)) {
        const now = await rowNow(ctx, row);
        if (now.state !== 'working') return { row: now, lease: null };
        const { id: turnId, userId, leaseId } = now;
        held = leaseId === null ? null : { turnId, userId, leaseId };
      } else if (reasonOf(error) !== 'busy') throw error;
      if (tries > 2) throw error;
    }
  }
}

/** The place as it is stored: without the members that were not given. */
function placeOf(place: schemas.AssistantSend['place']) {
  if (!place) return null;
  const { pageId, typeId, recordId } = place;
  return {
    ...(pageId ? { pageId } : {}),
    ...(typeId ? { typeId } : {}),
    ...(recordId ? { recordId } : {}),
  };
}

/** Another call has the turn, or it is cancelled or ended. */
function isLost(error: unknown): boolean {
  const reason = reasonOf(error);
  return reason === 'lost' || reason === 'cancelled';
}

// ---------- a call ----------

/**
 * Works on a turn whose lease the caller holds, from what earlier calls left to its end or to the end
 * of this call's time. Throws `ModelUnavailableError` when the provider is down (the lease is given
 * back then), and what a database without room throws when not even the row can be read.
 */
export async function workOn(
  ctx: TenantContext,
  { row, lease }: { row: TurnRow; lease: Lease },
  startedAt: number,
  deps: WorkDeps,
): Promise<Worked> {
  await atPoint('leased');
  const clock = callClock(startedAt, deps.now);
  const now = async (busy?: unknown): Promise<Worked> => ({
    row: await rowNow(ctx, row),
    ...(busy === undefined ? {} : { retryAfterMs: retryAfterMs(busy) }),
  });

  /** The end, a second time when there was no room; an end that cannot be stored becomes `failed`. */
  const finish = async (first: TurnEnd, accessChanged = false): Promise<Worked> => {
    let end = first;
    for (let tries = 1; ; tries += 1) {
      try {
        const port = portOf(ctx, row, () => deps.text('stopped'), accessChanged);
        const ended = await endTurn(port, { row, lease }, end);
        await atPoint('ended');
        return ended;
      } catch (error) {
        if (isLost(error)) return now();
        if (reasonOf(error) === 'busy') {
          // The turn stays `working`: the next call goes on when the lease is over.
          if (tries > 1 || clock.leftMs() === 0) return now(error);
          continue;
        }
        reportRunError(ctx, error);
        if (end !== first) return now();
        end = { ...without('failed', 'internal'), ...(first.last ? { last: first.last } : {}) };
      }
    }
  };

  let resumed: Resumed;
  let yes: YesAnswer | 'model' | 'later' = 'model';
  try {
    resumed = await resumeTurn(ctx, { row, lease }, clock);
    if (!('ended' in resumed)) yes = await answerYes(ctx, { row: resumed.row, lease }, clock);
  } catch (error) {
    const reason = reasonOf(error);
    if (isLost(error)) return now();
    if (reason === 'calls_full') return finish(without('stopped', reason));
    if (reason === 'busy') {
      await giveBackUnused(ctx, { row, lease });
      return now(error);
    }
    // The failure behind this one was reported where it was.
    if (!(error instanceof ReadEndedError)) reportRunError(ctx, error);
    return finish(without('failed', 'internal'));
  }
  if ('ended' in resumed) return finish(without('stopped', resumed.ended), true);
  if (yes === 'later') {
    await giveBackUnused(ctx, { row, lease });
    return now();
  }
  if (yes !== 'model') {
    // The grounds of the history, the answer it confirms included: it is withheld when that is.
    const last = { ...nothingOf(resumed.row), grounds: resumed.grounds.result() };
    return finish({ ...yes, stopped: 'done', state: 'done', model: '', last });
  }

  const outcome = await deps.run(ctx, { lease, startedAt, ...resumed }, deps);
  switch (outcome.kind) {
    case 'working': {
      const { retryAfterMs: wait } = outcome;
      return { ...(await now()), ...(wait === undefined ? {} : { retryAfterMs: wait }) };
    }
    // The call that took or cancelled the turn does the rest.
    case 'lost':
    case 'cancelled':
      return now();
    case 'answer': {
      await atPoint('answered');
      const { kind: _, ...answer } = outcome;
      return finish({ ...answer, state: 'done' });
    }
    default:
      return finish({ ...without(outcome.kind, outcome.code), last: outcome.last });
  }
}

/** What a call has left to write that asked no model. */
const nothingOf = ({ cutSteps }: TurnRow): LastWrite => ({
  calls: [],
  counters: {},
  grounds: { grounds: {}, overflow: false },
  parts: [],
  cutSteps,
  declined: false,
  unused: true,
});

/** The lease of a call that did nothing goes back; without room for that it ends by its own time. */
async function giveBackUnused(ctx: TenantContext, held: { row: TurnRow; lease: Lease }) {
  try {
    await releaseTurn(ctx.db, ctx.actor, held.lease, nothingOf(held.row));
  } catch (error) {
    if (reasonOf(error) === 'error') reportRunError(ctx, error);
  }
}

// ---------- turns that no call holds ----------

/** The end of a turn that was cancelled or left alone. */
export const leftEnd = (row: TurnRow, accessChanged = false): TurnEnd =>
  row.state === 'cancelled'
    ? without('cancelled')
    : without('stopped', accessChanged ? 'access_changed' : LEFT);

/** Ends a turn of the user that was cancelled or left alone. */
async function endFree(
  ctx: TenantContext,
  row: TurnRow,
  deps: Pick<TurnDeps, 'text'>,
  freeForMs?: number,
): Promise<TurnRow> {
  const port = portOf(ctx, row, () => deps.text('stopped'));
  const end = leftEnd(row, port.accessChanged);
  const free = { row, lease: null, ...(freeForMs === undefined ? {} : { freeForMs }) };
  return (await endTurn(port, free, end)).row;
}

/**
 * Cancels the user's turn and writes its end while it owes one, also when an earlier cancel was cut off
 * before it. Answers the row as it is then, an ended one unchanged; null for an id that is not the
 * user's. When the end finds no room it is left to the next message of the user (`endLeft`).
 */
export async function cancelAndEnd(
  ctx: TenantContext,
  turnId: string,
  deps: Pick<TurnDeps, 'text'>,
): Promise<TurnRow | null> {
  const row = await cancelTurn(ctx.db, actorOf(ctx), turnId);
  if (row?.state !== 'cancelled' || (await hasEnded(ctx.db, row.id))) return row;
  await atPoint('cancelled');
  for (let tries = 1; ; tries += 1) {
    try {
      return await endFree(ctx, row, deps);
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === 'busy' && tries === 1) continue;
      if (reason === 'error') reportRunError(ctx, error);
      return rowNow(ctx, row);
    }
  }
}

/**
 * Ends the turns of the user that were left alone, a few at a time, so that their next message finds
 * what was saved told. One that was used again since the list was read is left; one that cannot be
 * ended does not stop the others, nor the message.
 */
export async function endLeft(ctx: TenantContext, deps: Pick<TurnDeps, 'text'>): Promise<void> {
  const left = await leftTurns(ctx.db, ctx.user.id, { olderThanMs: LEFT_MS, limit: LEFT_AT_ONCE });
  for (const row of left) {
    try {
      await endFree(ctx, row, deps, LEFT_MS);
    } catch (error) {
      const reason = reasonOf(error);
      // There is no room for the others either.
      if (reason === 'busy') return;
      if (reason === 'error') reportRunError(ctx, error);
    }
  }
}

// ---------- what is shown ----------

type Message = NonNullable<AssistantTurn['message']>;

const messageWith = (answer: ConverseAnswer, parts: schemas.AnswerPart[]): Message => {
  const { seq, stopped, createdAt } = answer.message;
  return { seq, parts, stopped, createdAt };
};

/** A stored answer as the user may see it now. */
const messageOf = async (ctx: TenantContext, asked: AskedAnswer): Promise<Message> =>
  messageWith(asked.answer, (await partsNow(ctx, asked)).parts);

/** What the turn has done so far: catalog keys, and a type only while the user may read it. */
async function progressOf(ctx: TenantContext, { calls }: TurnRow) {
  // The entries of a "yes" are no tools.
  const steps = calls
    .filter(({ outcome }) => outcome !== 'asked' && outcome !== 'yes')
    .map(({ name, input }) => {
      const typeId = (input as { typeId?: unknown } | null)?.typeId;
      return {
        key: `assistant:progress.${name}`,
        typeId: typeof typeId === 'string' ? typeId : '',
      };
    });
  const types = await readableTypes(
    ctx,
    steps.map(({ typeId }) => typeId),
  );
  return steps.map(({ key, typeId }) => (types.has(typeId) ? { key, typeId } : { key }));
}

/**
 * The turn as its user is given it; nothing is started. `written` is the answer that this very call
 * has stored: it is shown whole, the access was checked when the call began.
 */
export async function showTurn(
  ctx: TenantContext,
  row: TurnRow,
  written?: WrittenAnswer,
): Promise<AssistantTurn> {
  const { id: turnId, conversationId, state, code } = row;
  const turn = { turnId, conversationId, state, ...(code === null ? {} : { code }) };
  if (state === 'working') {
    const wait = Math.min(row.leaseLeftMs, RETRY_MOST_MS);
    const progress = await progressOf(ctx, row);
    return { ...turn, progress, ...(wait > 0 ? { retryAfterMs: wait } : {}) };
  }
  const answered = async (message: Message): Promise<AssistantTurn> => {
    const statement = await statementNow(ctx, row, message.parts);
    return { ...turn, progress: [], message, ...(statement === undefined ? {} : { statement }) };
  };
  if (written) {
    const [parts = []] = await showParts(ctx, [written.message.parts]);
    return answered(messageWith(written, parts));
  }
  const asked = await findAsked(ctx.db, ctx.user.id, turnId);
  // A question of the chat may have the same id; it is not the answer of this turn.
  const mine = asked?.mine && asked.answer.conversationId === conversationId ? asked : null;
  return mine ? answered(await messageOf(ctx, mine)) : { ...turn, progress: [] };
}
