// The proposals of a turn (docs/design/part-46.md section 3, Q46.23, Q46.28; track TAS1). The checks are
// the chat's (`draftOf` of `ai/actions.ts`) and so is the table; what differs is when a proposal
// is stored: at once, in the call that makes it, because a turn can be killed before it has an answer.
//
// ONE TRANSACTION holds the proposal, its entry in the turn's `calls` and the calls that waited
// (`storeInTurn`). It locks the turn first (lock order: `store.ts`), so two equal calls never meet at
// the unique key of `ai_proposals`, and a call that lost its lease leaves nothing.
//
// The same change is proposed once in a turn, whatever became of it: `turnKeyOf` says what the same is.
// Only a failed proposal gives its key up (`markFailed` of `ai/proposals.ts`).
import { createHash } from 'node:crypto';
import { commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { enqueueJob } from '@erp/jobs';
import {
  type InTurn,
  type ProposalAction,
  type ProposalDraft,
  sameAs,
  tooManyProposals,
} from '../../ai/actions.ts';
import { actorOf } from '../../ai/conversations.ts';
import { needsGrounds } from '../../ai/loop.ts';
import { failure } from '../../ai/parts.ts';
import { insertProposals, type ProposalRow, proposalsOfTurn } from '../../ai/proposals.ts';
import { cardOfAction } from '../../ai/shown.ts';
import type { TenantContext } from '../../middleware/context.ts';
import { checkAction } from '../propose.ts';
import { atPoint } from './points.ts';
import { addCalls, lockTurn, type TurnRow, turnEvent } from './store.ts';
import { countedCalls, type ToolRun } from './tools.ts';

/** The most proposals of one turn, failed ones included. */
export const PROPOSALS_PER_TURN = 20;

/** The clean-up of turns (`../../jobs/assistant-turns-expire.ts`), here for one turn by its id. */
export const TURNS_EXPIRE_JOB = 'assistant.turns.expire';
/** How long after its first proposal a turn that was left alone is ended. */
export const TURN_LEFT_AFTER_MS = 15 * 60_000;

/** The proposals that this turn of the user has made, the oldest first. */
export function turnProposals(
  db: TenantDb,
  userId: string,
  turnId: string,
): Promise<ProposalRow[]> {
  return db.read((tx) => proposalsOfTurn(tx, userId, turnId));
}

/**
 * The key of a change in its turn: a sha-256 of kind, type, record and values (of a create without
 * the record id we made), or of procedure and input. The version of an update is not in it: the same
 * change of the record as it is now, perhaps after the turn's own save, is the same change.
 */
export function turnKeyOf(action: ProposalAction): string {
  let text: string;
  if (action.kind === 'update') {
    const { expectedVersion: _version, ...change } = action;
    text = sameAs(change);
  } else {
    text = sameAs(action);
  }
  return createHash('sha256').update(text).digest('hex');
}

/** Whether the proposal is a create that waits for the user: a later one may name its record. */
const isOpenCreate = (
  row: ProposalRow,
): row is ProposalRow & { typeId: string; recordId: string } =>
  row.kind === 'create' &&
  row.state === 'proposed' &&
  !row.pastExpiry &&
  row.typeId !== null &&
  row.recordId !== null;

/** What the checks of a proposal need to know of the turn, from its rows. */
export function inTurn(ctx: TenantContext, rows: readonly ProposalRow[]): InTurn {
  const turn: InTurn = {
    unsaved: new Map(
      rows
        .filter(isOpenCreate)
        .map(({ id, typeId, recordId }) => [recordId, { proposalId: id, typeId }]),
    ),
    keyOf: turnKeyOf,
    card: (draft, dependsOn) =>
      cardOfAction(ctx, draft, dependsOn, new Map(rows.map((row) => [row.id, row]))),
    action: (request, commandId) => checkAction(ctx, request, turn, commandId),
  };
  return turn;
}

/**
 * The turn as it is under its lock takes no such proposal; nothing was written. `output` is what the
 * model is told.
 */
export class NotStoredError extends Error {
  constructor(readonly output: ReturnType<typeof failure>) {
    super("the proposal was not stored in the assistant's turn");
    this.name = 'NotStoredError';
  }
}

/** Thrown inside the transaction when the turn has the change already; never leaves `storeInTurn`. */
class StoredBefore extends Error {
  constructor(readonly row: ProposalRow) {
    super();
  }
}

/**
 * The row begins `running` in the same transaction; `also` marks the permit (`autosave.ts`). What it
 * throws rolls everything back and comes out of `storeInTurn` as it is.
 */
export type Begin = {
  decidedBy: 'switch';
  also(tx: TenantWriteTx, turn: TurnRow): Promise<void>;
};

/**
 * The staff's stop and the tenant's features as they are now: a turn may work for long after it
 * began. Switched off, the run ends; in `read_only` it goes on, and only the proposal is refused.
 */
async function refuseWhileStopped(run: ToolRun): Promise<void> {
  const { mode, featuresOn } = await run.deps.state();
  if (mode === 'off' || !featuresOn) run.end('off');
  else if (mode !== 'read_only') return;
  const message = 'the assistant may only read now: propose no change, and tell the user so';
  throw new NotStoredError(failure('assistant_read_only', message));
}

/**
 * Stores the proposal of one call in the turn of `run`, with the calls that waited, this one's entry
 * and all that the turn has read (`run.grounds`). With `created: false` the turn had the change
 * already: `row` is that proposal as it is, nothing was written, and the entry of the call is still
 * to be. Throws `NotStoredError` while the assistant may not propose (`refuseWhileStopped`), past
 * `PROPOSALS_PER_TURN` and when a proposal of `dependsOn` is not open any more, and what `lockTurn` and
 * `addCalls` throw.
 */
export async function storeInTurn(
  ctx: TenantContext,
  run: ToolRun,
  call: { name: string; input: unknown },
  draft: ProposalDraft,
  { dependsOn, begin }: { dependsOn: string[]; begin?: Begin },
): Promise<{ row: ProposalRow; created: boolean }> {
  await refuseWhileStopped(run);
  const { lease } = run.held;
  const { turnId, userId } = lease;
  const { action, commandId } = draft;
  const turnKey = turnKeyOf(action);
  const waiting = [...run.waiting];
  const shown = [...run.shown];
  const entries = [...waiting.map((w) => w.call), { ...call, outcome: draft.id }];
  const more = {
    counters: { toolCalls: countedCalls(run) + 1 },
    grounds: run.grounds.result(),
    parts: shown,
  };
  let stored: { row: ProposalRow; turn: TurnRow };
  try {
    stored = await commitChange(ctx.db, {
      actor: actorOf(ctx),
      action: 'ai.action_propose',
      object: { kind: 'ai_proposal', id: draft.id },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        const turn = await lockTurn(tx, lease);
        const [before] = await proposalsOfTurn(tx, userId, turnId, turnKey);
        if (before) throw new StoredBefore(before);
        const rows = await proposalsOfTurn(tx, userId, turnId);
        if (rows.length >= PROPOSALS_PER_TURN) {
          throw new NotStoredError(tooManyProposals(PROPOSALS_PER_TURN));
        }
        const open = new Set(rows.filter(isOpenCreate).map(({ id }) => id));
        if (!dependsOn.every((id) => open.has(id))) {
          const message = 'a proposal whose record it names is not open any more';
          throw new NotStoredError(failure('invalid_values', message));
        }
        const origin = { turnId, turnKey, dependsOn, userId, decidedBy: begin?.decidedBy };
        await insertProposals(tx, origin, [draft]);
        // From now on the user has to be told, also when nobody comes back to the turn.
        if (rows.length === 0) {
          const runAt = new Date(Date.now() + TURN_LEFT_AFTER_MS);
          await enqueueJob(tx, TURNS_EXPIRE_JOB, { turnId }, { runAt });
        }
        await begin?.also(tx, turn);
        const [row] = await proposalsOfTurn(tx, userId, turnId, turnKey);
        if (!row) throw new Error('the stored proposal was not found');
        return { row, turn: await addCalls(tx, lease, entries, more) };
      },
      audit: ({ row, turn }) => ({
        turnId,
        conversationId: turn.conversationId,
        proposalId: row.id,
        commandId,
        kind: row.kind,
        dependsOn: row.dependsOn,
        ...(row.typeId === null ? {} : { typeId: row.typeId }),
        ...(row.workflowId === null ? {} : { workflowId: row.workflowId }),
        // A path of the contract, never a word of the model.
        ...(row.procedure === null ? {} : { procedure: row.procedure }),
        ...(begin ? { decidedBy: begin.decidedBy } : {}),
      }),
      events: ({ row, turn }) => [
        { topic: 'ai.action_proposed', payload: { turnId, proposalId: row.id, userId } },
        turnEvent(turn),
      ],
    });
  } catch (error) {
    if (!(error instanceof StoredBefore)) throw error;
    return { row: error.row, created: false };
  }
  run.held = { lease, row: stored.turn };
  // The two go together, and only what was written: a call beside this one may have added to them.
  run.waiting = run.waiting.filter((w) => !waiting.includes(w));
  run.shown = run.shown.filter((part) => !shown.includes(part));
  run.holdsValues ||= needsGrounds(draft);
  // After the lines above: a call beside this one must not see them half done.
  await atPoint('proposed');
  return { row: stored.row, created: true };
}
