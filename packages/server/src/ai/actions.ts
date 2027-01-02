// What the assistant may propose (docs/design/part-13.md; track T13B): a create or an update of a
// record, checked as the record store would check it, or the start of a button workflow, checked as
// `workflows.start` would check it (T13BS04B); each is kept as a draft. A turn of the assistant may
// also propose any other action of its list (`InTurn.action`, TAS1S05). Nothing is written by a
// proposal: the draft is stored and shown by the conversation and runs only when the user confirms
// it. The checks, the tools and `performAction` take only the caller's context and know no
// conversation, so another loop (part 46) can use them.
//
// `confirmProposal` (T13BS03A) performs the stored action once: with the command id fixed at the
// proposal, through the caller's own record store or the start path of `workflows.start`, between the
// two writes `beginProposal` and `finishProposal` of `./proposals.ts`. Pressed twice, at the same time
// or after a crash in between, it gives one record or one run, and one answer. No transaction is
// open while the action runs. It is the only function that carries out a stored proposal, of the chat
// or of a turn of the assistant (TAS1S06a), whoever confirms it (`ConfirmedBy`).
//
// Any other action (TAS1S06b) runs through `runAction`, and how it is repeated depends on its rule.
// With a command id, or when running it twice gives the same state, it may run again: a press waits
// until the call that began it must be over, the next call of the turn does not. `once` is run only by
// the call whose own write began it. It is `failed` only when its first run was refused; when nobody
// can say what became of it, it is `unknown`.
//
// What the switch saves without a question (TAS1S08) was stored as `running` when `../assistant/turns/
// autosave.ts` decided it. Here everything is asked once more as the last thing before the write
// (`mayStillSave`); what does not hold any more opens the card again.
import { schemas } from '@erp/api-contract';
import { ForbiddenError, ValidationError, type ValidationIssue } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  ConflictError,
  checkWrite,
  NotFoundError,
  type RecordRow,
  type ValuesPatch,
} from '@erp/records';
import { canonicalJson } from '@erp/workflow';
import { z } from 'zod';
import type { ModelToolCall, ModelToolResult, ModelTools } from '../adapters/model.ts';
import type { ActionCard } from '../assistant/card.ts';
import { assistantMode } from '../assistant/mode.ts';
import { inputToRun } from '../assistant/propose.ts';
import { type ActionResult, type RunDeps, runAction } from '../assistant/run.ts';
import { mayStillSave } from '../assistant/turns/autosave.ts';
import { atPoint } from '../assistant/turns/points.ts';
import { previewAsked } from '../device/mode.ts';
import { readable } from '../feed/filter.ts';
import { type QuotaRefusal, quotaRefusal } from '../limits/quota.ts';
import { liveRecordsOf } from '../limits/record-count.ts';
import type { TenantContext } from '../middleware/context.ts';
import {
  ButtonStartError,
  checkButtonStart,
  monthRunsUsedUp,
  startableButtons,
  startButton,
} from '../procedures/workflows.ts';
import { givenText, holdsCutOf } from './clip.ts';
import type { OwnWriter } from './conversations.ts';
import { DONE, evidenceOf, isUnknownNow, PRESS_WAIT_S, repeatOf } from './evidence.ts';
import { failure } from './parts.ts';
import {
  actionOf,
  beginProposal,
  type ConfirmedBy,
  finishProposal,
  isBegun,
  markDismissed,
  ProposalRefusal,
  type ProposalRefusalCode,
  type ProposalRefusalData,
  type ProposalRow,
  readProposals,
  refuseUnlessProposed,
  reopenProposal,
  resultOf,
  scopeOf,
} from './proposals.ts';
import { cardHashOf, cardOfProposal } from './shown.ts';

export {
  type ConfirmedBy,
  ProposalRefusal,
  type ProposalRefusalCode,
  type ProposalRefusalData,
} from './proposals.ts';

export type ProposalAction =
  | { kind: 'create'; typeId: string; recordId: string; values: ValuesPatch }
  | {
      kind: 'update';
      typeId: string;
      recordId: string;
      expectedVersion: number;
      values: ValuesPatch;
    }
  | { kind: 'workflow'; workflowId: string; recordId?: string }
  /** Any other action, by its path; `input` is without what the server makes (`serverMade`). */
  | { kind: 'action'; procedure: string; input: Record<string, unknown> };

/**
 * What an action gave: the record and the version it wrote, or the run it started. Of the kind
 * `action` only that it was done: no output, id or value of it is kept.
 */
export type ProposalResult =
  | { recordId: string; version: number }
  | { runId: string }
  | { done: true };

export interface ProposalDraft {
  id: string;
  commandId: string;
  action: ProposalAction;
}

export type ProposalRequest =
  | { kind: 'create'; typeId: string; values: ValuesPatch }
  | { kind: 'update'; typeId: string; id: string; expectedVersion: number; values: ValuesPatch }
  | { kind: 'workflow'; workflowId: string; recordId?: string | undefined }
  /** An action by its path, only in a turn; one that has a kind of its own becomes that kind. */
  | { kind: 'action'; procedure: string; input: Record<string, unknown> };

type RecordRequest = Extract<ProposalRequest, { kind: 'create' | 'update' }>;
type WorkflowRequest = Extract<ProposalRequest, { kind: 'workflow' }>;
export type ActionRequest = Extract<ProposalRequest, { kind: 'action' }>;

