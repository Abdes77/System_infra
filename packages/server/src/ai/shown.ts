// The parts of an answer as the person is shown them (docs/design/part-13.md §4.5; docs/design/part-46.md
// D5; tracks T13B and TAS1), and the card of a proposal. The rows are of `./proposals.ts`.
//
// A message holds only the id of a proposal. Its part is made here from the row each time it is
// read, so it has the state of now and only values of fields the person may write now. A confirmed
// create or update is a copy of the record it wrote, and that record is not in the answer's
// grounds: its values and record id are shown only while the person's own store returns the record.
// The part of a workflow start names the workflow as it is published now, only while it is a button
// workflow of the person's roles, and its record only while the person may read the trigger's type.
//
// A proposal of a turn of the assistant also has its card (`cardOfProposal`), drawn from the stored
// change with what the person may read now, never from a model's words and never kept.
//
// Apart from `./proposals.ts`, which says nothing to anybody and is imported by what a card reads.
import { createHash } from 'node:crypto';
import { ForbiddenError } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { canonicalJson } from '@erp/workflow';
import { type ActionCard, cardOf } from '../assistant/card.ts';
import type { UnsavedNames } from '../assistant/names.ts';
import { inputToRun } from '../assistant/propose.ts';
import { readable } from '../feed/filter.ts';
import type { TenantContext } from '../middleware/context.ts';
import { localeOf } from '../procedures/approvals.ts';
import { namedButtons } from '../procedures/workflows.ts';
import { textIn } from '../workflows/render.ts';
import type { ProposalAction, ProposalDraft } from './actions.ts';
import { type AskedAnswer, answerShown, closedFor, digestOf, readerOf } from './conversations.ts';
import { allCarriedOut, isUnknownNow } from './evidence.ts';
import type { AnswerPart, StoredPart } from './parts.ts';
import { actionOf, isBegun, type ProposalRow, readProposals } from './proposals.ts';

type ProposalPart = Extract<AnswerPart, { kind: 'proposal' }>;

// ---------- the card ----------

/** The procedure and the input that carry an action out, as the card shows them. */
function callOfAction(action: ProposalAction, commandId: string): { path: string; input: unknown } {
  switch (action.kind) {
    case 'create': {
      // The id the server gave the record says nothing to a person, so the card leaves it out.
      const { typeId, values } = action;
      return { path: 'records.create', input: { typeId, values, commandId } };
    }
    case 'update': {
      const { typeId, recordId: id, expectedVersion, values } = action;
      return { path: 'records.update', input: { typeId, id, expectedVersion, values, commandId } };
    }
    case 'workflow': {
      const { workflowId, recordId } = action;
      const input = { workflowId, ...(recordId === undefined ? {} : { recordId }), commandId };
      return { path: 'workflows.start', input };
    }
    case 'action': {
      const { procedure: path, input } = action;
      return { path, input: inputToRun(path, input, commandId) };
    }
  }
}

/** The field types whose value can stand for a record that has no label, as for one that is saved. */
const NAME_TYPES = ['text', 'longText', 'email', 'phone'];

/** What a record that an open create will make is called on its own card; null for no name. */
async function unsavedName(
  ctx: TenantContext,
  row: ProposalRow,
  all: ReadonlyMap<string, ProposalRow>,
): Promise<string | null> {
  const card = await cardOfProposal(ctx, row, all);
  if (card.kind === 'hidden') return null;
  // The rows of the fields stand in the order of the values; every other row has a key of ours.
  const fields = card.rows.filter(({ labelKey }) => labelKey === undefined);
  const labelId = ctx.config.recordTypes.find(({ id }) => id === row.typeId)?.labelFieldId;
  const label = fields[Object.keys(row.values ?? {}).indexOf(labelId ?? '')];
  const texts = fields.filter(({ type }) => NAME_TYPES.includes(type ?? ''));
  for (const each of [label, ...texts]) {
    if (typeof each?.value === 'string' && each.value.trim() !== '') return each.value;
  }
  return null;
}

/**
 * The card of an action with the command id it has or will have. `dependsOn`: the proposals of the
 * same turn whose records it may name, looked up in `all`; only a create that is open, or is
 * being carried out, gives a name.
 */
export async function cardOfAction(
  ctx: TenantContext,
  { action, commandId }: Pick<ProposalDraft, 'action' | 'commandId'>,
  dependsOn: readonly string[],
  all: ReadonlyMap<string, ProposalRow>,
): Promise<ActionCard> {
  const unsaved = new Map<string, { typeId: string; name: string }>();
  for (const id of dependsOn) {
    const first = all.get(id);
    if (first?.kind !== 'create' || first.typeId === null || first.recordId === null) continue;
    // One that is being carried out may not be there yet; it still waits for no answer of the user.
    if (!['proposed', 'running'].includes(stateNow(first, all))) continue;
    const name = await unsavedName(ctx, first, all);
    if (name !== null) unsaved.set(first.recordId, { typeId: first.typeId, name });
  }
  const { path, input } = callOfAction(action, commandId);
  return cardOf(ctx, path, input, unsaved satisfies UnsavedNames);
}

