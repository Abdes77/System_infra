// What the assistant is told of a saved purchase order (docs/design/part-46.md D4).
import { type RecordReaction, registerRecordReaction } from '../assistant/reactions.ts';

const TABLES = ['rt_purchase_order', 'rt_purchase_order_line'];

/**
 * The reaction `purchasing.recalc`, registered by the file that takes the record events and by the
 * one that writes them: yes for an order and for its line. The job writes the nets, the total and a
 * version of the draft, with record events of their own, which can start a workflow or leave the
 * workspace. The features of the request say nothing here: the job reads those of its own moment.
 */
export const purchasingReact: RecordReaction = async (ctx, typeId) =>
  TABLES.includes(ctx.schema.types.find((t) => t.id === typeId)?.table ?? '');
registerRecordReaction('purchasing.recalc', purchasingReact);