/** Records read for a check, for the grounds. */
export type Read = { typeId: string; id: string }[];

/** The most proposals of one answer of `ai.converse`. */
export const PROPOSALS_PER_ANSWER = 3;

/** The feature that starting a workflow needs, also on the assistant's proposal. */
const WORKFLOWS_FEATURE = 'workflows.core';

/**
 * What a turn of the assistant adds to the checks (`../assistant/turns/proposals.ts`, TAS1S03a). The
 * chat gives none of it and keeps its own rules.
 */
export interface InTurn {
  /**
   * The records that the open creates of this turn will make, by record id, as the server reads them
   * from the turn's rows. Only such an id may be named although no record has it yet.
   */
  unsaved: ReadonlyMap<string, { proposalId: string; typeId: string }>;
  /** What makes two changes the same one in a turn. */
  keyOf(action: ProposalAction): string;
  /** The card the user would be asked with; one that is hidden is not proposed. */
  card(draft: ProposalDraft, dependsOn: readonly string[]): Promise<ActionCard>;
  /** The checks of an action by its path (`checkAction` of `../assistant/propose.ts`). */
  action(request: ActionRequest, commandId: string): Promise<Checked>;
}

export type Checked =
  | {
      ok: true;
      action: ProposalAction;
      read: Read;
      /** Only in a turn: the proposals whose records the action names. */
      dependsOn?: string[];
    }
  | { ok: false; output: unknown };

const refused = (output: unknown): Checked => ({ ok: false, output });

/**
 * The issues the caller may be told. An issue at a key the caller did not send and may not read
 * (the invalid default of a hidden field) loses its path and code; at a key the caller sent but
 * may not read only `unknown_field` stays, so a hidden field looks like an unknown one.
 */
function toldIssues(
  issues: readonly ValidationIssue[],
  sent: ReadonlySet<string>,
  readable: ReadonlySet<string>,
): { path?: string; code: string }[] {
  const told: { path?: string; code: string }[] = [];
  let anonymous = false;
  for (const { path, code } of issues) {
    if (readable.has(path) || path === 'values' || (sent.has(path) && code === 'unknown_field')) {
      told.push({ path, code });
    } else {
      anonymous = true;
    }
  }
  if (anonymous) told.push({ code: 'invalid' });
  return told;
}

/**
 * Whether a proposed text holds the cut place of a stored text the model was given cut. In a turn
 * the model was given every text through `givenText`, so both sides are compared after it, and a text
 * that is the stored one but for those signs is refused too: it is the model's copy of it.
 */
function sendsCutText(row: RecordRow, values: ValuesPatch, inTurn: boolean): boolean {
  return Object.entries(values).some(([fieldId, value]) => {
    const stored = row.values[fieldId];
    if (typeof stored !== 'string' || typeof value !== 'string') return false;
    if (inTurn && value !== stored && givenText(value) === givenText(stored)) return true;
    return holdsCutOf(stored, value, inTurn);
  });
}

/** What `checkWrite` needs of the caller, as their record store was made. */
const depsOf = (ctx: TenantContext) => ({
  db: ctx.db,
  schema: ctx.schema,
  policy: ctx.policy,
  actor: ctx.actor,
});

/**
 * Whether the caller could start the workflow now. A workflow that is gone or off and one the
 * caller may not start, or not on this record, are refused alike.
 */
async function checkStart(
  ctx: TenantContext,
  request: WorkflowRequest,
  turn?: InTurn,
): Promise<Checked> {
  const forbidden = refused(failure('forbidden', 'the user may not start this workflow'));
  // The start path leaves this feature to its callers.
  if (!ctx.features.includes(WORKFLOWS_FEATURE)) return forbidden;
  // Written as the store writes an id, so the grounds find the record again.
  const workflowId = request.workflowId.toLowerCase();
  const recordId = request.recordId?.toLowerCase();
  // A record this turn has proposed cannot be read yet: everything but the reading is checked.
  const unsaved = recordId === undefined ? undefined : turn?.unsaved.get(recordId);
  let typeId: string | null;
  try {
    const seen = unsaved ? undefined : recordId;
    ({ typeId } = await checkButtonStart(ctx, { workflowId, recordId: seen }));
  } catch (error) {
    if (error instanceof ButtonStartError) return forbidden;
    throw error;
  }
  if (unsaved && !(typeId === unsaved.typeId && (await readable(ctx, unsaved.typeId)))) {
    return forbidden;
  }
  if (await monthRunsUsedUp(ctx)) {
    return refused(failure('limit_runs', 'the workflow runs of this month are used up'));
  }
  if (recordId === undefined) {
    return { ok: true, action: { kind: 'workflow', workflowId }, read: [] };
  }
  if (unsaved) {
    const action: ProposalAction = { kind: 'workflow', workflowId, recordId };
    return { ok: true, action, read: [], dependsOn: [unsaved.proposalId] };
  }
  // With a record the check read it, so the caller may read its type; `typeId` goes nowhere else.
  return {
    ok: true,
    action: { kind: 'workflow', workflowId, recordId },
    read: typeId === null ? [] : [{ typeId, id: recordId }],
  };
}

/**
 * The records that the link values name. `checkWrite` and the store say nothing of a link whose
 * record does not exist, so in a turn each id must be of a record of the link's type that the caller
 * may read, of an open create of the turn with that type, or in the stored value already. Anything
 * else is refused alike: an id that nobody has, one the caller may not see, a proposal that was
 * turned down or is another turn's.
 */
