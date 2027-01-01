// What every call of a turn does before it asks the model (docs/design/part-46.md D10, Q46.23; track
// TAS1). A call can be killed at any moment, so nothing is known of the one before but the rows: the
// turn with its `calls`, and its proposals. For the first call of a turn there is nothing to do but
// the history and the question.
//
// ACCESS COMES FIRST. An input of `calls` or a proposal may hold a value of a record that was read. So
// when the user's access is another one, or one record the turn has read is out of reach, the turn
// ends and nothing else is read.
//
// WHAT WAS DONE goes back as the AI SDK writes it, one assistant message with the calls and one tool
// message with their results, never as text of the user: planted text of a record stays the result of
// a tool. `calls` holds no result, so the reads run again, with the rights of now.
//
// THE GROUNDS (`Resumed.grounds`) begin with those of the turn and of the history the model is given,
// so every write of the turn's grounds holds both, and its end reads no history.
//
// Thrown on, for the caller to end the call by `reasonOf` of `tools.ts`: a busy tenant or database,
// `TurnLostError`, `TurnFullError`, and what is none of these.
import type { TenantDb } from '@erp/db';
import { localDay } from '@erp/money';
import { canonicalJson } from '@erp/workflow';
import {
  type ModelMessage,
  type ModelToolResult,
  type StepsMessage as SdkMessage,
  toSdkMessages,
} from '../../adapters/model.ts';
import { confirmProposal, ProposalRefusal } from '../../ai/actions.ts';
import {
  type ConversationState,
  closedFor,
  digestOf,
  findConversation,
  type HistoryMessage,
  readerOf,
  readHistory,
} from '../../ai/conversations.ts';
import {
  checkGrounds,
  collectGrounds,
  type Grounds,
  type GroundsCollector,
} from '../../ai/grounds.ts';
import { needsGrounds, tooManyRecords } from '../../ai/loop.ts';
import { isBegun, type ProposalRow } from '../../ai/proposals.ts';
import { showParts } from '../../ai/shown.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { readUserSettings } from '../../notifications/prefs.ts';
import { finishUnasked } from './autosave.ts';
import { CALL_MS, type CallClock, NO_NEW_STEP_AFTER_MS, READS_AGAIN_MS } from './budget.ts';
import { turnMessage } from './prompt.ts';
import { turnProposals } from './proposals.ts';
import {
  addCalls,
  commitTurn,
  type Lease,
  MODEL_CALLS,
  type NewCall,
  readTogether,
  type TurnCall,
  type TurnRow,
} from './store.ts';
import {
  mayGive,
  neutralOutput,
  noteGiven,
  proposalAnswer,
  readAgain,
  saidOf,
  type ToolAnswer,
} from './tools.ts';

/** The most reads that run again beside each other: a tenant has 4 database places. */
export const READS_AT_ONCE = 2;
/** The most characters of all results together, as the JSON the model gets. */
export const RESULTS_MAX_CHARS = 60_000;
/** Kept free between the reads and the last moment a step may start, for what is asked before it. */
const BEFORE_STEP_MS = 1_000;

export type Resumed =
  | {
      /** The history, the question and what the turn has done. */
      messages: SdkMessage[];
      grounds: GroundsCollector;
      row: TurnRow;
      /** The turn has a proposal that is no workflow start. */
      holdsValues: boolean;
    }
  | { ended: 'access_changed' };

// ---------- the proposals ----------

/**
 * The proposals of the turn as they are now. What an earlier call began is finished first, with its
 * own command id, so it is done once. One that is refused for now stays `running`: staff has stopped the
 * assistant (`confirmProposal` asks), or it is an action that may run only once. What the switch began
 * and nothing has saved is asked again with values of now (`finishUnasked`).
 */
async function settledProposals(
  ctx: TenantContext,
  lease: Lease,
  clock: CallClock,
  rows: ProposalRow[],
): Promise<ProposalRow[]> {
  const begun = rows.filter(isBegun);
  for (const row of begun) {
    const { id, decidedBy } = row;
    // The next call finishes what this one has no time for.
    if (!clock.maySave()) break;
    if (decidedBy === 'switch') {
      await finishUnasked(ctx, row, { lease, begun: 'before' });
      continue;
    }
    try {
      await confirmProposal(ctx, id, { decidedBy: decidedBy ?? 'user', lease, begun: 'before' });
    } catch (error) {
      // Its row says what became of it.
      if (!(error instanceof ProposalRefusal)) throw error;
    }
  }
  return begun.length > 0 ? turnProposals(ctx.db, ctx.user.id, lease.turnId) : rows;
}

/** The call that would make the proposal, for one that has no entry in `calls`. */
function callOf(row: ProposalRow): NewCall {
  const { id: outcome, kind, typeId, recordId, expectedVersion, values, workflowId } = row;
  switch (kind) {
    case 'create':
      return { name: 'propose_create', input: { typeId, values }, outcome };
    case 'update': {
      const input = { typeId, id: recordId, expectedVersion, values };
      return { name: 'propose_update', input, outcome };
    }
    case 'workflow': {
      const record = row.workflowRecordId === null ? {} : { recordId: row.workflowRecordId };
      return { name: 'propose_workflow', input: { workflowId, ...record }, outcome };
    }
    case 'action':
      return { name: 'use_action', input: { action: row.procedure, input: row.input }, outcome };
  }
}

