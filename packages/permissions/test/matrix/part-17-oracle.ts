// The reference model of the purchasing matrix (part-17-procedures.test.ts; docs/design/part-17.md
// section 5, K2 case 1): what each of the seven procedures of `purchasing.*` answers a member with
// these roles, on a document nothing else stands against.
//
// It is written from docs/contracts/permissions.md and not from the code it judges: it reads the
// `RoleDef`s itself, joins them by "one of them allows it" (§2.2; a field is hidden when every role
// that reads the type hides it, §2.3), follows one link of a rule (§3.2), asks `read` beside every
// named action (§3.11), and takes what each procedure needs from §6.2. It evaluates a condition with
// the model of actions-oracle.ts, on plain values, and imports nothing of the product but types.
//
// WHERE THE CONTRACT NAMES NO COLUMN, the list is written here from what the design and the clause
// say in words, and its comment says so. A column that such a list and the code forgot alike does not
// show in the matrix; the loops over single columns in packages/server/test/purchasing are for that.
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

type DocumentKind = Exclude<Kind, 'supplier' | 'product'>;
type Values = Record<string, unknown>;
/** The documents a call is about: their values by field key, and what the call would make. */
export type Facts = Record<DocumentKind, Values> & {
  /** The caller owns them; what a call makes is the caller's always (§4.2). */
  mine: boolean;
  /** The receipt `receipts.fromOrder` makes, with its line. */
  made: { receipt: Values; receiptLine: Values };
};

/**
 * What the caller says they were shown: `expectedTotal` of `orders.place`, `expectedLines` of
 * `receipts.post`; for `orders.close` the line it names: that of the order, or one that is none.
 * `none`: the call does not name it.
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

type Action = 'read' | 'create' | 'update' | 'post';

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

/**
 * What the figures of a calculation are, or are made of. No clause names these columns: the design
 * (4.2, 4.3) says that a figure hidden from the caller, or made of what is hidden, is refused.
 */
const FIGURES = {
  order: ['status', 'currency', 'net_total'],
  orderLine: ['order', 'position', 'quantity', 'unit_price', 'discount_percent', 'net_amount'],
} as const;
/**
 * What a receipt takes over of its order, and where it goes. §6.2 says "all of whose lines and values
 * it takes over they may see" and names no column; which they are is design 4.3.
 */
const TAKEN = {
  order: ['deliver_to'],
  orderLine: ['order', 'position', 'open_quantity'],
  receipt: ['order', 'receipt_date', 'warehouse'],
  receiptLine: ['receipt', 'position', 'order_line', 'quantity'],
} as const;

/**
 * §6.2: "The state of an order is its `status`; for the commands on receipts it is its `status` and
 * `closed_at`". These are the two.
 */
const ORDER_STATE = ['status', 'closed_at'] as const;

/** What `expectedLines` names (§6.2): the line's reference to the receipt and the order line, and its quantity. */
const SHOWN = ['receipt', 'order_line', 'quantity'] as const;

/**
 * What a posting copies of an order line onto the receipt line. §6.2 says "a column it copies"; the
 * columns are those of design 3.1 that the system fills of a receipt line out of its order line.
 */
const GOODS = ['product', 'description', 'unit'] as const;
/** What it copies of the order onto the receipt: "the order's company or supplier" (§6.2). */
const PARTIES = ['supplier', 'legal_entity'] as const;

/** The fields of the types that name a record of another of them, for the link rules of §3.2. */
const LINKS: Partial<Record<Kind, Record<string, Kind>>> = {
  order: { supplier: 'supplier' },
  orderLine: { order: 'order', product: 'product' },
  receipt: { order: 'order' },
  receiptLine: { receipt: 'receipt', order_line: 'orderLine' },
};

/** The ids of the fields a condition names, at any depth. */
function fieldsIn(condition: unknown): string[] {
  if (typeof condition !== 'object' || condition === null) return [];
  const { field } = condition as { field?: unknown };
  return [
    ...(typeof field === 'string' ? [field] : []),
    ...Object.values(condition).flatMap((member) => fieldsIn(member)),
  ];
}