/**
 * The card of a stored proposal of any kind, made now with what the user may read now. The one place
 * for it: whoever shows, compares or says a card calls this. `all`: the proposals it depends on, when
 * the caller has them already.
 */
export async function cardOfProposal(
  ctx: TenantContext,
  row: ProposalRow,
  all?: ReadonlyMap<string, ProposalRow>,
): Promise<ActionCard> {
  const known = all ?? (row.dependsOn.length === 0 ? new Map() : await withEarlier(ctx, [row.id]));
  return cardOfAction(ctx, { ...row, action: actionOf(row) }, row.dependsOn, known);
}

/** The fingerprint of a card: another one says that what the user would confirm has changed. */
export const cardHashOf = (card: Extract<ActionCard, { kind: 'card' }>): string =>
  createHash('sha256').update(canonicalJson(card)).digest('hex');

// ---------- showing ----------

/** The records the confirmed proposals wrote that the person's own store returns now. */
async function readableRecords(
  ctx: TenantContext,
  rows: Iterable<ProposalRow>,
): Promise<ReadonlySet<string>> {
  const byType = new Map<string, Set<string>>();
  for (const { state, typeId, recordId } of rows) {
    if (state !== 'confirmed' || typeId === null || recordId === null) continue;
    byType.set(typeId, (byType.get(typeId) ?? new Set()).add(recordId));
  }
  const found = new Set<string>();
  for (const [typeId, ids] of byType) {
    try {
      for (const row of await ctx.store.getMany(typeId, [...ids])) found.add(row.id);
    } catch (error) {
      if (!(error instanceof ForbiddenError || error instanceof NotFoundError)) throw error;
    }
  }
  return found;
}

/** What a part says of a workflow; `typeId` only when the person may read the trigger's type. */
type ShownWorkflow = { name: string; typeId?: string };

/**
 * The workflows of `rows` as they are published now, by id. Only an enabled button workflow whose
 * roles the person holds is in it, as `list_workflows` would name it: not one that is gone or off,
 * nor one that became another role's since it was proposed (T13BS07 review).
 */
async function shownWorkflows(
  ctx: TenantContext,
  rows: Iterable<ProposalRow>,
): Promise<ReadonlyMap<string, ShownWorkflow>> {
  const shown = new Map<string, ShownWorkflow>();
  const ids = new Set([...rows].map((row) => row.workflowId).filter((id) => id !== null));
  if (ids.size === 0) return shown;
  const lang = await localeOf(ctx);
  for (const [id, { name, trigger }] of await namedButtons(ctx, ids)) {
    const type = ctx.config.recordTypes.find((t) => t.id === trigger.typeId);
    const typeId = type && (await readable(readerOf(ctx), type.id)) ? type.id : undefined;
    shown.set(id, { name: textIn(name, lang), ...(typeId === undefined ? {} : { typeId }) });
  }
  return shown;
}

/**
 * What the part of a workflow start says beyond its state. While it can be confirmed (`open`), one
 * whose record is left out has no name either: a card without the name has no Confirm.
 */
function workflowPartOf(
  row: ProposalRow,
  workflow: ShownWorkflow | undefined,
  open: boolean,
): Partial<ProposalPart> {
  const { workflowId, workflowRecordId, state, result } = row;
  if (workflowId === null) return {};
  const recordLeftOut = workflowRecordId !== null && workflow?.typeId === undefined;
  return {
    workflowId,
    ...(workflow && !(open && recordLeftOut) ? { workflowName: workflow.name } : {}),
    ...(workflow?.typeId !== undefined && workflowRecordId !== null
      ? { typeId: workflow.typeId, recordId: workflowRecordId }
      : {}),
    ...(state === 'confirmed' && result && 'runId' in result ? { runId: result.runId } : {}),
  };
}

/** The proposals `ids` with those to confirm before them, and before these, by id. */
async function withEarlier(
  ctx: TenantContext,
  ids: readonly string[],
): Promise<Map<string, ProposalRow>> {
  const rows = new Map<string, ProposalRow>();
  let next = ids;
  while (next.length > 0) {
    const read = await readProposals(ctx.db, ctx.user.id, next);
    for (const [id, row] of read) rows.set(id, row);
    next = [...read.values()].flatMap((row) => row.dependsOn).filter((id) => !rows.has(id));
  }
  return rows;
}

