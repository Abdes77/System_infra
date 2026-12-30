// The settings of the board block. Each property carries the label of the generated settings form
// (docs/BLOCKS.md): `title` in English, `x-label` the catalog key `records:board.settings.<key>`.
import { type Expr, parseExpr } from '@erp/records/expr';
import { z } from 'zod';

const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `records:board.settings.${key}`,
  ...extra,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fieldId = z.string().regex(UUID);

/** An expression of `@erp/records/expr`, checked by `parseExpr`. */
const expr = z.custom<Expr>((value) => {
  try {
    parseExpr(value);
    return true;
  } catch {
    return false;
  }
}, 'not an expression');

export const BOARD_MAX_CARD_FIELDS = 3;

export const boardSettings = z.object({
  typeId: z
    .string()
    .regex(UUID)
    .meta(label('typeId', 'Record type', { 'x-widget': 'recordType' })),
  columnFieldId: fieldId.meta(
    label('columnFieldId', 'Column field (single choice)', { 'x-widget': 'field' }),
  ),
  titleFieldId: fieldId.meta(label('titleFieldId', 'Card title', { 'x-widget': 'field' })),
  cardFieldIds: z
    .array(fieldId)
    .max(BOARD_MAX_CARD_FIELDS)
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'a field is shown twice on the card',
    })
    .default([])
    .meta(label('cardFieldIds', 'Card fields', { 'x-widget': 'field' })),
  filter: expr.optional().meta(label('filter', 'Default filter', { 'x-widget': 'expression' })),
  sumFieldId: fieldId
    .optional()
    .meta(label('sumFieldId', 'Sum per column (money field)', { 'x-widget': 'field' })),
  pageSize: z.number().int().min(1).max(200).default(100).meta(label('pageSize', 'Cards per page')),
  convertMoney: z
    .boolean()
    .optional()
    .meta(label('convertMoney', 'Convert amounts to the base currency')),
  viewId: z
    .string()
    .regex(UUID)
    .optional()
    .meta(label('viewId', 'Saved view', { 'x-widget': 'view' })),
});

export type BoardSettings = z.infer<typeof boardSettings>;