async function checkLinks(
  ctx: TenantContext,
  typeId: string,
  { values, row }: { values: ValuesPatch; row: RecordRow | null },
  { unsaved }: InTurn,
): Promise<{ read: Read; dependsOn: string[] } | { refusal: Checked }> {
  const idsOf = (value: unknown) => [value ?? []].flat() as string[];
  const read: Read = [];
  const dependsOn = new Set<string>();
  const issues: { path: string; code: string }[] = [];
  for (const field of ctx.schema.types.find((t) => t.id === typeId)?.fields ?? []) {
    if (field.type !== 'reference' && field.type !== 'multiReference') continue;
    const target = field.targetTypeId ?? '';
    const stored = new Set(idsOf(row?.values[field.id]));
    const asked: string[] = [];
    for (const id of idsOf(values[field.id])) {
      const waiting = unsaved.get(id);
      if (waiting?.typeId === target) dependsOn.add(waiting.proposalId);
      else if (!stored.has(id)) asked.push(id);
    }
    if (asked.length === 0) continue;
    const found = (await readable(ctx, target)) ? await ctx.store.getMany(target, asked) : [];
    if (found.length < asked.length) issues.push({ path: field.id, code: 'unknown_record' });
    read.push(...found.map(({ id }) => ({ typeId: target, id })));
  }
  if (issues.length === 0) return { read, dependsOn: [...dependsOn] };
  const message = 'a link names no record the user may see and no open proposal of this answer';
  return { refusal: refused(failure('invalid_values', message, issues)) };
}

/**
 * Whether `request` could be done now with the caller's rights. A passed check gives the action
 * with the normalised values (a create gets its record id here) and the records it read. `commandId`
 * is the one the proposal will have: some actions are checked with it.
 */
export async function proposeChecks(
  ctx: TenantContext,
  request: ProposalRequest,
  turn?: InTurn,
  commandId = newId(),
): Promise<Checked> {
  switch (request.kind) {
    case 'workflow':
      return checkStart(ctx, request, turn);
    case 'action':
      // The chat proposes none.
      return turn ? turn.action(request, commandId) : refused(noAction());
    default:
      return checkRecord(ctx, request, turn);
  }
}

/** The one refusal of an action that is unknown, never offered, or not the user's to use. */
export const noAction = () =>
  failure('unknown_action', 'there is no such action, or the user may not use it');

async function checkRecord(
  ctx: TenantContext,
  request: RecordRequest,
  turn?: InTurn,
): Promise<Checked> {
  const type = ctx.config.recordTypes.find((t) => t.id === request.typeId);
  if (!type) return refused(failure('forbidden', 'the user may not change this record type'));
  if (
    request.kind === 'update' &&
    turn?.unsaved.get(request.id.toLowerCase())?.typeId === type.id
  ) {
    const message =
      'this record is only proposed and cannot be changed before it is saved: propose its create with all its values';
    return refused(failure('not_saved_yet', message));
  }
  let checked: Awaited<ReturnType<typeof checkWrite>>;
  try {
    checked = await checkWrite(
      depsOf(ctx),
      request.kind === 'create'
        ? { action: 'create', typeId: type.id, values: request.values }
        : {
            action: 'update',
            typeId: type.id,
            id: request.id,
            values: request.values,
            expectedVersion: request.expectedVersion,
          },
    );
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return refused(failure('forbidden', 'the user may not make this change'));
    }
    if (error instanceof NotFoundError) {
      return refused(failure('not_found', 'there is no such record'));
    }
    if (error instanceof ValidationError) {
      const readable = new Set(type.fields.map((f) => f.id));
      const issues = toldIssues(error.issues, new Set(Object.keys(request.values)), readable);
      return refused(failure('invalid_values', 'the values would be refused', issues));
    }
    throw error;
  }
  const { values, row } = checked;
  const links = turn && (await checkLinks(ctx, type.id, checked, turn));
  if (links && 'refusal' in links) return links.refusal;
  const named = links ? { dependsOn: links.dependsOn } : {};
  if (request.kind === 'create') {
    const action: ProposalAction = { kind: 'create', typeId: type.id, recordId: newId(), values };
    return { ok: true, action, read: links?.read ?? [], ...named };
  }
  if (!row || row.version !== request.expectedVersion) {
    return refused(
      failure('version_conflict', 'the record has another version: read the record again'),
    );
  }
  if (sendsCutText(row, values, turn !== undefined)) {
    return refused(
      failure(
        'cut_value',
        turn
          ? 'a text is the stored one as the tools show it, cut or with other signs for < and >: never send that back'
          : 'a text holds the place where list_records cut it: never send a cut text back',
      ),
    );
  }
  const action: ProposalAction = {
    kind: 'update',
    typeId: type.id,
    recordId: row.id,
    expectedVersion: row.version,
    values,
  };
  const read = [{ typeId: type.id, id: row.id }, ...(links?.read ?? [])];
  return { ok: true, action, read, ...named };
}

// ---------- the tools ----------

export const createInput = z.object({ typeId: z.string(), values: schemas.valuesPatchSchema });
export const updateInput = z.object({
  typeId: z.string(),
  id: z.uuid(),
  expectedVersion: z.number().int(),
  values: schemas.valuesPatchSchema,
});