/** What the roles say of records with these values. */
function judge(roles: readonly RoleDef[], types: Types, rows: Record<DocumentKind, ModelRow>) {
  const rowOf = (kind: Kind): ModelRow =>
    kind === 'supplier' || kind === 'product'
      ? { mine: false, values: {}, account: null }
      : rows[kind];
  const rulesOf = (kind: Kind, action: Action) =>
    roles.flatMap((role) => {
      const rule = role.rules[types[kind].id];
      const access = action === 'post' ? rule?.actions?.post : rule?.[action];
      return access?.allow === true ? [access] : [];
    });
  /** By a rule without a link: a link leads one step and no further. */
  const plainly = (kind: Kind, action: Action): boolean =>
    rulesOf(kind, action).some((rule) => rule.via === undefined && holds(rule.when, rowOf(kind)));
  /** Some role allows the action on this record. */
  const allows = (kind: Kind, action: Action): boolean =>
    plainly(kind, action) ||
    rulesOf(kind, action).some(
      (rule) =>
        holds(rule.when, rowOf(kind)) &&
        (rule.via ?? []).some((link) => {
          const key = types[kind].fields.find((f) => f.id === link.field)?.key ?? '';
          const target = LINKS[kind]?.[key];
          if (target === undefined) throw new Error(`part 17: no link ${kind}.${key}: add it here`);
          return plainly(target, 'read') && (link.action !== 'update' || plainly(target, 'update'));
        }),
    );
  /** Some role allows the action on records of the type at all. */
  const allowsSome = (kind: Kind, action: Action): boolean => rulesOf(kind, action).length > 0;
  /** The record is there for the caller (§3.1, §3.2). */
  const reads = (kind: Kind): boolean => allows(kind, 'read');
  const shows = (kind: Kind, key: string): boolean => {
    const hidden = hiddenOf(roles, types[kind]);
    return (
      allowsSome(kind, 'read') && !types[kind].fields.some((f) => f.key === key && hidden.has(f.id))
    );
  };
  /** The rules that decide on which records of `kind` the action is allowed; none when on every one. */
  const deciding = (kind: Kind, action: Action) => {
    const rules = rulesOf(kind, action);
    return rules.some((rule) => rule.when === undefined && rule.via === undefined) ? [] : rules;
  };
  /** The type is readable and none of the fields is hidden. */
  const sees = (kind: Kind, keys: readonly string[]): boolean =>
    keys.every((key) => shows(kind, key));
  /**
   * §6.2: a state "of an order or of a receipt is hidden from them [...] and the rule of `post` names a
   * field that is hidden from them too, whichever it is, in its own condition or in that of the record a
   * link of it leads to".
   */
  const postsByHidden = (kind: 'order' | 'receipt'): boolean => {
    if (sees('order', ORDER_STATE) && sees('receipt', ['status'])) return false;
    const byHidden = (of: Kind, action: Action): boolean => {
      const hidden = hiddenOf(roles, types[of]);
      return deciding(of, action).some((rule) => fieldsIn(rule.when).some((id) => hidden.has(id)));
    };
    const links = deciding(kind, 'post').flatMap((rule) => rule.via ?? []);
    return (
      byHidden(kind, 'post') ||
      links.some((link) => {
        const targetId = types[kind].fields.find((f) => f.id === link.field)?.targetTypeId;
        const to = KINDS.find((k) => types[k].id === targetId);
        if (to === undefined) throw new Error(`part 17: ${kind} has no link ${link.field}`);
        return byHidden(to, 'read') || (link.action === 'update' && byHidden(to, 'update'));
      })
    );
  };
  return {
    allows,
    allowsSome,
    reads,
    postsByHidden,
    /** §3.11: a named action always needs `read`. */
    mayPost: (kind: 'order' | 'receipt'): boolean => reads(kind) && allows(kind, 'post'),
    sees,
  };
}

