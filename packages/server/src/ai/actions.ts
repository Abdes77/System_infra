// What the assistant may propose (docs/design/part-13.md; track T13B): a create or an update of a
// record, checked as the record store would check it, or the start of a button workflow, checked as
// `workflows.start` would check it (T13BS04B); each is kept as a draft. Nothing is written by a
// proposal: the draft is stored and shown by the conversation and runs only when the user confirms
// it. The checks, the tools and `performAction` take only the caller's context and know no
// conversation, so another loop (part 46) can use them.
//
// `confirmProposal` (T13BS03A) performs the stored action once: with the command id fixed at the
// proposal, through the caller's own record store or the start path of `workflows.start`, between the
// two writes `beginProposal` and `finishProposal` of `./proposals.ts`. Pressed twice, at the same time
// or after a crash in between, it gives one record or one run, and one answer. No transaction is
// open while the action runs.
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
import { previewAsked } from '../device/mode.ts';
import { quotaRefusal } from '../limits/quota.ts';
import type { TenantContext } from '../middleware/context.ts';
import {
  ButtonStartError,
  checkButtonStart,
  monthRunsUsedUp,
  startableButtons,
  startButton,
} from '../procedures/workflows.ts';
import { cutAt, MAX_TEXT } from './clip.ts';
import { failure } from './parts.ts';
import {
  actionOf,
  beginProposal,
  carriedOut,
  finishProposal,
  isBegun,
  markDismissed,
  ProposalRefusal,
  type ProposalRow,
  readProposals,
  refuseUnlessProposed,
  resultOf,
  scopeOf,
} from './proposals.ts';

