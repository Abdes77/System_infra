// The display tools of the chat and the parts of an answer (docs/design/part-13.md §2.25, §4.3;
// track T13D). With display on, the model may show a record, a small table or a chart. Each call
// is checked against what the caller may read before it becomes a part, and a part keeps only
// references: the block reads every value again with the viewer's rights. A proposal of the answer
// (track T13B) is stored as a reference too; `showParts` of `./proposals.ts` makes its part.
//
// The checks take only the caller's resolved configuration, policy and store:
// - the type is readable: `read.allow` of the caller's policy for it, and the type is in the
//   caller's schema (`config.recordTypes`, which also holds a type the caller may only create, so
//   it alone is not enough);
// - every field id is a field of that type in `config.recordTypes`, where hidden fields are left
//   out: the same fields `describe_schema` gives the model;
// - a chart's query is of the same type and the store accepts it (`totals` run once), so the
//   store's own field rules decide, never a second copy of them;
// - at most six components per answer; a failed check adds no part.
import { schemas } from '@erp/api-contract';
import { ForbiddenError, ValidationError } from '@erp/db';
import { ExprError, NotFoundError } from '@erp/records';
import { z } from 'zod';
import type { ModelToolCall, ModelToolResult, ModelTools } from '../adapters/model.ts';
import type { TenantContext } from '../middleware/context.ts';

export type AnswerPart = schemas.AnswerPart;
/** A part as a message stores it: of a proposal only its id (its row holds the rest). */
export type StoredPart =
  | Exclude<AnswerPart, { kind: 'proposal' }>
  | { kind: 'proposal'; proposalId: string };
/** A part chosen by a display tool: a record, a table or a chart. */
export type ComponentPart = Exclude<AnswerPart, { kind: 'text' | 'proposal' | 'page' }>;
/** What the display checks read of the caller's context; unit tests pass a small fake. */
export type DisplayContext = Pick<TenantContext, 'config' | 'policy' | 'store'>;

/** The most display parts of one answer; a call past them gets `too_many_parts`. */
export const MAX_DISPLAY_PARTS = schemas.MAX_ANSWER_COMPONENTS;

// ---------- tool errors, shared with the loop's read tools ----------

/** The output of a failed tool call. */
export const failure = (
  error: string,
  message: string,
  issues?: unknown,
): ModelToolResult['output'] => ({
  error,
  message,
  ...(issues ? { issues } : {}),
});

/**
 * The tool error for a refusal of the record store: what the user may not read, a type that does
 * not exist, a query or filter the store does not accept. Undefined for any other error, which the
 * caller throws on.
 */
export function storeFailure(error: unknown): ModelToolResult['output'] | undefined {
  if (error instanceof ForbiddenError)
    return failure('forbidden', 'the user may not read this data');
  if (error instanceof NotFoundError) return failure('not_found', 'no such record type');
  if (error instanceof ValidationError) {
    return failure('invalid_input', 'the store refused the query', error.issues);
  }
  if (error instanceof ExprError) {
    return failure('invalid_filter', 'the filter is not valid', [{ code: error.reason }]);
  }
  return undefined;
}

// ---------- the display tools ----------

const showRecordInput = z.object({ typeId: z.string(), id: z.uuid() });
const showTableInput = z.object({
  typeId: z.string(),
  ids: z.array(z.uuid()).min(1).max(schemas.MAX_TABLE_IDS),
  fieldIds: z.array(z.string()).min(1).max(schemas.MAX_TABLE_FIELDS),
});
const showChartInput = z.object({
  typeId: z.string(),
  query: schemas.totalsQuerySchema,
  chart: z.enum(schemas.ANSWER_CHARTS),
});

/** The tools that show something; offered only with display on. */
export const DISPLAY_TOOLS: ModelTools = {
  show_record: {
    description:
      'Shows one record as a chip with its label after your answer. Input: the record type id and the record id (from list_records).',
    inputSchema: showRecordInput,
  },
  show_table: {
    description: `Shows a small table after your answer: 1 to ${schemas.MAX_TABLE_IDS} records of one type (ids from list_records) with 1 to ${schemas.MAX_TABLE_FIELDS} of its fields as columns (field ids from describe_schema).`,
    inputSchema: showTableInput,
  },
  show_chart: {
    description:
      "Shows a chart of a totals query after your answer: the query is the input of the totals tool, of the same record type; chart is 'bar', 'line' or 'pie'.",
    inputSchema: showChartInput,
  },
};