const rowsOf = (types: Types, facts: Facts): Record<DocumentKind, ModelRow> => {
  const row = (kind: DocumentKind): ModelRow => {
    const byId = Object.entries(facts[kind]).map(([key, value]) => {
      const field = types[kind].fields.find((f) => f.key === key);
      if (field === undefined) throw new Error(`part 17: ${kind} has no field ${key}`);
      return [field.id, value];
    });
    return { mine: facts.mine, values: Object.fromEntries(byId), account: null };
  };
  return {
    order: row('order'),
    orderLine: row('orderLine'),
    receipt: row('receipt'),
    receiptLine: row('receiptLine'),
  };
};

/** Whether the line of the order is there for the caller. */
export const showsOrderLine = (roles: readonly RoleDef[], types: Types, facts: Facts): boolean =>
  judge(roles, types, rowsOf(types, facts)).reads('orderLine');

/**
 * What a refusal of a document tells the caller. §6.2: "a refusal that rests on a value or a line hidden
 * from them says only `hidden_field`", and "every refusal of a document they may read rests on its state
 * too, whatever it says and whatever place it names [...]; when the state is hidden it is `hidden_field`
 * at the id of the document". "That holds for `CONFLICT` `stale_version` [...] and for the right `post`
 * that is missing on this record".
 */
const HIDDEN = invalid('id', 'hidden_field');
const told = (known: boolean, path: string, code: string): Expected =>
  known ? invalid(path, code) : HIDDEN;
function tellsOf({ allowsSome, postsByHidden, sees }: ReturnType<typeof judge>) {
  /** The caller sees the state of the document, and no hidden one stands behind their right `post`. */
  const seesState = (of: 'order' | 'receipt'): boolean =>
    sees(of, ['status']) && !postsByHidden(of);
  return {
    seesState,
    /** "Who has it on no record of the type at all gets `FORBIDDEN`", who has it on another as above. */
    noRight: (of: 'order' | 'receipt'): Expected =>
      seesState(of) || !allowsSome(of, 'post') ? FORBIDDEN : HIDDEN,
  };
}
const kindOf = (call: Call): 'order' | 'receipt' =>
  call.startsWith('orders.') || call === 'receipts.fromOrder' ? 'order' : 'receipt';

/**
 * The answer to a command whose id is malformed or was used for another. §6.2: what is said of it rests
 * on the state "as well, for the right `post` on this record is asked before it"; "of
 * `receipts.fromOrder`, where it is judged before anything is asked of the order, it is said always".
 */
export function expectedOfId(
  call: Exclude<Call, 'orders.calculate'>,
  roles: readonly RoleDef[],
  types: Types,
  facts: Facts,
  code: 'invalid_format' | 'key_reused',
): Expected {
  const judged = judge(roles, types, rowsOf(types, facts));
  const { seesState, noRight } = tellsOf(judged);
  const kind = kindOf(call);
  if (!judged.reads(kind)) return NOT_FOUND;
  if (call === 'receipts.fromOrder') {
    const creates = (['receipt', 'receiptLine'] as const).every((k) =>
      judged.allowsSome(k, 'create'),
    );
    return creates ? invalid('commandId', code) : FORBIDDEN;
  }
  return judged.mayPost(kind) ? told(seesState(kind), 'commandId', code) : noRight(kind);
}