/**
 * The state as it is shown. `expired` is worked out here and never written: past its hour, or a
 * proposal to confirm before it can no longer be confirmed; so is `unknown`, of a `running` action that
 * nobody can finish any more. A begun one of a turn has no hour.
 */
function stateNow(row: ProposalRow, all: ReadonlyMap<string, ProposalRow>): ProposalRow['state'] {
  if (isUnknownNow(row)) return 'unknown';
  if (row.state !== 'proposed' || (row.turnId !== null && isBegun(row))) return row.state;
  const isOver = (id: string) => {
    const first = all.get(id);
    return !first || ['dismissed', 'failed', 'expired'].includes(stateNow(first, all));
  };
  return row.pastExpiry || row.dependsOn.some(isOver) ? 'expired' : 'proposed';
}

/**
 * The part of one proposal as the person may see it now; `state` is that of `stateNow`. The part has
 * no member for "something is left out", so while the proposal can be confirmed it holds all the values
 * or none: a card without values has no Confirm, and nobody confirms a value that was not shown.
 */
function partOf(
  ctx: TenantContext,
  row: ProposalRow,
  state: ProposalRow['state'],
  readableIds: ReadonlySet<string>,
  workflows: ReadonlyMap<string, ShownWorkflow>,
): ProposalPart {
  const part: ProposalPart = {
    kind: 'proposal',
    proposalId: row.id,
    action: row.kind,
    state,
    expiresAt: row.expiresAt,
    ...(state === 'proposed' && row.decided ? { begun: true } : {}),
    ...(state === 'failed' && row.result && 'code' in row.result ? { code: row.result.code } : {}),
  };
  if (row.kind === 'action') return part;
  if (row.kind === 'workflow') {
    const workflow = workflows.get(row.workflowId ?? '');
    return { ...part, ...workflowPartOf(row, workflow, state === 'proposed') };
  }
  const type = ctx.config.recordTypes.find((t) => t.id === row.typeId);
  if (!type) return part;
  part.typeId = type.id;
  // The record of a confirmed one is out of the person's reach, or gone.
  if (state === 'confirmed' && !(row.recordId !== null && readableIds.has(row.recordId))) {
    return part;
  }
  // The record of a create does not exist before it is confirmed.
  if (row.recordId !== null && (row.kind !== 'create' || state === 'confirmed')) {
    part.recordId = row.recordId;
  }
  if (row.values) {
    const writable = new Set(type.fields.filter((f) => !f.readonly).map((f) => f.id));
    const all = Object.entries(row.values);
    const shown = all.filter(([fieldId]) => writable.has(fieldId));
    if (state !== 'proposed' || shown.length === all.length) {
      part.values = Object.fromEntries(shown);
    }
  }
  return part;
}

const proposalIdsOf = (parts: readonly (readonly StoredPart[])[]): string[] =>
  parts.flat().flatMap((p) => (p.kind === 'proposal' ? [p.proposalId] : []));

/** Makes every begun row of `all` whose action was carried out `confirmed`; nothing is written. */
async function confirmByEvidence(ctx: TenantContext, all: Map<string, ProposalRow>): Promise<void> {
  const begun = [...all.values()].filter(isBegun);
  if (begun.length === 0) return;
  const done = await ctx.db.read((tx) => allCarriedOut(tx, begun));
  for (const row of begun) {
    const result = done.get(row.id);
    if (result) all.set(row.id, { ...row, state: 'confirmed', result });
  }
}

/** The part of a proposal that says its state and no more; the ids only of what the person may read. */
function barePartOf(
  row: ProposalRow,
  state: ProposalRow['state'],
  types: ReadonlySet<string>,
  records: ReadonlySet<string>,
): ProposalPart {
  const { id: proposalId, kind: action, typeId, recordId, expiresAt } = row;
  const part: ProposalPart = { kind: 'proposal', proposalId, action, state, expiresAt };
  if (typeId === null || !types.has(typeId)) return part;
  part.typeId = typeId;
  if (state === 'confirmed' && recordId !== null && records.has(recordId)) {
    part.recordId = recordId;
  }
  return part;
}

/** The state of a row; begun in the form of the chat, as older rows of a turn are: nobody can say yet. */
function bareState(row: ProposalRow): ProposalRow['state'] {
  if (isUnknownNow(row)) return 'unknown';
  return row.state === 'proposed' && isBegun(row) ? 'running' : row.state;
}

/**
 * The stored parts of messages as the person is shown them, one list per message: the part of a
 * proposal is made from its row as it is now, and left out when this user has no such row. A begun
 * one whose action was carried out is shown `confirmed`; the row is left for the next confirm. One of
 * a turn of the assistant has its card, made now; when that is hidden only its state is told, and an
 * open one is `expired`: nobody can confirm what they may not see. Give
 * it only parts of messages the person may see (`visibleMessages`, `answerShown`).
 */
