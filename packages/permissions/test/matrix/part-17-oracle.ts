// The reference model of the purchasing matrix (part-17.test.ts; docs/design/part-17.md section 5,
// K2 case 1): what each of the seven procedures of `purchasing.*` answers a member with these roles,
// on a document nothing else stands against.
//
// It is written from docs/contracts/permissions.md and not from the code it judges: it reads the
// `RoleDef`s itself, joins them by "one of them allows it" (§2.2; a field is hidden when every role
// that reads the type hides it, §2.3), asks `read` beside every named action (§3.11), and takes the
// order of the refusals and what each procedure needs from §6.2. It evaluates a condition with the
// model of actions-oracle.ts, on plain values, and imports nothing of the product but types.
import type { RecordTypeDef } from '@erp/records';
import type { RoleDef } from '../../src/index.ts';
import { holds, type ModelRow } from './actions-oracle.ts';

/** The record types the procedures read or write. */
export const KINDS = [
  'order',
  'orderLine',
  'receipt',
  'receiptLine',
  'supplier',
  'product',
] as const;
export type Kind = (typeof KINDS)[number];
export type Types = Record<Kind, RecordTypeDef>;

export const CALLS = [
  'orders.calculate',
  'orders.place',
  'orders.close',
  'orders.cancel',
  'receipts.fromOrder',
  'receipts.post',
  'receipts.reverse',
] as const;
export type Call = (typeof CALLS)[number];

/** The values of the documents a call is about, by field key. */
export type Facts = Record<Exclude<Kind, 'supplier' | 'product'>, Record<string, unknown>>;

/**
 * What the caller says they were shown: `expectedTotal` of `orders.place`, `expectedLines` of
 * `receipts.post`. `none`: the call does not name it.
 */
export type Shown = 'right' | 'wrong' | 'none';

export type Expected =
  | { ok: true }
  | { ok: false; status: number; code: string; data?: { issues: unknown[] } | { reason: string } };

const NOT_FOUND: Expected = { ok: false, status: 404, code: 'NOT_FOUND' };
const FORBIDDEN: Expected = { ok: false, status: 403, code: 'FORBIDDEN' };
const STALE: Expected = {
  ok: false,
  status: 409,
  code: 'CONFLICT',
  data: { reason: 'stale_version' },
};
const invalid = (path: string, code: string): Expected => ({
  ok: false,
  status: 422,
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});

/** `create` as every action of a rule, or a named one (§1.3). */
type Action = 'read' | 'create' | 'post';

/** The ids of the fields of `type` that no role of `roles` which reads the type shows (§1.4, §2.3). */
export function hiddenOf(roles: readonly RoleDef[], type: RecordTypeDef): Set<string> {
  const readers = roles.flatMap((role) => {
    const rule = role.rules[type.id];
    return rule?.read?.allow === true ? [{ role, rule }] : [];
  });
  if (readers.length === 0) return new Set();
  return new Set(
    type.fields
      .filter((field) =>
        readers.every(
          ({ role, rule }) =>
            rule.fields?.[field.id] === 'hidden' ||
            (field.tags ?? []).some(
              (tag) => rule.tags?.[tag] === 'hidden' || role.tagRules?.[tag] === 'hidden',
            ),
        ),
      )
      .map((field) => field.id),
  );
}

/** What of a document the figures of a calculation are, or are made of (design 4.3). */
const FIGURES = {
  order: ['status', 'currency', 'net_total'],
  orderLine: ['order', 'position', 'quantity', 'unit_price', 'discount_percent', 'net_amount'],
} as const;
/** What a receipt takes over of its order, and where it goes (§6.2). */
const TAKEN = {
  order: ['deliver_to'],
  orderLine: ['order', 'position', 'open_quantity'],
  receipt: ['order', 'receipt_date', 'warehouse'],
  receiptLine: ['receipt', 'position', 'order_line', 'quantity'],
} as const;

/** What `expectedLines` names of a receipt: its lines, each with its order line and its quantity. */
const SHOWN = ['receipt', 'order_line', 'quantity'] as const;

/** What a posting copies of an order line onto the receipt line (§6.2). */
const GOODS = ['product', 'description', 'unit'] as const;

