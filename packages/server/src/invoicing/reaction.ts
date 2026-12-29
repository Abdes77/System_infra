// What the assistant is told of invoicing: a saved invoice or line makes `invoicing.recalc` write the
// figures of the draft, as new versions with `record.*` events of their own, on which a workflow can
// start or a webhook go out. So such a save is never made unasked (docs/design/part-46.md D4).
import { type RecordReaction, registerRecordReaction } from '../assistant/reactions.ts';
import { invoicingTypes } from './context.ts';

/**
 * The reaction `invoicing.recalc`, registered by each file that takes or makes the record events of
 * invoicing: yes for the two types whose saves the job computes from. The features of the request
 * say nothing here: the job reads those of its own moment.
 */
export const invoicingReacts: RecordReaction = async (ctx, typeId) => {
  const types = invoicingTypes(ctx.schema);
  return types !== null && (typeId === types.invoice.id || typeId === types.line.id);
};
registerRecordReaction('invoicing.recalc', invoicingReacts);