const listWorkflowsInput = z.object({ typeId: z.string().optional() });
export const workflowInput = z.object({ workflowId: z.uuid(), recordId: z.uuid().optional() });

export const NOTE = 'Nothing changes until the user confirms.';
const HOW = `${NOTE} values is keyed by the field ids of describe_schema; money is in minor units with a currency code; choices are given by option id.`;

const RECORD_TOOLS: ModelTools = {
  propose_create: {
    description: `Proposes a new record of one type. ${HOW}`,
    inputSchema: createInput,
  },
  propose_update: {
    description: `Proposes a change of one record: id and expectedVersion are the record's id and version from list_records, values holds only the fields to change. ${HOW}`,
    inputSchema: updateInput,
  },
};

const WORKFLOW_TOOLS: ModelTools = {
  list_workflows: {
    description:
      'Lists the button workflows the user may start: id, name and the record type each is for (typeId; null when it names none). With typeId only those for that type. It proposes nothing.',
    inputSchema: listWorkflowsInput,
  },
  propose_workflow: {
    description: `Proposes starting one workflow of list_workflows: workflowId is its id, recordId the id of a record of its typeId, only when it is to run on that record. ${NOTE}`,
    inputSchema: workflowInput,
  },
};

const ALL_TOOLS: ModelTools = { ...RECORD_TOOLS, ...WORKFLOW_TOOLS };

/** The tools that propose a change; with `workflows` also the two for starting a workflow. */
export function proposalTools({ workflows }: { workflows: boolean }): ModelTools {
  return workflows ? ALL_TOOLS : RECORD_TOOLS;
}

/** Whether `name` is one of the tools of `proposalTools`, offered or not. */
export const isProposalTool = (name: string): boolean => Object.hasOwn(ALL_TOOLS, name);

/** The change the checked input of a propose tool asks for. */
export function requestOf(name: string, input: unknown): ProposalRequest {
  if (name === 'propose_create') {
    return { kind: 'create', ...(input as z.infer<typeof createInput>) };
  }
  if (name === 'propose_update') {
    return { kind: 'update', ...(input as z.infer<typeof updateInput>) };
  }
  return { kind: 'workflow', ...(input as z.infer<typeof workflowInput>) };
}

type UpdateAction = Extract<ProposalAction, { kind: 'update' }>;

/**
 * Two actions are the same change; the record id a create was given does not count. An update given
 * without its version is compared without it (a turn does that, the chat does not).
 */
export function sameAs(action: ProposalAction | Omit<UpdateAction, 'expectedVersion'>): string {
  if (action.kind !== 'create') return canonicalJson(action);
  const { recordId: _recordId, ...rest } = action;
  return canonicalJson(rest);
}

/** The refusal of a proposal past the `max` of one answer. */
export const tooManyProposals = (max: number) =>
  failure('too_many_proposals', `at most ${max} proposals per answer`);

/** Never says which it is: what is hidden from the user must not be told by a refusal. */
const notShown = () =>
  failure(
    'not_shown',
    'the input has a member that the action does not know, or it names something that cannot be shown to the user, or leaves out what says it: use only ids that the tools gave you and only the members of the schema',
  );

/**
 * Checks one proposal. A passed one gives a draft; one equal to a draft of `so.made` gives that
 * proposal's id and no draft. `read`: the records the checks read, for the grounds. In a turn
 * (`so.turn`) a proposal whose card would be hidden is refused, so none is born `expired`.
 */
export async function draftOf(
  ctx: TenantContext,
  request: ProposalRequest,
  so: { made: readonly ProposalDraft[]; max: number; turn?: InTurn },
): Promise<
  | { refusal: unknown }
  | { proposalId: string; draft?: ProposalDraft; read: Read; dependsOn: string[] }
> {
  const { turn } = so;
  const commandId = newId();
  const checked = await proposeChecks(ctx, request, turn, commandId);
  if (!checked.ok) return { refusal: checked.output };
  const { action, read, dependsOn = [] } = checked;
  const keyOf = turn?.keyOf ?? sameAs;
  const key = keyOf(action);
  const same = so.made.find((draft) => keyOf(draft.action) === key);
  if (same) return { proposalId: same.id, read, dependsOn };
  if (so.made.length >= so.max) return { refusal: tooManyProposals(so.max) };
  const draft: ProposalDraft = { id: newId(), commandId, action };
  if (turn && (await turn.card(draft, dependsOn)).kind === 'hidden') return { refusal: notShown() };
  return { proposalId: draft.id, draft, read, dependsOn };
}

/**
 * Runs one proposal call of the chat. A passed call gives a draft; one equal to a draft of `so.made`
 * answers that proposal's id and gives none; a failed one is a tool error. `list_workflows` only
 * answers its list. `so.workflows`: whether the workflow tools were offered. `read`: the records the
 * call read, for the grounds.
 */
