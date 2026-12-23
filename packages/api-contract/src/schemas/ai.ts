// The parts of a chat answer (docs/design/part-13.md §2.25, §4.3; track T13D): the final text,
// then the components the model chose through the display tools, in the order it called them.
// A component holds only references (type, record and field ids, a totals query); the block reads
// every value again with the viewer's rights.
import { z } from 'zod';
import { totalsQuerySchema } from './records.ts';

/** The most characters of the text part of an answer. */
export const MAX_ANSWER_TEXT = 8000;
/** The most components (records, tables, charts) of one answer. */
export const MAX_ANSWER_COMPONENTS = 6;
/** The most records of one table, and fields (columns) of one table. */
export const MAX_TABLE_IDS = 20;
export const MAX_TABLE_FIELDS = 6;
/** How a chart part draws its totals. */
export const ANSWER_CHARTS = ['bar', 'line', 'pie'] as const;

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

export const answerPartSchema = z.discriminatedUnion('kind', [
  answerTextPartSchema,
  answerRecordPartSchema,
  answerTablePartSchema,
  answerChartPartSchema,
]);
export type AnswerPart = z.infer<typeof answerPartSchema>;
