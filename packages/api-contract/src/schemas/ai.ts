// The parts of a chat answer (docs/design/part-13.md §2.25, §4.3; track T13D): the final text,
// then the components the model chose through the display tools, in the order it called them.
// A component holds only references (type, record and field ids, a totals query); the block reads
// every value again with the viewer's rights. Last come the changes the answer proposed (track
// T13B): what each would write, without what the person may not write now, and its state now.
import { z } from 'zod';
import { totalsQuerySchema, valuesPatchSchema } from './records.ts';

/** The most characters of the text part of an answer. */
export const MAX_ANSWER_TEXT = 8000;
/** The most components (records, tables, charts) of one answer. */
export const MAX_ANSWER_COMPONENTS = 6;
/** The most records of one table, and fields (columns) of one table. */
export const MAX_TABLE_IDS = 20;
export const MAX_TABLE_FIELDS = 6;
/** How a chart part draws its totals. */
export const ANSWER_CHARTS = ['bar', 'line', 'pie'] as const;
/** What a proposal would do when the user confirms it. */
export const PROPOSAL_ACTIONS = ['create', 'update', 'workflow', 'action'] as const;
/**
 * Where a proposal stands. `running` (being carried out) and `unknown` (nobody can say whether it
 * was) are only of the assistant's own turns.
 */
export const PROPOSAL_STATES = [
  'proposed',
  'confirmed',
  'dismissed',
  'failed',
  'expired',
  'running',
  'unknown',
] as const;

export const answerTextPartSchema = z.object({
  kind: z.literal('text'),
  text: z.string().max(MAX_ANSWER_TEXT),
});
export const answerRecordPartSchema = z.object({
  kind: z.literal('record'),
  typeId: z.string(),
  id: z.uuid(),
});
export const answerTablePartSchema = z.object({
  kind: z.literal('table'),
  typeId: z.string(),
  ids: z.array(z.uuid()).min(1).max(MAX_TABLE_IDS),
  fieldIds: z.array(z.string()).min(1).max(MAX_TABLE_FIELDS),
});
export const answerChartPartSchema = z.object({
  kind: z.literal('chart'),
  typeId: z.string(),
  query: totalsQuerySchema,
  chart: z.enum(ANSWER_CHARTS),
});
const cardValueSchema = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.null(),
  z.object({ amount: z.number(), currency: z.string() }),
  z.array(z.string()),
]);
/**
 * What a proposal of the assistant's own turns asks, drawn by the server from the stored change with
 * what the person may read now; never the words of a model.
 */
export const actionCardSchema = z.object({
  kind: z.literal('card'),
  /** The procedure that would run, and the catalog key of what it is called. */
  path: z.string(),
  titleKey: z.string(),
  rows: z.array(
    z.object({
      /** A name of the configuration as a language map, or a catalog key. */
      label: z.record(z.string(), z.string()).optional(),
      labelKey: z.string().optional(),
      /** The field type of the value, so that a screen can format it. */
      type: z.string().optional(),
      value: cardValueSchema,
      /** The value as it is now. */
      old: cardValueSchema.optional(),
    }),
  ),
});
export const answerProposalPartSchema = z.object({
  kind: z.literal('proposal'),
  proposalId: z.uuid(),
  action: z.enum(PROPOSAL_ACTIONS),
  state: z.enum(PROPOSAL_STATES),
  /** Until when it can be confirmed. */
  expiresAt: z.string(),
  typeId: z.string().optional(),
  /** The record an update changes; of a create only once it is confirmed. */
  recordId: z.uuid().optional(),
  workflowId: z.string().optional(),
  workflowName: z.string().optional(),
  /** The proposed values, only of fields the person may write now. */
  values: valuesPatchSchema.optional(),
  /** The run a confirmed workflow start made. */
  runId: z.uuid().optional(),
  /** Why a failed one failed. */
  code: z.string().optional(),
  /** Confirm was pressed and nothing is decided yet: it can be confirmed again, not dismissed. */
  begun: z.literal(true).optional(),
  /** Of the assistant's own turns only; left out when the person may not see all it names. */
  card: actionCardSchema.optional(),
  /** A sha-256 of the card: another one says that the card has changed. */
  cardHash: z.string().optional(),
});
/** A page the person can open by pressing it; of a record page also the record. */
export const answerPagePartSchema = z.object({
  kind: z.literal('page'),
  pageId: z.uuid(),
  recordId: z.uuid().optional(),
});

export const answerPartSchema = z.discriminatedUnion('kind', [
  answerTextPartSchema,
  answerRecordPartSchema,
  answerTablePartSchema,
  answerChartPartSchema,
  answerProposalPartSchema,
  answerPagePartSchema,
]);
export type AnswerPart = z.infer<typeof answerPartSchema>;
