// Saving without asking (docs/design/part-46.md D4, D6, Q46.30; track TAS1): the one change that the
// user's own words order is saved at once when they have switched "ask before saving" off. Everything
// else is a card.
//
// WHAT MAY BE SAVED IS DECIDED BY `decide`, `takeCovered` and `reactsTo` of TAS8. This file asks them, in
// the order that costs least: the permit, a request to the model, comes last, and only when nothing else
// stands in the way.
//
// IN DOUBT THE USER IS ASKED. Whatever fails while deciding is reported and gives an open card. Only what
// says that the turn is lost ends the call: the write of the card finds it too.
//
// THE PERMIT IS USED IN THE TRANSACTION THAT STORES THE PROPOSAL, which begins as `running`: a call that
// is killed right after it leaves a row that says what it was meant to be, and an entry that nobody can
// use again. Then `confirmProposal`, the only function that saves, asks everything once more
// (`mayStillSave`) as the last thing before the write. What it refuses is an open card again
// (`finishUnasked`).
import {
  confirmProposal,
  type ProposalAction,
  type ProposalDraft,
  ProposalRefusal,
} from '../../ai/actions.ts';
import { digestOf } from '../../ai/conversations.ts';
import { repeatOf } from '../../ai/evidence.ts';
import {
  actionOf,
  type ConfirmedBy,
  finishProposal,
  type ProposalRow,
  readProposals,
  reopenProposal,
  resultOf,
} from '../../ai/proposals.ts';
import { countDailyKey } from '../../ai-limit.ts';
import { type TenantContext, tenantContext } from '../../middleware/context.ts';
import { publishedConfig } from '../../role-access.ts';
import {
  type DecideInput,
  decide,
  reactsTo,
  resolveName,
  resolvePerson,
  SAVES_PER_DAY,
  SAVES_PER_TURN,
  savesKey,
  takeCovered,
} from '../index.ts';
import { lookOf } from '../permit.ts';
import { ruleOf } from '../rules/index.ts';
import type { CoversOf, Permit } from '../rules/types.ts';
import type { RunDeps } from '../run.ts';
import { AUTOSAVE_FEATURE, assistantState, readSettings } from '../state.ts';
import { reportRunError, type TurnDeps } from './call.ts';
import { PERMIT_MS, type PermitNames, permitIn, permitOf, type StoredPermit } from './permit.ts';
import { type Begin, storeInTurn, turnProposals } from './proposals.ts';
import {
  type Lease,
  ownTurn,
  readTogether,
  saveTurn,
  TurnLostError,
  type TurnRow,
} from './store.ts';
import type { ToolRun } from './tools.ts';

type State = Awaited<ReturnType<TurnDeps['state']>>;

/** A save of one record that a permit can name, as `covers` of its rule reads it. */
interface Unasked {
  action: Extract<ProposalAction, { kind: 'create' | 'update' }>;
  covers: CoversOf;
  class: DecideInput['class'];
  input: unknown;
}

const PATHS = { create: 'records.create', update: 'records.update' } as const;

/** The action as one that may go unasked; null for every other kind, and without `covers`. */
function unaskedOf(action: ProposalAction): Unasked | null {
  if (action.kind !== 'create' && action.kind !== 'update') return null;
  const rule = ruleOf(PATHS[action.kind]);
  if (rule?.class !== 'write' || !rule.covers) return null;
  const { typeId, recordId, values } = action;
  // The id of a new record is ours, not the model's: no permit can hold it.
  const input = { typeId, values, ...(action.kind === 'update' ? { id: recordId } : {}) };
  return { action, covers: rule.covers, class: rule.class, input };
}

// ---------- deciding ----------

/**
 * What `decide` is told of a change now, as if the user's words covered it; null when that alone says
 * that it is asked. Nothing is counted and no model is asked. The user's own switch comes first: with it
 * on, which is the default, a proposal costs one small read more.
 */