export async function runProposalTool(
  ctx: TenantContext,
  call: ModelToolCall,
  so: { made: readonly ProposalDraft[]; max: number; workflows: boolean },
): Promise<{ result: ModelToolResult; draft?: ProposalDraft; read: Read }> {
  const result = (output: unknown, isError = false): ModelToolResult => ({
    id: call.id,
    name: call.name,
    output,
    isError,
  });
  const refuse = (output: unknown) => ({ result: result(output, true), read: [] });
  const tools = proposalTools(so);
  const spec = Object.hasOwn(tools, call.name) ? tools[call.name] : undefined;
  if (!spec) return refuse(failure('unknown_tool', `there is no tool "${call.name}"`));
  const parsed = spec.inputSchema.safeParse(call.input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return refuse(failure('invalid_input', 'the input does not match the tool', issues));
  }
  if (call.name === 'list_workflows') {
    const { typeId } = parsed.data as z.infer<typeof listWorkflowsInput>;
    return { result: result({ workflows: await startableButtons(ctx, typeId) }), read: [] };
  }
  const { made, max } = so;
  const drafted = await draftOf(ctx, requestOf(call.name, parsed.data), { made, max });
  if ('refusal' in drafted) return refuse(drafted.refusal);
  const { proposalId, draft, read } = drafted;
  return {
    result: result({ proposed: true, proposalId, note: NOTE }),
    ...(draft ? { draft } : {}),
    read,
  };
}

// ---------- confirm and dismiss ----------

/**
 * The issues of a refused create or update as the person may be told them. One at a field that is
 * hidden from them and that the proposal does not name as unknown (the default of a hidden field,
 * no longer valid) loses its path and code, as `toldIssues` does when a change is proposed.
 */
function toldAtConfirm(
  ctx: TenantContext,
  action: ProposalAction,
  issues: readonly ValidationIssue[],
): ValidationIssue[] {
  if (action.kind === 'workflow' || action.kind === 'action') return [...issues];
  const fieldsIn = (types: readonly { id: string; fields: readonly { id: string }[] }[]) =>
    new Set(types.find((t) => t.id === action.typeId)?.fields.map((f) => f.id));
  const readable = fieldsIn(ctx.config.recordTypes);
  const all = fieldsIn(ctx.schema.types);
  const hidden = ({ path, code }: ValidationIssue) =>
    all.has(path) &&
    !readable.has(path) &&
    !(code === 'unknown_field' && Object.hasOwn(action.values, path));
  const told = issues.filter((issue) => !hidden(issue));
  return told.length === issues.length ? told : [...told, { path: 'values', code: 'invalid' }];
}

/**
 * The refusal of an action for an error of the record store or of the start of a workflow; any
 * other error is not one.
 */
function refusalOf(
  ctx: TenantContext,
  action: ProposalAction,
  error: unknown,
): ProposalRefusal | null {
  if (error instanceof ButtonStartError) {
    return new ProposalRefusal(error.refusal, undefined, 'action');
  }
  if (error instanceof ForbiddenError) return new ProposalRefusal('forbidden', undefined, 'action');
  if (error instanceof NotFoundError) return new ProposalRefusal('not_found', undefined, 'action');
  if (error instanceof ConflictError) {
    const { current, fields } = error;
    return new ProposalRefusal('conflict', fields ? { current, fields } : { current }, 'action');
  }
  if (error instanceof ValidationError) {
    return new ProposalRefusal(
      'invalid',
      { issues: toldAtConfirm(ctx, action, error.issues) },
      'action',
    );
  }
  return null;
}

/** The most entries that `store.history` gives at once; a save further behind is refused anyway. */
const HISTORY_PAGE = 100;

/**
 * Refuses an update when the record got the version it was proposed on only after `madeAt`. A
 * workspace put back to an earlier moment keeps its proposals while its records go back to older
 * versions, and a record can reach the same version again with other content. The store does not see
 * that: it compares numbers.
 */
async function refuseOtherVersion(
  ctx: TenantContext,
  { typeId, recordId, expectedVersion }: UpdateAction,
  madeAt: string,
): Promise<void> {
  const current = await ctx.store.get(typeId, recordId);
  // One that is gone, out of reach or behind is refused by the store.
  if (!current || current.version < expectedVersion) return;
  let at = current.updatedAt;
  if (current.version > expectedVersion) {
    const limit = Math.min(HISTORY_PAGE, current.version - expectedVersion + 1);
    const { entries } = await ctx.store.history(typeId, recordId, { limit });
    at = entries.find(({ version }) => version <= expectedVersion)?.at ?? '';
  }
  // Both are UTC to the millisecond in one form.
  if (at > madeAt) throw new ConflictError(current);
}

/**
 * Runs one action with a command id as the caller; knows no conversation and no proposal row. The
 * action is checked again first, as it was when it was proposed: the store drops a value the
 * caller may not set, and what runs is exactly what was shown or nothing. A workflow goes through
 * the start path of `workflows.start`, which makes every check of it again. What the store, the
 * check or the start refuses is a `ProposalRefusal` with `from: 'action'`; any other error is
 * thrown on. With `madeAt`, the time of the proposal, an update is refused as a conflict when its
 * version is a later one of the same number (`refuseOtherVersion`).
 */