/** What the model is told of each proposal, by id: its state of now, as its card shows it. */
async function toldOf(
  ctx: TenantContext,
  rows: readonly ProposalRow[],
): Promise<Map<string, unknown>> {
  const cards = rows.map(({ id }) => ({ kind: 'proposal' as const, proposalId: id }));
  const [parts = []] = rows.length > 0 ? await showParts(ctx, [cards]) : [];
  const shown = new Map(parts.flatMap((p) => (p.kind === 'proposal' ? [[p.proposalId, p]] : [])));
  return new Map(
    rows.map((row) => {
      const card = shown.get(row.id);
      // One that is `running` still is never told as saved, whatever its card says.
      const state = row.state === 'running' || card?.begun ? 'running' : (card?.state ?? row.state);
      const { output } = proposalAnswer({ ...row, state }, undefined);
      return [row.id, { ...(output as object), state: saidOf(state, card?.code) }];
    }),
  );
}

// ---------- the history ----------

const rowsOf = (grounds: Grounds) =>
  Object.entries(grounds).flatMap(([typeId, ids]) => ids.map((id) => ({ typeId, id })));

/** What the conversation of the turn holds for this user; nothing when it is gone or closed. */
async function historyOf(
  ctx: TenantContext,
  { conversationId }: TurnRow,
  conversation: ConversationState | null,
) {
  if (conversationId === null) return [];
  if (!conversation || (await closedFor(ctx, conversation, digestOf(ctx)))) return [];
  return readHistory(readerOf(ctx), ctx.db, conversationId);
}

/**
 * The exchanges the model is given; their grounds are noted, the newest first. Once a proposal holds
 * values one whose records cannot all be noted is left out: another turn may have added it since.
 */
function givenHistory(
  history: readonly HistoryMessage[],
  run: { grounds: GroundsCollector; holdsValues: boolean },
): HistoryMessage[] {
  const given: HistoryMessage[] = [];
  // Question and answer are stored, and withheld, together.
  for (let end = history.length; end > 0; end -= 2) {
    const exchange = history.slice(Math.max(0, end - 2), end);
    const read = exchange.some(({ groundsOverflow }) => groundsOverflow)
      ? 'overflow'
      : exchange.flatMap(({ grounds }) => rowsOf(grounds));
    if (!mayGive(run, read)) continue;
    noteGiven(run.grounds, read);
    given.unshift(...exchange);
  }
  return given;
}

// ---------- the reads ----------

const keyOf = ({ name, input }: TurnCall): string => canonicalJson({ name, input });

/**
 * The reads of the turn once more, each different one once, the newest first; by `keyOf`. What is
 * missing in the answer had no time. A read cannot be stopped: one that runs when the time is over is
 * not waited for, and no further one starts.
 */
async function readsAgain(
  ctx: TenantContext,
  held: { lease: Lease; row: TurnRow },
  clock: CallClock,
): Promise<Map<string, ToolAnswer>> {
  const answers = new Map<string, ToolAnswer>();
  const reads = held.row.calls.filter(({ outcome }) => outcome === 'read').reverse();
  const todo = new Map(reads.map((call) => [keyOf(call), call]));
  const untilStep = clock.leftMs() - (CALL_MS - NO_NEW_STEP_AFTER_MS) - BEFORE_STEP_MS;
  const ms = Math.min(READS_AGAIN_MS, untilStep);
  if (todo.size === 0 || ms <= 0) return answers;
  const left = todo.entries();
  let over = false;
  const worker = async () => {
    for (const [key, call] of left) {
      const answer = await readAgain(ctx, { held, clock }, call);
      if (over) return;
      answers.set(key, answer);
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms);
  });
  try {
    // `all` and `race` listen to every worker to its end, so a late rejection is not unhandled.
    await Promise.race([Promise.all(Array.from({ length: READS_AT_ONCE }, worker)), deadline]);
  } finally {
    over = true;
    clearTimeout(timer);
  }
  return answers;
}

// ---------- what was done ----------

const NOT_READ = { note: 'not read again: call the tool again when you need the result' };
const LEFT_OUT = { note: 'left out, there is no room: call the tool again when you need it' };
const SHOWN = { shown: true, note: 'the user has it already' };
const REFUSED = { error: 'refused' };

interface Done {
  input: unknown;
  output: unknown;
  isError?: boolean;
  /** The result of a read: it may be left out. */
  read?: boolean;
}

/** What the model is told of one call; the records behind a result are noted. */
function doneOf(
  call: TurnCall,
  told: ReadonlyMap<string, unknown>,
  answers: ReadonlyMap<string, ToolAnswer>,
  run: { grounds: GroundsCollector; holdsValues: boolean },
): Done {
  const { input, outcome } = call;
  if (told.has(outcome)) return { input, output: told.get(outcome) };
  if (outcome === 'shown') return { input, output: SHOWN };
  // The code of a refusal of then.
  if (outcome !== 'read') return { input, output: { error: outcome }, isError: true };
  const answer = answers.get(keyOf(call));
  if (!answer) return { input, output: NOT_READ };
  // Refused now: the input may name what the user may not see any more.
  if (answer.isError) return { input: {}, output: REFUSED, isError: true };
  const grounds = answer.grounds ?? 'overflow';
  if (!mayGive(run, grounds)) return { input, output: tooManyRecords(), isError: true };
  noteGiven(run.grounds, grounds);
  return { input, output: answer.output, read: true };
}

