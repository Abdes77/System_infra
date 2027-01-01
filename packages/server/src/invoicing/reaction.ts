// What the assistant is told of a saved invoice (docs/design/part-46.md D4).
import { type RecordReaction, registerRecordReaction } from '../assistant/reactions.ts';

const TABLES = ['rt_invoice', 'rt_invoice_line'];

/**
 * The reaction `invoicing.recalc`, registered by the file that takes the record events and by the
 * one that writes them: yes for an invoice and for a line. The job writes the amounts, the tax rows
 * and a version of the draft, with record events of their own, which can start a workflow or leave
 * the workspace. A save of a customer or a product starts no computation. The features of the
 * request say nothing here: the job reads those of its own moment.
 */
export const invoicingReact: RecordReaction = async (ctx, typeId) =>
  TABLES.includes(ctx.schema.types.find((t) => t.id === typeId)?.table ?? '');
registerRecordReaction('invoicing.recalc', invoicingReact);