export async function performAction(
  ctx: TenantContext,
  commandId: string,
  action: ProposalAction,
  madeAt?: string,
): Promise<ProposalResult> {
  try {
    if (action.kind === 'create') {
      const { typeId, recordId, values } = action;
      await checkWrite(depsOf(ctx), { action: 'create', typeId, values });
      const row = await ctx.store.create(typeId, { id: recordId, values, commandId });
      return { recordId: row.id, version: row.version };
    }
    if (action.kind === 'update') {
      const { typeId, recordId, expectedVersion, values } = action;
      const write = { action: 'update', typeId, id: recordId, values, expectedVersion } as const;
      await checkWrite(depsOf(ctx), write);
      if (madeAt !== undefined) await refuseOtherVersion(ctx, action, madeAt);
      const row = await ctx.store.update(typeId, recordId, { expectedVersion, values, commandId });
      return { recordId: row.id, version: row.version };
    }
    // A stored row that names no workflow is no action, as one of an unknown kind.
    if (action.kind === 'workflow' && action.workflowId) {
      if (!ctx.features.includes(WORKFLOWS_FEATURE)) {
        throw new ProposalRefusal('forbidden', undefined, 'action', 'feature_off');
      }
      const { workflowId, recordId } = action;
      return await startButton(ctx, { workflowId, recordId, commandId });
    }
  } catch (error) {
    throw refusalOf(ctx, action, error) ?? error;
  }
  throw new ProposalRefusal('forbidden', undefined, 'action');
}

/** The features a proposal needs, as `ai.converse` needs them to make one. */
const PROPOSAL_FEATURES = ['ai.chat', 'ai.history', 'ai.actions'];

const isSwitchedOff = (ctx: TenantContext): boolean =>
  PROPOSAL_FEATURES.some((key) => !ctx.features.includes(key));

/**
 * The refusals given before anything is read. With `begunBefore` a feature that is off is not one
 * of them: what an earlier call saved is looked for first.
 */
function refuseUnlessAllowed(ctx: TenantContext, begunBefore = false): void {
  if (!begunBefore && isSwitchedOff(ctx)) throw new ProposalRefusal('feature_off');
  if (ctx.session.supportStaffId) throw new ProposalRefusal('support_session');
  if (previewAsked(ctx.headers)) throw new ProposalRefusal('preview');
  const { stage } = ctx.runtime.billing;
  if (stage === 'restricted' || stage === 'shut') throw new ProposalRefusal('read_only');
}

/** The caller's own proposal `id`. */
async function ownProposal(ctx: TenantContext, id: string): Promise<ProposalRow> {
  const row = (await readProposals(ctx.db, ctx.user.id, [id])).get(id);
  if (!row) throw new ProposalRefusal('not_found');
  return row;
}

/**
 * What a proposal that is done gave: the stored result of a confirmed one; one that was begun and
 * carried out, but not marked, is marked now. Null when it is not done. Never performs the action.
 */
export async function settle(ctx: OwnWriter, row: ProposalRow): Promise<ProposalResult | null> {
  if (!isBegun(row)) return resultOf(row);
  const done = await ctx.db.read((tx) => evidenceOf(tx, row));
  return done && finishProposal(ctx, row, { done });
}

/** The refusal of a proposal the person may not act on any more; null when they may. */
function refusalOfScope(scope: Awaited<ReturnType<typeof scopeOf>>): ProposalRefusal | null {
  if (scope === 'open') return null;
  return new ProposalRefusal(scope === 'closed' ? 'conversation_closed' : 'answer_withheld');
}

/** What `settle` says of the caller's proposal as it is stored now, and that row. */
async function settleNow(ctx: TenantContext, row: ProposalRow) {
  const now = (await readProposals(ctx.db, ctx.user.id, [row.id])).get(row.id) ?? row;
  return { now, settled: await settle(ctx, now) };
}

/**
 * The stops of the assistant, asked for a proposal of a turn that is to be run now: the workspace has
 * lost its feature (read again past the cache, as before a save of the switch: that of the request may
 * be 30 s old), or staff have stopped it for everyone. The proposal stays as it is. A proposal of the
 * chat asks nothing: the chat has a stop of its own, the key `ai.chat`.
 */
async function refuseWhileStopped(
  ctx: TenantContext,
  row: ProposalRow,
  deps: RunDeps,
): Promise<void> {
  if (row.turnId === null || !(row.state === 'proposed' || row.state === 'running')) return;
  const now = ctx.runtimeNow ? await ctx.runtimeNow({ fresh: true }) : ctx;
  if (!now?.features.includes('assistant.core')) throw new ProposalRefusal('feature_off');
  const mode = await (deps.mode ?? assistantMode)();
  if (mode !== 'on' && mode !== 'ask_always') throw new ProposalRefusal('assistant_off');
}

/**
 * Why a press may not begin the proposal with the card its user saw; null when it may. The card is made
 * again now: a name or an option in it may be another one since.
 */
async function refusalOfCard(
  ctx: TenantContext,
  row: ProposalRow,
  seen: string | undefined,
): Promise<ProposalRefusal | null> {
  const card = await cardOfProposal(ctx, row);
  if (card.kind === 'hidden') return new ProposalRefusal('expired');
  return seen === cardHashOf(card) ? null : new ProposalRefusal('card_changed');
}

/**
 * Refuses to run a begun action once more: one that may run only once, one of which nobody can say
 * anything any more, and, to a press, one that the call which began it may still be running. The next
 * call of the turn does not wait: its lease says that the call before is over or has lost the turn.
 */
function refuseUnlessRepeatable(row: ProposalRow, by: ConfirmedBy): void {
  if (isUnknownNow(row)) throw new ProposalRefusal('not_open');
  if (repeatOf(row) === 'once') throw new ProposalRefusal('running');
  if (by.begun === 'before' && by.lease !== undefined) return;
  if ((row.begunFor ?? 0) < PRESS_WAIT_S) throw new ProposalRefusal('running');
}