/** The answer; `line`: the id of the one line of the receipt, which a refusal may name. */
export function expectedOf(
  call: Call,
  roles: readonly RoleDef[],
  types: Types,
  facts: Facts,
  shown: Shown = 'none',
  line = '',
): Expected {
  const row = (kind: Kind): ModelRow => {
    const values = kind === 'supplier' || kind === 'product' ? {} : facts[kind];
    const byId = Object.entries(values).map(([key, value]) => {
      const field = types[kind].fields.find((f) => f.key === key);
      if (field === undefined) throw new Error(`part 17: ${kind} has no field ${key}`);
      return [field.id, value];
    });
    return { mine: false, values: Object.fromEntries(byId), account: null };
  };
  /** Some role allows the action, on this record or, without `on`, on the type at all. */
  const allows = (kind: Kind, action: Action, on: ModelRow | null): boolean =>
    roles.some((role) => {
      const rule = role.rules[types[kind].id];
      const access = action === 'post' ? rule?.actions?.post : rule?.[action];
      return access?.allow === true && (on === null || holds(access.when, on));
    });
  /** The record is there for the caller (§3.1, §3.2). */
  const reads = (kind: Kind): boolean => allows(kind, 'read', row(kind));
  /** §3.11: a named action always needs `read`. */
  const mayPost = (kind: 'order' | 'receipt'): boolean =>
    reads(kind) && allows(kind, 'post', row(kind));
  /** The type is readable and none of the fields is hidden. */
  const sees = (kind: Kind, keys: readonly string[]): boolean => {
    const hidden = hiddenOf(roles, types[kind]);
    return (
      allows(kind, 'read', null) &&
      !types[kind].fields.some((f) => keys.includes(f.key) && hidden.has(f.id))
    );
  };

  const kind = call.startsWith('orders.') || call === 'receipts.fromOrder' ? 'order' : 'receipt';
  // What a member may not read does not exist for them, whatever else their roles say.
  if (!reads(kind)) return NOT_FOUND;
  switch (call) {
    case 'orders.calculate':
      return sees('order', FIGURES.order) && sees('orderLine', FIGURES.orderLine)
        ? { ok: true }
        : FORBIDDEN;
    case 'orders.place':
      if (!mayPost('order')) return FORBIDDEN;
      // Said before the total is known, so right and wrong are one answer.
      if (shown !== 'none' && !sees('order', ['net_total'])) {
        return invalid('expectedTotal', 'hidden_field');
      }
      // The supplier is read with the member's own store.
      if (!reads('supplier')) return invalid('supplier', 'unknown_supplier');
      return shown === 'wrong' ? STALE : { ok: true };
    case 'orders.close':
    case 'orders.cancel':
      return mayPost('order') ? { ok: true } : FORBIDDEN;
    case 'receipts.fromOrder': {
      const creates = (['receipt', 'receiptLine'] as const).every((k) => allows(k, 'create', null));
      const all = (['order', 'orderLine', 'receipt', 'receiptLine'] as const).every((k) =>
        sees(k, TAKEN[k]),
      );
      return creates && all && reads('orderLine') ? { ok: true } : FORBIDDEN;
    }
    case 'receipts.post': {
      if (!mayPost('receipt')) return FORBIDDEN;
      // The caller sees the lines of the receipt, and of each the fields `keys`.
      const seesLines = (keys: readonly string[]) =>
        reads('receiptLine') && sees('receiptLine', keys);
      // As for the total: said before the lines are compared.
      if (shown !== 'none' && !seesLines(SHOWN)) return invalid('expectedLines', 'hidden_field');
      // A posting takes only an order the member may read, and copies only what they may see, from
      // the order line and into the receipt line: said before the lines are compared, too.
      if (!reads('order')) return invalid('order', 'unknown_order');
      const goods = reads('orderLine') && sees('orderLine', GOODS) && sees('receiptLine', GOODS);
      if (!goods) {
        // Which line it is, is told to who sees the line and what it receives.
        const told = seesLines(['receipt', 'order_line']);
        return invalid(told ? `lines.${line}.order_line` : 'id', 'hidden_field');
      }
      return shown === 'wrong' ? STALE : { ok: true };
    }
    case 'receipts.reverse':
      // §6.2 asks nothing of the order here.
      return mayPost('receipt') ? { ok: true } : FORBIDDEN;
  }
}