/** Leaves the results of the oldest reads out until all are at most `RESULTS_MAX_CHARS` together. */
function withinBound(done: readonly Done[]): Done[] {
  const size = (output: unknown) => JSON.stringify(output).length;
  let over = done.reduce((sum, { output }) => sum + size(output), 0) - RESULTS_MAX_CHARS;
  return done.map((one) => {
    const saved = size(one.output) - size(LEFT_OUT);
    if (over <= 0 || !one.read || saved <= 0) return one;
    over -= saved;
    return { ...one, output: LEFT_OUT };
  });
}

/** The calls of the turn and their results, as the two messages the SDK writes of one step. */
function doneMessages(calls: readonly TurnCall[], done: readonly Done[]): ModelMessage[] {
  if (calls.length === 0) return [];
  const results = withinBound(
    done.map((one) => ({ ...one, output: neutralOutput(one.output) })),
  ).map(({ input, output, isError = false }, i): ModelToolResult & { input: unknown } => {
    const { n, name } = calls[i] as TurnCall;
    return { id: `done-${n}`, name, input, output, isError };
  });
  return [
    {
      role: 'assistant',
      content: '',
      toolCalls: results.map(({ id, name, input }) => ({ id, name, input })),
    },
    { role: 'tool', results: results.map(({ input: _, ...result }) => result) },
  ];
}

/** What stands around the question: its conversation, and the user's time zone. */
const aroundOf = async (db: TenantDb, { userId, conversationId }: TurnRow) => ({
  conversation: conversationId === null ? null : await findConversation(db, userId, conversationId),
  timeZone: (await db.read((tx) => readUserSettings(tx, userId))).timeZone,
});

/** The question with the user's date at the time they asked it, whenever it is worked on. */
function questionOf({ text, place, createdAt }: TurnRow, timeZone: string) {
  const today = localDay(new Date(createdAt), timeZone);
  return turnMessage({ text, today, timeZone, ...(place ? { place } : {}) });
}

/**
 * Makes ready what the call that holds the lease gives the model; see the head of this file. With
 * `access_changed` the turn is to be ended and nothing of it may be given to the model.
 */
export async function resumeTurn(
  ctx: TenantContext,
  held: { lease: Lease; row: TurnRow },
  clock: CallClock,
): Promise<Resumed> {
  const { lease } = held;
  let { row } = held;
  // Of grounds that overflowed the records that were noted are looked at all the same.
  const inReach =
    row.accessDigest === digestOf(ctx) && (await checkGrounds(readerOf(ctx), row.grounds));
  if (!inReach) return { ended: 'access_changed' };

  // With a proposal the turn may be written or a record saved first, and the rest is read after it.
  const first = await readTogether(ctx.db, async (db) => {
    const rows = await turnProposals(db, ctx.user.id, lease.turnId);
    return { rows, around: rows.length === 0 ? await aroundOf(db, row) : null };
  });
  const proposals = await settledProposals(ctx, lease, clock, first.rows);
  const entered = new Set(row.calls.map(({ outcome }) => outcome));
  const missing = proposals.filter(({ id }) => !entered.has(id)).map(callOf);
  if (missing.length > 0) {
    const write = commitTurn(ctx.db, ctx.actor, 'calls', lease.turnId, (tx) =>
      addCalls(tx, lease, missing, {}),
    );
    row = (await write) ?? row;
  }
  const holdsValues = proposals.some(({ kind }) => needsGrounds({ action: { kind } }));
  const told = await toldOf(ctx, proposals);

  const run = { grounds: collectGrounds(), holdsValues };
  noteGiven(run.grounds, rowsOf(row.grounds));
  if (row.groundsOverflow) run.grounds.markOverflow();
  const around = first.around ?? (await readTogether(ctx.db, (db) => aroundOf(db, row)));
  const history = givenHistory(await historyOf(ctx, row, around.conversation), run);
  const question = questionOf(row, around.timeZone);

  // A call past the last one asks no model.
  const asks = row.attempts <= MODEL_CALLS;
  const answers = asks ? await readsAgain(ctx, { lease, row }, clock) : new Map();
  // The entries of a "yes" (`asked`, `yes`) are no calls of the model.
  const calls = row.calls.filter(({ outcome }) => outcome !== 'asked' && outcome !== 'yes');
  const done = calls.map((call) => doneOf(call, told, answers, run));
  const messages = toSdkMessages([
    ...history.flatMap(({ role, text }) => (text === '' ? [] : [{ role, content: text }])),
    { role: 'user', content: question },
    ...doneMessages(calls, done),
  ]);
  return { messages, grounds: run.grounds, row, holdsValues };
}