/** Whether `name` is one of the display tools. */
export const isDisplayTool = (name: string): boolean => Object.hasOwn(DISPLAY_TOOLS, name);

/** The type of the caller's schema when the caller may read it; undefined otherwise. */
function readableType(ctx: DisplayContext, typeId: string) {
  const rule = Object.hasOwn(ctx.policy.types, typeId) ? ctx.policy.types[typeId] : ctx.policy.all;
  if (rule?.read?.allow !== true) return undefined;
  return ctx.config.recordTypes.find((t) => t.id === typeId);
}

const notReadable = () => failure('forbidden', 'the user may not read this record type');

/**
 * Checks one display call. A passed call answers `{ shown: true }` and gives its part; a failed one
 * is a tool error (`isError`) and gives none. `shown` is the number of parts the answer has so far.
 */
export async function checkDisplayCall(
  ctx: DisplayContext,
  call: ModelToolCall,
  shown: number,
): Promise<{ result: ModelToolResult; part?: ComponentPart }> {
  const refuse = (output: unknown) => ({
    result: { id: call.id, name: call.name, output, isError: true },
  });
  const spec = isDisplayTool(call.name) ? DISPLAY_TOOLS[call.name] : undefined;
  if (!spec) return refuse(failure('unknown_tool', `there is no tool "${call.name}"`));
  if (shown >= MAX_DISPLAY_PARTS) {
    return refuse(failure('too_many_parts', `at most ${MAX_DISPLAY_PARTS} parts per answer`));
  }
  const parsed = spec.inputSchema.safeParse(call.input);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    return refuse(failure('invalid_input', 'the input does not match the tool', issues));
  }
  let part: ComponentPart;
  switch (call.name) {
    case 'show_record': {
      const input = parsed.data as z.infer<typeof showRecordInput>;
      if (!readableType(ctx, input.typeId)) return refuse(notReadable());
      part = { kind: 'record', typeId: input.typeId, id: input.id };
      break;
    }
    case 'show_table': {
      const input = parsed.data as z.infer<typeof showTableInput>;
      const type = readableType(ctx, input.typeId);
      if (!type) return refuse(notReadable());
      const visible = new Set(type.fields.map((f) => f.id));
      const unknown = input.fieldIds.filter((id) => !visible.has(id));
      if (unknown.length > 0) {
        return refuse(
          failure(
            'unknown_field',
            'a field is not a field of this record type the user may read',
            unknown.map((id) => ({ path: 'fieldIds', fieldId: id })),
          ),
        );
      }
      part = { kind: 'table', typeId: input.typeId, ids: input.ids, fieldIds: input.fieldIds };
      break;
    }
    default: {
      const input = parsed.data as z.infer<typeof showChartInput>;
      if (input.query.typeId !== input.typeId) {
        return refuse(
          failure('invalid_input', 'the query must be of the same record type', [
            { path: 'query.typeId', message: 'must equal typeId' },
          ]),
        );
      }
      if (!readableType(ctx, input.typeId)) return refuse(notReadable());
      try {
        await ctx.store.totals(input.query);
      } catch (error) {
        const output = storeFailure(error);
        if (output === undefined) throw error;
        return refuse(output);
      }
      part = { kind: 'chart', typeId: input.typeId, query: input.query, chart: input.chart };
    }
  }
  return {
    result: { id: call.id, name: call.name, output: { shown: true }, isError: false },
    part,
  };
}

// ---------- the parts of an answer ----------

/** The text cut to `MAX_ANSWER_TEXT` characters, never inside a surrogate pair. */
export function cutAnswerText(text: string): string {
  if (text.length <= schemas.MAX_ANSWER_TEXT) return text;
  const end = schemas.MAX_ANSWER_TEXT;
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

/**
 * The parts of an answer as they are stored: the final text (cut to 8,000 characters; none when it
 * is empty or only white space), then the components in the order the tools were called, then the
 * proposals in the order they were made. A declined or step-limited answer has none.
 */
export function answerPartsOf(outcome: {
  answer: string;
  stopped: 'done' | 'step_limit' | 'declined';
  parts: readonly ComponentPart[];
  proposals?: readonly { id: string }[];
}): StoredPart[] {
  if (outcome.stopped !== 'done') return [];
  const text = cutAnswerText(outcome.answer);
  return [
    ...(text.trim() === '' ? [] : [{ kind: 'text' as const, text }]),
    ...outcome.parts,
    ...(outcome.proposals ?? []).map(({ id }) => ({ kind: 'proposal' as const, proposalId: id })),
  ];
}