/** The codes of `runAction` after which nobody can say whether the action was done. */
const NOT_SAID = ['INTERNAL', 'TENANT_BUSY', 'TENANT_MOVING', 'SERVICE_UNAVAILABLE'];
/** Those that say the assistant was stopped before the action was called. */
const STOPPED = ['ASSISTANT_OFF', 'NOT_APPROVED'];
/** What the person is told of the others; `invalid` for one that is not here. */
const REFUSED_AS: Readonly<Record<string, ProposalRefusalCode>> = {
  FORBIDDEN: 'forbidden',
  SIGNIN_REQUIRED: 'forbidden',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  QUOTA_EXCEEDED: 'quota',
  SEAT_LIMIT: 'quota',
  TENANT_READ_ONLY: 'read_only',
  TENANT_LOCKED: 'read_only',
};

/** The refusal of an action of any kind: its code, and the data the contract has for a code. */
function refusalOfRun({ code, issues }: Extract<ActionResult, { ok: false }>): ProposalRefusal {
  const told = Object.hasOwn(REFUSED_AS, code) ? REFUSED_AS[code] : undefined;
  let data: ProposalRefusalData | undefined;
  if (code === 'QUOTA_EXCEEDED') data = issues as QuotaRefusal;
  if (code === 'VALIDATION' && Array.isArray(issues)) {
    data = { issues: issues.map(({ path, code }) => ({ path: String(path), code: String(code) })) };
  }
  return new ProposalRefusal(told ?? 'invalid', data, 'action');
}

/**
 * Runs the stored action of a begun proposal and marks what became of it. `isFirst`: this call began
 * it, so whatever refuses it now has kept it from being done.
 */
async function runProposed(
  ctx: TenantContext,
  row: ProposalRow,
  { by, isFirst, deps }: { by: ConfirmedBy; isFirst: boolean; deps: RunDeps },
): Promise<ProposalResult> {
  const path = row.procedure ?? '';
  const input = inputToRun(path, row.input, row.commandId);
  // The switch is no "yes" of the user to this input.
  const approval = by.decidedBy === 'switch' ? 'permit' : 'confirmed';
  const ran = await runAction(ctx, path, input, approval, deps);
  if (ran.ok) return (await finishProposal(ctx, row, { done: DONE })) ?? DONE;
  if (NOT_SAID.includes(ran.code)) {
    const { settled } = await settleNow(ctx, row);
    if (settled) return settled;
    throw new ProposalRefusal('running');
  }
  if (STOPPED.includes(ran.code)) {
    const done = isFirst
      ? await reopenProposal(ctx, row, by.lease)
      : (await settleNow(ctx, row)).settled;
    if (done) return done;
    throw new ProposalRefusal('assistant_off');
  }
  const refused = refusalOfRun(ran);
  const outcome = isFirst ? { refused: refused.stored } : 'unknown';
  const done = await finishProposal(ctx, row, outcome);
  if (done) return done;
  throw refused;
}

/**
 * Performs the caller's proposal `id` once and answers what it gave; a repeat answers the same,
 * also past its hour. Only `{}` when the proposal is done and its conversation is no longer open to
 * the person, and for the kind `action`. Throws `ProposalRefusal`; one of the action itself leaves the
 * proposal `failed`, but `read_only` leaves a record or a workflow as it is. Any other error marks
 * nothing, and confirming again finishes it.
 *
 * Of a proposal of a turn: `TurnLostError` when it is to be started for a call that has lost its turn;
 * `confirm_first` while one that it depends on is not confirmed, `assistant_off` while staff has
 * stopped the assistant, `feature_off` when the workspace has lost it, and `card_changed` when a press
 * did not see the card of now: all four leave it as it is. A repeat that is refused for another reason
 * leaves it `failed` too, but for those given before it is read (`refuseUnlessAllowed`): the history
 * says for certain that nothing was written. Of an action of another kind nothing says so: the repeat
 * leaves it `unknown`, and `running` is the answer while another call may be saving it.
 *
 * By the switch: only a row that is begun already, by the call that holds its turn. It is saved when
 * `mayStillSave` says so and opened again when not (`assistant_off`); any other refusal before the save
 * leaves it `running`, and `finishUnasked` opens it.
 *
 * `deps` is for tests; the handlers, the reporter and the mode are those of the process.
 */