async function factsOf(
  ctx: TenantContext,
  { action, class: cls }: Unasked,
  stateNow: () => Promise<State>,
  savesInTurn: number,
): Promise<DecideInput | null> {
  const { askBeforeSaving } = await readSettings(ctx.db, ctx.user.id);
  if (askBeforeSaving) return null;
  const { mode, featuresOn, autosave } = await stateNow();
  const facts: DecideInput = {
    class: cls,
    mode,
    autosave: featuresOn && autosave === true,
    askBeforeSaving,
    covered: true,
    reacts: false,
    savesInTurn,
    dayAllowed: true,
  };
  if (decide(facts) !== 'run') return null;
  const event = action.kind === 'create' ? 'created' : 'updated';
  const reacts = await reactsTo(ctx, action.typeId, event, Object.keys(action.values));
  return decide({ ...facts, reacts }) === 'run' ? { ...facts, reacts } : null;
}

/** Whether the name the user typed still means that id, and nothing else. */
async function isStillNamed(
  ctx: TenantContext,
  typeId: string,
  { of, name, id }: PermitNames[number],
): Promise<boolean> {
  if (!of.startsWith('option:')) {
    const found = await (of === 'person' ? resolvePerson(ctx, name) : resolveName(ctx, of, name));
    return found.kind === 'one' && found.id === id;
  }
  // The options as they are published now: those of the context are as old as the request.
  const fieldId = of.slice('option:'.length);
  const published = await publishedConfig(ctx.tenant.id);
  const field = published?.effective.objects.find(
    (each) => each.kind === 'field' && each.id === fieldId,
  );
  const body = field?.body as
    | { typeId?: string; options?: { id: string; label: Record<string, string> }[] }
    | undefined;
  if (body?.typeId !== typeId) return false;
  const looks = lookOf(name);
  const called = (body.options ?? []).filter(({ label }) =>
    Object.values(label).some((each) => lookOf(each) === looks),
  );
  return called.length === 1 && called[0]?.id === id;
}

/**
 * Whether the change is still what the user meant when they wrote: each name means the same id, the
 * record has exactly the version the change was proposed on, and nobody has changed it since the message
 * but this turn. The store asks none of it: it merges a save with a record that was renamed meanwhile.
 */
export async function stillMeant(
  ctx: TenantContext,
  turn: Pick<TurnRow, 'id' | 'createdAt'>,
  names: PermitNames,
  action: Unasked['action'],
): Promise<boolean> {
  // A permit holds one change with one value, so all its names are of this change.
  for (const name of names) if (!(await isStillNamed(ctx, action.typeId, name))) return false;
  if (action.kind === 'create') return true;
  const { typeId, recordId, expectedVersion } = action;
  const record = await ctx.store.get(typeId, recordId);
  if (record?.version !== expectedVersion) return false;
  if (Date.parse(record.updatedAt) < Date.parse(turn.createdAt)) return true;
  const own = (await turnProposals(ctx.db, ctx.user.id, turn.id)).flatMap((row) => {
    const result = row.typeId === typeId && row.recordId === recordId ? resultOf(row) : null;
    return result && 'version' in result ? [result.version] : [];
  });
  return own.length > 0 && Math.max(...own) === record.version;
}

/** Reports what failed while deciding; that the turn is lost is no failure. */
function noted(ctx: TenantContext, error: unknown): void {
  if (!(error instanceof TurnLostError)) reportRunError(ctx, error);
}

/** Whether the change of this call is to be saved unasked; the day is counted when all else says so. */
async function mayTry(
  ctx: TenantContext,
  run: ToolRun,
  change: Unasked,
  dependsOn: readonly string[],
): Promise<boolean> {
  const { held, clock, signal, deps } = run;
  // Without the feature when the request came nothing more is asked; it is read again below.
  if (!ctx.features.includes(AUTOSAVE_FEATURE)) return false;
  // A record that is only proposed has no name the user could have meant.
  if (dependsOn.length > 0 || !clock.maySave()) return false;
  try {
    const facts = await factsOf(ctx, change, () => deps.state({ fresh: true }), held.row.saves);
    if (!facts) return false;
    const given = await permitOf(ctx, held, { clock, signal, deps });
    // This only looks; the entry is taken in the transaction.
    const covered = change.covers(given?.permit ?? null, change.input) !== null;
    if (!given || decide({ ...facts, covered }) !== 'run') return false;
    const { id: userId } = ctx.user;
    const dayAllowed = await countDailyKey(savesKey(ctx.tenant.id, userId), SAVES_PER_DAY);
    if (decide({ ...facts, covered, dayAllowed }) !== 'run') return false;
    return (await stillMeant(ctx, held.row, given.names, change.action)) && clock.maySave();
  } catch (error) {
    noted(ctx, error);
    return false;
  }
}

