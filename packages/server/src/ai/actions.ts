// The changes the assistant may propose (docs/design/part-13.md; track T13B): a create or an
// update of a record, checked as the record store would check it and kept as a draft. Nothing is
// written here: the draft is stored and shown by the conversation and runs only when the user
// confirms it. The functions take only the caller's context and know no conversation, so another
// loop (part 46) can use them.
import { schemas } from '@erp/api-contract';
import { ForbiddenError, ValidationError, type ValidationIssue } from '@erp/db';
import { newId } from '@erp/db/id';
import { checkWrite, NotFoundError, type RecordRow, type ValuesPatch } from '@erp/records';
import { canonicalJson } from '@erp/workflow';
import { z } from 'zod';
import type { ModelToolCall, ModelToolResult, ModelTools } from '../adapters/model.ts';
import type { TenantContext } from '../middleware/context.ts';
import { cutAt, MAX_TEXT } from './clip.ts';
import { failure } from './parts.ts';

export type ProposalAction =
  | { kind: 'create'; typeId: string; recordId: string; values: ValuesPatch }
  | {
      kind: 'update';
      typeId: string;
      recordId: string;
      expectedVersion: number;
      values: ValuesPatch;
    };

export interface ProposalDraft {
  id: string;
  commandId: string;
  action: ProposalAction;
}

export type ProposalRequest =
  | { kind: 'create'; typeId: string; values: ValuesPatch }
  | { kind: 'update'; typeId: string; id: string; expectedVersion: number; values: ValuesPatch };

/** Records read for a check, for the grounds. */
type Read = { typeId: string; id: string }[];

/** The most proposals of one answer of `ai.converse`. */
export const PROPOSALS_PER_ANSWER = 3;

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

/**
 * Whether `request` could be written now with the caller's rights. A passed check gives the action
 * with the normalised values (a create gets its record id here) and the records it read.
 */
export async function proposeChecks(
  ctx: TenantContext,
  request: ProposalRequest,
): Promise<Checked> {
  const type = ctx.config.recordTypes.find((t) => t.id === request.typeId);
  if (!type) return refused(failure('forbidden', 'the user may not change this record type'));
  const deps = { db: ctx.db, schema: ctx.schema, policy: ctx.policy, actor: ctx.actor };
  let checked: Awaited<ReturnType<typeof checkWrite>>;
  try {
    checked = await checkWrite(
      deps,
      request.kind === 'create'
        ? { action: 'create', typeId: type.id, values: request.values }
        : { action: 'update', typeId: type.id, id: request.id, values: request.values },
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

const HOW =
  'Nothing changes until the user confirms. values is keyed by the field ids of describe_schema; money is in minor units with a currency code; choices are given by option id.';

const PROPOSAL_TOOLS: ModelTools = {
  propose_create: {
    description: `Proposes a new record of one type. ${HOW}`,
    inputSchema: createInput,
  },
  propose_update: {
    description: `Proposes a change of one record: id and expectedVersion are the record's id and version from list_records, values holds only the fields to change. ${HOW}`,
    inputSchema: updateInput,
  },
};

/** The tools that propose a change. */
export function proposalTools(): ModelTools {
  return PROPOSAL_TOOLS;
}

/** Whether `name` is one of the proposal tools. */
export const isProposalTool = (name: string): boolean => Object.hasOwn(PROPOSAL_TOOLS, name);

/** Two actions are the same change; the record id a create was given does not count. */
function sameAs(action: ProposalAction): string {
  if (action.kind === 'update') return canonicalJson(action);
  const { recordId: _recordId, ...rest } = action;
  return canonicalJson(rest);
}

/**
 * Runs one proposal call. A passed call gives a draft; one equal to a draft of `so.made` answers
 * that proposal's id and gives none; a failed one is a tool error. `read`: the records the call
 * read, for the grounds.
 */
export async function runProposalTool(
  ctx: TenantContext,
  call: ModelToolCall,
  so: { made: readonly ProposalDraft[]; max: number },
): Promise<{ result: ModelToolResult; draft?: ProposalDraft; read: Read }> {
  const result = (output: unknown, isError = false): ModelToolResult => ({
    id: call.id,
    name: call.name,
    output,
    isError,
  });
  const refuse = (output: unknown) => ({ result: result(output, true), read: [] });
  const spec = isProposalTool(call.name) ? PROPOSAL_TOOLS[call.name] : undefined;
  if (!spec) return refuse(failure('unknown_tool', `there is no tool "${call.name}"`));
  const parsed = spec.inputSchema.safeParse(call.input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return refuse(failure('invalid_input', 'the input does not match the tool', issues));
  }
  const request: ProposalRequest =
    call.name === 'propose_create'
      ? { kind: 'create', ...(parsed.data as z.infer<typeof createInput>) }
      : { kind: 'update', ...(parsed.data as z.infer<typeof updateInput>) };
  const checked = await proposeChecks(ctx, request);
  if (!checked.ok) return refuse(checked.output);
  const proposed = (proposalId: string) =>
    result({ proposed: true, proposalId, note: 'Nothing changes until the user confirms.' });
  const key = sameAs(checked.action);
  const same = so.made.find((draft) => sameAs(draft.action) === key);
  if (same) return { result: proposed(same.id), read: checked.read };
  if (so.made.length >= so.max) {
    return refuse(failure('too_many_proposals', `at most ${so.max} proposals per answer`));
  }
  const draft: ProposalDraft = { id: newId(), commandId: newId(), action: checked.action };
  return { result: proposed(draft.id), draft, read: checked.read };
}