export async function confirmProposal(
  ctx: TenantContext,
  id: string,
  by: ConfirmedBy = { decidedBy: 'user' },
  deps: RunDeps = {},
): Promise<{ typeId?: string; recordId?: string; version?: number; runId?: string }> {
  refuseUnlessAllowed(ctx, by.begun === 'before');
  const row = await ownProposal(ctx, id);
  const isAction = row.kind === 'action';
  const bySwitch = by.decidedBy === 'switch';
  const scope = await scopeOf(ctx, row, by.lease);
  const answer = (result: ProposalResult) => {
    if (scope === 'closed' || 'done' in result) return {};
    return { ...(row.typeId === null ? {} : { typeId: row.typeId }), ...result };
  };
  const settled = await settle(ctx, row);
  if (settled) return answer(settled);
  /** This call began the row when it stored it; only a call with the lease of the turn can say so. */
  const beganNow = by.begun === 'now' && by.lease !== undefined;
  if (isAction && row.state === 'running' && !beganNow) refuseUnlessRepeatable(row, by);
  await refuseWhileStopped(ctx, row, deps);
  /** Marks it `failed`; when its action was carried out after all, the answer is what it gave. */
  const fail = async (refused: ProposalRefusal, of = row) => {
    const result = await finishProposal(ctx, of, { refused: refused.stored });
    if (!result) throw refused;
    return answer(result);
  };
  const repeat =
    row.turnId !== null &&
    by.begun !== 'now' &&
    !bySwitch &&
    isBegun(row) &&
    row.state !== 'failed';
  const refuse = async (refused: ProposalRefusal) => {
    if (!repeat) throw refused;
    if (!isAction) return fail(refused);
    const result = await finishProposal(ctx, row, 'unknown');
    if (!result) throw refused;
    return answer(result);
  };
  const outOfScope = refusalOfScope(scope);
  if (outOfScope) return refuse(outOfScope);
  if (isSwitchedOff(ctx)) return refuse(new ProposalRefusal('feature_off'));
  refuseUnlessProposed(row);
  // One before it that was saved by a call that then died is shown as confirmed: mark it so.
  let isReady = true;
  const before = await readProposals(ctx.db, ctx.user.id, row.dependsOn);
  for (const first of before.values()) isReady = (await settle(ctx, first)) !== null && isReady;
  // What a person began was confirmed with its card then. What the switch began nobody has seen yet, so
  // the press is the first "yes" to it.
  const isPress = by.decidedBy === 'user' && by.begun === undefined;
  const isUnseen = !isBegun(row) || row.decidedBy === 'switch';
  if (isPress && row.turnId !== null && isUnseen) {
    if (!isReady) throw new ProposalRefusal('confirm_first');
    const refused = await refusalOfCard(ctx, row, by.cardHash);
    if (refused) {
      // A save changes the card too: it may be the one of another press of now.
      const { now, settled: saved } = await settleNow(ctx, row);
      if (saved) return answer(saved);
      if (!isBegun(row) && isBegun(now)) {
        refuseUnlessProposed(now);
        throw new ProposalRefusal('running');
      }
      // Without a card nobody can finish what was begun.
      if (refused.code === 'expired') return refuse(refused);
      throw refused;
    }
  }
  if (row.kind === 'create') {
    const quota = await quotaRefusal(
      {
        tenantId: ctx.tenant.id,
        limits: ctx.limits,
        usage: ctx.usage,
        count: liveRecordsOf(ctx.tenant.id),
      },
      'records.count',
    );
    if (quota) return refuse(new ProposalRefusal('quota', quota));
  }
  // The switch never starts what the user was shown as a card.
  if (bySwitch && by.begun === undefined) throw new ProposalRefusal('not_open');
  const { row: begun, started } = await beginProposal(ctx, row, by);
  const already = resultOf(begun);
  if (already) return answer(already);
  // A press took it over since: that one saves it, or its user presses again.
  if (bySwitch && begun.decidedBy !== 'switch') throw new ProposalRefusal('not_open');
  if (bySwitch && !(await mayStillSave(ctx, begun, by.lease, deps))) {
    const done = isAction && !beganNow ? null : await reopenProposal(ctx, begun, by.lease);
    if (done) return answer(done);
    throw new ProposalRefusal('assistant_off');
  }
  await atPoint('running');
  if (isAction) {
    const isFirst = started || beganNow;
    if (!isFirst) refuseUnlessRepeatable(begun, by);
    return answer(await runProposed(ctx, begun, { by, isFirst, deps }));
  }
  let refusal: ProposalRefusal | undefined;
  const madeAt = row.turnId === null ? undefined : row.createdAt;
  const done = await performAction(ctx, row.commandId, actionOf(row), madeAt).catch(
    (error: unknown) => {
      if (!(error instanceof ProposalRefusal)) throw error;
      refusal = error;
    },
  );
  if (done) {
    await atPoint('saved');
    const result = (await finishProposal(ctx, begun, { done })) ?? done;
    await atPoint('confirmed');
    return answer(result);
  }
  const refused = refusal as ProposalRefusal;
  if (refused.code === 'read_only') throw refused;
  return fail(refused, begun);
}

/**
 * Turns the caller's proposal `id` down; one that is dismissed already is left as it is. Throws
 * `ProposalRefusal`: `not_open` also for one whose Confirm was pressed. It asks no mode of staff: it saves
 * nothing, and a card can be put away while the assistant is off.
 *
 * What the switch began and nobody finished, because its call was killed, is opened again first: the user
 * never said "yes" to it. Only when that call must be over, as a press waits for one (`PRESS_WAIT_S`),
 * and only a record: of any other action nobody could say whether it was done.
 */
export async function dismissProposal(ctx: TenantContext, id: string): Promise<void> {
  refuseUnlessAllowed(ctx);
  let row = await ownProposal(ctx, id);
  if (row.state === 'dismissed') return;
  const scope = await scopeOf(ctx, row);
  let settled = await settle(ctx, row);
  const outOfScope = refusalOfScope(scope);
  if (outOfScope) throw outOfScope;
  const isLeft =
    row.state === 'running' &&
    row.decidedBy === 'switch' &&
    row.kind !== 'action' &&
    (row.begunFor ?? 0) >= PRESS_WAIT_S;
  if (!settled && isLeft) {
    settled = await reopenProposal(ctx, row);
    row = await ownProposal(ctx, id);
  }
  if (settled || isBegun(row)) throw new ProposalRefusal('not_open');
  refuseUnlessProposed(row);
  await markDismissed(ctx, row);
}