// ---------- storing and saving ----------

/** The turn as it is under its lock allows no save any more; never leaves `saveOrPropose`. */
class AskInstead extends Error {}

/** What stores the proposal as `running`: the entry of the permit is looked for and taken in one step. */
const beginOf = ({ covers, input }: Unasked, lease: Lease): Begin => ({
  decidedBy: 'switch',
  async also(tx, turn) {
    const given = permitIn(turn.permit);
    if (!given || !(turn.saves < SAVES_PER_TURN)) throw new AskInstead();
    if (!takeCovered(covers, given.permit, input)) throw new AskInstead();
    await saveTurn(tx, lease, { permit: { state: 'given', ...given }, saves: turn.saves + 1 });
  },
});

/**
 * Stores the proposal of one call and saves it at once when the user's words and their switch allow it;
 * else it is an open card. `row` is the proposal as it is then; `tried`: this call began to save it.
 * Throws what `storeInTurn` throws, and what ends a call while it saves: the row is `running` then, and
 * the next call goes on with it (`finishUnasked`).
 */
export async function saveOrPropose(
  ctx: TenantContext,
  run: ToolRun,
  call: { name: string; input: unknown },
  draft: ProposalDraft,
  dependsOn: string[],
): Promise<{ row: ProposalRow; created: boolean; tried: boolean }> {
  const ask = async () => ({
    ...(await storeInTurn(ctx, run, call, draft, { dependsOn })),
    tried: false,
  });
  const change = unaskedOf(draft.action);
  if (!change || !(await mayTry(ctx, run, change, dependsOn))) return ask();
  const { lease } = run.held;
  let stored: Awaited<ReturnType<typeof storeInTurn>>;
  try {
    stored = await storeInTurn(ctx, run, call, draft, { dependsOn, begin: beginOf(change, lease) });
  } catch (error) {
    if (!(error instanceof AskInstead)) throw error;
    return ask();
  }
  const { row, created } = stored;
  // The change was there already: whoever stored it decides it.
  if (!created || row.state !== 'running') return { row, created, tried: false };
  // The write may have waited for its lock until no save may start any more.
  if (!run.clock.maySave()) {
    await reopenProposal(ctx, row, lease);
    return { row: await rowNow(ctx, row), created, tried: true };
  }
  const saved = await finishUnasked(ctx, row, { lease, begun: 'now' }, run.deps.actions);
  return { row: saved, created, tried: true };
}

const rowNow = async (ctx: TenantContext, row: ProposalRow): Promise<ProposalRow> =>
  (await readProposals(ctx.db, ctx.user.id, [row.id])).get(row.id) ?? row;

/** Begun by the switch, and neither done nor taken over by a press. */
const isOurs = (row: ProposalRow): boolean => row.state === 'running' && row.decidedBy === 'switch';

/**
 * Carries out what the switch began, `now` by this call or `before` by one that was killed, and answers
 * its row. What was saved is marked; what may not be saved any more is an open card again. An action
 * that leaves no evidence is never opened again after a kill: `safe` becomes `unknown`, `once` stays
 * `running`. Throws `TurnLostError` for a call that has lost its turn (a cancelled one leaves an open
 * card), and what a busy database throws.
 */