/** The answer; `line`: the id of the one line of the document, which a refusal may name. */
export function expectedOf(
  call: Call,
  roles: readonly RoleDef[],
  types: Types,
  facts: Facts,
  shown: Shown = 'none',
  line = '',
): Expected {
  const judged = judge(roles, types, rowsOf(types, facts));
  const { allowsSome, mayPost, reads, sees } = judged;
  const { seesState, noRight } = tellsOf(judged);

  const kind = kindOf(call);
  // What a member may not read does not exist for them, whatever else their roles say.
  if (!reads(kind)) return NOT_FOUND;
  switch (call) {
    case 'orders.calculate':
      return sees('order', FIGURES.order) && sees('orderLine', FIGURES.orderLine)
        ? { ok: true }
        : FORBIDDEN;
    case 'orders.place':
      if (!mayPost('order')) return noRight('order');
      // Said before the total is known, so right and wrong are one answer.
      if (shown !== 'none' && !sees('order', ['net_total'])) {
        return told(seesState('order'), 'expectedTotal', 'hidden_field');
      }
      // The supplier and the products are read with the member's own store.
      if (!reads('supplier')) {
        return told(
          seesState('order') && sees('order', ['supplier']),
          'supplier',
          'unknown_supplier',
        );
      }
      if (!reads('product')) {
        const known = seesState('order') && reads('orderLine') && sees('orderLine', ['product']);
        return told(known, `lines.${line}.product`, 'unknown_product');
      }
      if (shown !== 'wrong') return { ok: true };
      return seesState('order') ? STALE : HIDDEN;
    case 'orders.close':
      if (!mayPost('order')) return noRight('order');
      // A line they may not read is none for them. That it is none is said of a placed order only, so
      // the refusal rests on the state.
      if (shown === 'wrong' || (shown === 'right' && !reads('orderLine'))) {
        return told(seesState('order'), 'lineIds.0', 'unknown_line');
      }
      return { ok: true };
    case 'orders.cancel':
      return mayPost('order') ? { ok: true } : noRight('order');
    case 'receipts.fromOrder': {
      const all = (['order', 'orderLine', 'receipt', 'receiptLine'] as const).every((k) =>
        sees(k, TAKEN[k]),
      );
      // §6.2: "their own rules for `create` and for reading must hold on every new row as it was
      // written", which is the caller's (§4.2, with its exception by records.md §6.16).
      const { receipt, receiptLine } = facts.made;
      const written = judge(
        roles,
        types,
        rowsOf(types, { ...facts, receipt, receiptLine, mine: true }),
      );
      const creates = (['receipt', 'receiptLine'] as const).every(
        (k) => written.reads(k) && written.allows(k, 'create'),
      );
      // §6.2: without the right to create receipts and their lines "it is `FORBIDDEN` before the order's
      // state is asked", so this tells nothing of it.
      if (!allowsSome('receipt', 'create') || !allowsSome('receiptLine', 'create')) {
        return FORBIDDEN;
      }
      if (creates && all && reads('orderLine')) return { ok: true };
      // What is asked after it, of the lines, the values and the new rows: "else it is `FORBIDDEN`, or
      // `hidden_field` at `orderId` when the order's state is hidden".
      return sees('order', ORDER_STATE) ? FORBIDDEN : invalid('orderId', 'hidden_field');
    }
    case 'receipts.post': {
      if (!mayPost('receipt')) return noRight('receipt');
      // The caller sees the lines of the receipt, and of each the fields `keys`.
      const seesLines = (keys: readonly string[]) =>
        reads('receiptLine') && sees('receiptLine', keys);
      // As for the total: said before the lines are compared.
      if (shown !== 'none' && !seesLines(SHOWN)) {
        return told(seesState('receipt'), 'expectedLines', 'hidden_field');
      }
      // A posting takes only an order the member may read, and copies only what they may see, from
      // the order line and into the receipt line: said before the lines are compared, too.
      const named = sees('receipt', ['order']) && seesState('receipt');
      if (!reads('order')) return told(named, 'order', 'unknown_order');
      // What follows is said of a draft on an open order only.
      const open = named && sees('order', ORDER_STATE);
      const goods = reads('orderLine') && sees('orderLine', GOODS) && sees('receiptLine', GOODS);
      if (!goods) {
        // "The place is `id` instead when the state of the receipt or the order, the receipt's
        // reference to the order, a line of the receipt, or its reference ... is hidden."
        const known = open && seesLines(['receipt', 'order_line']);
        return told(known, `lines.${line}.order_line`, 'hidden_field');
      }
      // Next the company and the supplier of the order: refused exactly when the posting would show on
      // the receipt what is hidden on the order. Hidden on both, or on the receipt alone, it posts.
      if (PARTIES.some((key) => !sees('order', [key]) && sees('receipt', [key]))) {
        return told(open, 'order', 'hidden_field');
      }
      if (shown !== 'wrong') return { ok: true };
      // Only a draft on an open order has its lines compared.
      return seesState('receipt') && sees('order', ORDER_STATE) ? STALE : HIDDEN;
    }
    case 'receipts.reverse':
      // §6.2: a reversal does not ask whether they may read the order or its lines.
      return mayPost('receipt') ? { ok: true } : noRight('receipt');
  }
}