export {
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
  | { kind: 'workflow'; workflowId: string; recordId?: string };

/** What an action gave: the record and the version it wrote, or the run it started. */
export type ProposalResult = { recordId: string; version: number } | { runId: string };

export interface ProposalDraft {
  id: string;
  commandId: string;
  action: ProposalAction;
}

export type ProposalRequest =
  | { kind: 'create'; typeId: string; values: ValuesPatch }
  | { kind: 'update'; typeId: string; id: string; expectedVersion: number; values: ValuesPatch }
  | { kind: 'workflow'; workflowId: string; recordId?: string | undefined };

type RecordRequest = Exclude<ProposalRequest, { kind: 'workflow' }>;
type WorkflowRequest = Extract<ProposalRequest, { kind: 'workflow' }>;

/** Records read for a check, for the grounds. */
type Read = { typeId: string; id: string }[];

/** The most proposals of one answer of `ai.converse`. */
export const PROPOSALS_PER_ANSWER = 3;

/** The feature that starting a workflow needs, also on the assistant's proposal. */
const WORKFLOWS_FEATURE = 'workflows.core';

/** The characters before the cut that, with the "…", mark a text that was cut. */
const CUT_PLACE = 20;

type Checked = { ok: true; action: ProposalAction; read: Read } | { ok: false; output: unknown };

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

/** Whether a proposed text holds the cut place of a stored text the model was given cut. */
function sendsCutText(row: RecordRow, values: ValuesPatch): boolean {
  return Object.entries(values).some(([fieldId, value]) => {
    const stored = row.values[fieldId];
    if (typeof stored !== 'string' || typeof value !== 'string') return false;
    if (stored.length <= MAX_TEXT) return false;
    const cut = cutAt(stored);
    return value.includes(`${stored.slice(cut - CUT_PLACE, cut)}…`);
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
async function checkStart(ctx: TenantContext, request: WorkflowRequest): Promise<Checked> {
  const forbidden = refused(failure('forbidden', 'the user may not start this workflow'));
  // The start path leaves this feature to its callers.
  if (!ctx.features.includes(WORKFLOWS_FEATURE)) return forbidden;
  // Written as the store writes an id, so the grounds find the record again.
  const workflowId = request.workflowId.toLowerCase();
  const recordId = request.recordId?.toLowerCase();
  let typeId: string | null;
  try {
    ({ typeId } = await checkButtonStart(ctx, { workflowId, recordId }));
  } catch (error) {
    if (error instanceof ButtonStartError) return forbidden;
    throw error;
  }
  if (await monthRunsUsedUp(ctx)) {
    return refused(failure('limit_runs', 'the workflow runs of this month are used up'));
  }
  if (recordId === undefined) {
    return { ok: true, action: { kind: 'workflow', workflowId }, read: [] };
  }
  // With a record the check read it, so the caller may read its type; `typeId` goes nowhere else.
  return {
    ok: true,
    action: { kind: 'workflow', workflowId, recordId },
    read: typeId === null ? [] : [{ typeId, id: recordId }],
  };
}

/**
 * Whether `request` could be done now with the caller's rights. A passed check gives the action
 * with the normalised values (a create gets its record id here) and the records it read.
 */
export async function proposeChecks(
  ctx: TenantContext,
  request: ProposalRequest,
): Promise<Checked> {
  return request.kind === 'workflow' ? checkStart(ctx, request) : checkRecord(ctx, request);
}

async function checkRecord(ctx: TenantContext, request: RecordRequest): Promise<Checked> {
  const type = ctx.config.recordTypes.find((t) => t.id === request.typeId);
  if (!type) return refused(failure('forbidden', 'the user may not change this record type'));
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
  if (request.kind === 'create') {
    const action: ProposalAction = { kind: 'create', typeId: type.id, recordId: newId(), values };
    return { ok: true, action, read: [] };
  }
  if (!row || row.version !== request.expectedVersion) {
    return refused(
      failure('version_conflict', 'the record has another version: read the record again'),
    );
  }
  if (sendsCutText(row, values)) {
    return refused(
      failure(
        'cut_value',
        'a text holds the place where list_records cut it: never send a cut text back',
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
  return { ok: true, action, read: [{ typeId: type.id, id: row.id }] };
}

// ---------- the tools ----------

const createInput = z.object({ typeId: z.string(), values: schemas.valuesPatchSchema });
const updateInput = z.object({
  typeId: z.string(),
  id: z.uuid(),
  expectedVersion: z.number().int(),
  values: schemas.valuesPatchSchema,
});

const listWorkflowsInput = z.object({ typeId: z.string().optional() });
const workflowInput = z.object({ workflowId: z.uuid(), recordId: z.uuid().optional() });

const NOTE = 'Nothing changes until the user confirms.';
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
function requestOf(name: string, input: unknown): ProposalRequest {
  if (name === 'propose_create') {
    return { kind: 'create', ...(input as z.infer<typeof createInput>) };
  }
  if (name === 'propose_update') {
    return { kind: 'update', ...(input as z.infer<typeof updateInput>) };
  }
  return { kind: 'workflow', ...(input as z.infer<typeof workflowInput>) };
}

/** Two actions are the same change; the record id a create was given does not count. */
function sameAs(action: ProposalAction): string {
  if (action.kind !== 'create') return canonicalJson(action);
  const { recordId: _recordId, ...rest } = action;
  return canonicalJson(rest);
}

/**
 * Runs one proposal call. A passed call gives a draft; one equal to a draft of `so.made` answers
 * that proposal's id and gives none; a failed one is a tool error. `list_workflows` only answers
 * its list. `so.workflows`: whether the workflow tools were offered. `read`: the records the call
 * read, for the grounds.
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
  const checked = await proposeChecks(ctx, requestOf(call.name, parsed.data));
  if (!checked.ok) return refuse(checked.output);
  const proposed = (proposalId: string) => result({ proposed: true, proposalId, note: NOTE });
  const key = sameAs(checked.action);
  const same = so.made.find((draft) => sameAs(draft.action) === key);
  if (same) return { result: proposed(same.id), read: checked.read };
  if (so.made.length >= so.max) {
    return refuse(failure('too_many_proposals', `at most ${so.max} proposals per answer`));
  }
  const draft: ProposalDraft = { id: newId(), commandId: newId(), action: checked.action };
  return { result: proposed(draft.id), draft, read: checked.read };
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
  if (action.kind === 'workflow') return [...issues];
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

/**
 * Runs one action with a command id as the caller; knows no conversation and no proposal row. The
 * action is checked again first, as it was when it was proposed: the store drops a value the
 * caller may not set, and what runs is exactly what was shown or nothing. A workflow goes through
 * the start path of `workflows.start`, which makes every check of it again. What the store, the
 * check or the start refuses is a `ProposalRefusal` with `from: 'action'`; any other error is
 * thrown on.
 */
export async function performAction(
  ctx: TenantContext,
  commandId: string,
  action: ProposalAction,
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

/** The refusals given before anything is read. */
function refuseUnlessAllowed(ctx: TenantContext): void {
  if (PROPOSAL_FEATURES.some((key) => !ctx.features.includes(key))) {
    throw new ProposalRefusal('feature_off');
  }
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
async function settle(ctx: TenantContext, row: ProposalRow): Promise<ProposalResult | null> {
  if (!isBegun(row)) return resultOf(row);
  const done = await ctx.db.read((tx) => carriedOut(tx, row));
  return done && finishProposal(ctx, row, { done });
}

function refuseUnlessInScope(scope: Awaited<ReturnType<typeof scopeOf>>): void {
  if (scope === 'closed') throw new ProposalRefusal('conversation_closed');
  if (scope === 'withheld') throw new ProposalRefusal('answer_withheld');
}

/**
 * Performs the caller's proposal `id` once and answers what it gave; a repeat answers the same,
 * also past its hour. Only `{}` when the proposal is done and its conversation is no longer open to
 * the person. Throws `ProposalRefusal`; one of the action itself leaves the proposal `failed`, but
 * `read_only` leaves it open. Any other error marks nothing, and confirming again finishes it.
 */
export async function confirmProposal(
  ctx: TenantContext,
  id: string,
): Promise<{ typeId?: string; recordId?: string; version?: number; runId?: string }> {
  refuseUnlessAllowed(ctx);
  const row = await ownProposal(ctx, id);
  const answer = (result: ProposalResult) => ({
    ...(row.typeId === null ? {} : { typeId: row.typeId }),
    ...result,
  });
  const scope = await scopeOf(ctx, row);
  const settled = await settle(ctx, row);
  if (settled) return scope === 'closed' ? {} : answer(settled);
  refuseUnlessInScope(scope);
  refuseUnlessProposed(row);
  if (row.kind === 'create') {
    const quota = await quotaRefusal(
      { tenantId: ctx.tenant.id, limits: ctx.limits, usage: ctx.usage },
      'records.count',
    );
    if (quota) throw new ProposalRefusal('quota', quota);
  }
  const already = resultOf(await beginProposal(ctx, row));
  if (already) return answer(already);
  let refusal: ProposalRefusal | undefined;
  const done = await performAction(ctx, row.commandId, actionOf(row)).catch((error: unknown) => {
    if (!(error instanceof ProposalRefusal)) throw error;
    refusal = error;
  });
  if (done) return answer((await finishProposal(ctx, row, { done })) ?? done);
  const refused = refusal as ProposalRefusal;
  if (refused.code === 'read_only') throw refused;
  const result = await finishProposal(ctx, row, { refused: refused.stored });
  if (!result) throw refused;
  return answer(result);
}

/**
 * Turns the caller's proposal `id` down; one that is dismissed already is left as it is. Throws
 * `ProposalRefusal`: `not_open` also for one whose Confirm was pressed.
 */
export async function dismissProposal(ctx: TenantContext, id: string): Promise<void> {
  refuseUnlessAllowed(ctx);
  const row = await ownProposal(ctx, id);
  if (row.state === 'dismissed') return;
  const scope = await scopeOf(ctx, row);
  const settled = await settle(ctx, row);
  refuseUnlessInScope(scope);
  if (settled || isBegun(row)) throw new ProposalRefusal('not_open');
  refuseUnlessProposed(row);
  await markDismissed(ctx, row);
}