export async function finishUnasked(
  ctx: TenantContext,
  row: ProposalRow,
  { lease, begun }: { lease: Lease; begun: NonNullable<ConfirmedBy['begun']> },
  deps: RunDeps = {},
): Promise<ProposalRow> {
  const now = () => rowNow(ctx, row);
  try {
    await confirmProposal(ctx, row.id, { decidedBy: 'switch', lease, begun }, deps);
    return now();
  } catch (error) {
    // Cancelled or ended before the save: nobody comes back to it, so the user gets its card. While
    // another call has the turn, that one decides.
    if (error instanceof TurnLostError && error.why !== 'lease') {
      const left = await now();
      if (isOurs(left) && left.kind !== 'action') await reopenProposal(ctx, left);
    }
    if (!(error instanceof ProposalRefusal)) throw error;
  }
  const left = await now();
  if (!isOurs(left)) return left;
  const repeat = left.kind === 'action' && begun === 'before' ? repeatOf(left) : 'command';
  if (repeat === 'once') return left;
  if (repeat === 'safe') await finishProposal(ctx, left, 'unknown');
  else await reopenProposal(ctx, left, lease);
  return now();
}

// ---------- the last look ----------

/** Whether the permit had this change, and the entry of it was taken: on a copy without the mark. */
const wasCovered = ({ covers, input }: Unasked, { source, changes }: Permit): boolean =>
  changes.some(
    (entry) =>
      entry.used && covers({ source, changes: [{ ...entry, used: false }] }, input) !== null,
  );

/** The permit of the turn while its message still allows anything. */
function permitNow({ permit, createdAt }: TurnRow): StoredPermit | null {
  return Date.now() - Date.parse(createdAt) < PERMIT_MS ? permitIn(permit) : null;
}

/**
 * Whether the user has the rights the turn began with. Those of `ctx` are as old as its request, and a
 * call works for many seconds; a press is a request of its own. Without a way to ask it is no.
 */
async function hasSameRights(ctx: TenantContext, turn: TurnRow): Promise<boolean> {
  const now = await ctx.freshAccess?.();
  return now !== undefined && digestOf(tenantContext(now)) === turn.accessDigest;
}

/**
 * Whether the user has asked to stop, or to be asked, while everything else was looked up: that takes
 * several reads. Throws `TurnLostError` for a cancelled turn, as the first look does.
 */
async function stillWanted(ctx: TenantContext, { id, userId, leaseId }: TurnRow): Promise<boolean> {
  if (leaseId === null) return false;
  const { askBeforeSaving } = await readTogether(ctx.db, async (db) => {
    const settings = await readSettings(db, userId);
    await ownTurn(db, { turnId: id, userId, leaseId });
    return settings;
  });
  return !askBeforeSaving;
}

/**
 * Whether a proposal that the switch began may still be saved without a question: everything under
 * "deciding" with the values of now, but for the day, which was counted, and the user's rights. Asked by `confirmProposal` as
 * the last thing before the write. A failure is reported and means no; `TurnLostError` is thrown.
 */
export async function mayStillSave(
  ctx: TenantContext,
  row: ProposalRow,
  lease: Lease | undefined,
  { mode }: Pick<RunDeps, 'mode'> = {},
): Promise<boolean> {
  if (row.decidedBy !== 'switch' || !lease || lease.turnId !== row.turnId) return false;
  const change = unaskedOf(actionOf(row));
  if (!change) return false;
  try {
    const turn = await ownTurn(ctx.db, { ...lease, userId: ctx.user.id });
    const given = permitNow(turn);
    if (!given || !wasCovered(change, given.permit)) return false;
    if (!(await hasSameRights(ctx, turn))) return false;
    const state = () => assistantState(ctx, { fresh: true, mode });
    // `saves` of the turn holds this one already.
    if (!(await factsOf(ctx, change, state, Math.max(0, turn.saves - 1)))) return false;
    return (
      (await stillMeant(ctx, turn, given.names, change.action)) && (await stillWanted(ctx, turn))
    );
  } catch (error) {
    if (error instanceof TurnLostError) throw error;
    noted(ctx, error);
    return false;
  }
}