export async function showParts(
  ctx: TenantContext,
  parts: readonly (readonly StoredPart[])[],
): Promise<AnswerPart[][]> {
  const ids = proposalIdsOf(parts);
  const all = await withEarlier(ctx, ids);
  await confirmByEvidence(ctx, all);
  const rows = [...new Set(ids)].flatMap((id) => all.get(id) ?? []);
  const readableIds = await readableRecords(ctx, rows);
  const workflows = await shownWorkflows(ctx, rows);
  const cards = new Map<string, ActionCard>();
  for (const row of rows) {
    if (row.turnId !== null) cards.set(row.id, await cardOfProposal(ctx, row, all));
  }
  for (const { id, kind, state, recordId } of rows) {
    // The card of a create reads no record, so it would tell what one out of reach was given.
    const isGone = kind === 'create' && state === 'confirmed' && !readableIds.has(recordId ?? '');
    if (isGone && cards.has(id)) cards.set(id, { kind: 'hidden' });
  }
  const hidden = rows.filter(({ id }) => cards.get(id)?.kind === 'hidden');
  const types = await readableTypes(
    ctx,
    hidden.flatMap(({ typeId }) => typeId ?? []),
  );
  const shown = (row: ProposalRow): ProposalPart => {
    const state = stateNow(row, all);
    const card = cards.get(row.id);
    if (card?.kind === 'hidden') {
      const bare = state === 'proposed' ? bareState(row) : state;
      const part = barePartOf(row, bare === 'proposed' ? 'expired' : bare, types, readableIds);
      return state === 'failed' && row.result && 'code' in row.result
        ? { ...part, code: row.result.code }
        : part;
    }
    const part = partOf(ctx, row, state, readableIds, workflows);
    return card ? { ...part, card, cardHash: cardHashOf(card) } : part;
  };
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      if (p.kind !== 'proposal') return [p];
      const row = all.get(p.proposalId);
      return row ? [shown(row)] : [];
    }),
  );
}

/** Those of `typeIds` that are in the caller's schema and that they may read. */
export async function readableTypes(
  ctx: TenantContext,
  typeIds: Iterable<string>,
): Promise<ReadonlySet<string>> {
  const known = new Set(ctx.config.recordTypes.map(({ id }) => id));
  const found = new Set<string>();
  for (const id of new Set(typeIds)) {
    if (known.has(id) && (await readable(readerOf(ctx), id))) found.add(id);
  }
  return found;
}

/**
 * What is told of answers that may not be shown (withheld, or in a conversation that is closed for
 * the person), one list per message: a proposal of a turn of the assistant that is saved, or of which
 * nobody can say yet whether it is, as a bare part. Never a value, a name, a text, a component or an
 * open proposal: they may hold what was read in a record or field that is out of reach now. An answer
 * of the chat has no such proposal, so nothing is told of it.
 */
export async function savedParts(
  ctx: TenantContext,
  parts: readonly (readonly StoredPart[])[],
): Promise<AnswerPart[][]> {
  const read = await readProposals(ctx.db, ctx.user.id, proposalIdsOf(parts));
  const all = new Map([...read].filter(([, { turnId }]) => turnId !== null));
  if (all.size === 0) return parts.map(() => []);
  await confirmByEvidence(ctx, all);
  const rows = [...all.values()];
  const types = await readableTypes(
    ctx,
    rows.flatMap(({ typeId }) => typeId ?? []),
  );
  const records = await readableRecords(ctx, rows);
  const barePart = (row: ProposalRow): ProposalPart[] => {
    const state = bareState(row);
    const isTold = state === 'confirmed' || state === 'running' || state === 'unknown';
    return isTold ? [barePartOf(row, state, types, records)] : [];
  };
  return parts.map((message) =>
    message.flatMap((p): AnswerPart[] => {
      const row = p.kind === 'proposal' ? all.get(p.proposalId) : undefined;
      return row ? barePart(row) : [];
    }),
  );
}

/**
 * The parts of an answer that was stored before, as the person may see them now: all of them, or only
 * `savedParts` when the answer is withheld or its conversation is closed for them, which this look
 * closes when their access is another one now.
 */
export async function partsNow(
  ctx: TenantContext,
  asked: AskedAnswer,
): Promise<{ closed: boolean; parts: AnswerPart[] }> {
  const { conversationId, message } = asked.answer;
  const closed = await closedFor(ctx, { id: conversationId, ...asked.conversation }, digestOf(ctx));
  const whole = !closed && (await answerShown(readerOf(ctx), asked));
  const [parts = []] = await (whole ? showParts : savedParts)(ctx, [message.parts]);
  return { closed, parts };
}
