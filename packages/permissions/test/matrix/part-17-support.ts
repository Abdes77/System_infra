// What the two files of the purchasing matrix share (part-17-procedures.test.ts: K2 case 1;
// part-17.test.ts: cases 2 to 4): the callers and their roles, a workspace in which one member takes
// them in turn, and documents to call the procedures on. Two files, so that two workers of K2 share the
// work; each builds a workspace of its own with the roles it uses. Nothing here registers a hook.
// The server's test helpers are imported by relative path.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { expect } from 'vitest';
import type { ConfigObject } from '../../../config/src/index.ts';
import { testApp } from '../../../server/src/testing.ts';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import { objectOf } from '../../../server/test/procedures/support.ts';
import {
  asOwner,
  type DocumentMaker,
  documentMaker,
  insertPostedReceipt,
  leftIn,
  type PurchasingWorkspace,
  placeBySystem,
  plantOrders,
  plantReceipts,
  purchasingWorkspace,
  templateRole,
} from '../../../server/test/purchasing/support.ts';
import type { RoleDef, TypeRule } from '../../src/index.ts';
import { createRoleCache, setUserRoles } from '../../src/server/index.ts';
import {
  type Call,
  type Expected,
  type Facts,
  KINDS,
  type Kind,
  type Shown,
} from './part-17-oracle.ts';

export const SEK = (amount: number) => ({ amount, currency: 'SEK' });
export const actor = { userId: null, staffId: null, requestId: 'k2-part-17' };

// ---------- the callers ----------

const TYPE_KEYS: Record<Kind, string> = {
  order: 'purchase_order',
  orderLine: 'purchase_order_line',
  receipt: 'purchase_receipt',
  receiptLine: 'purchase_receipt_line',
  supplier: 'company',
  product: 'product',
};
/** The ids of the template, the same in every tenant, so the roles are written before the workspace. */
export const typeId = (kind: Kind) => objectOf('record_type', TYPE_KEYS[kind]).id;
export const field = (kind: Kind, key: string) => objectOf('field', key, typeId(kind)).id;

const yes = { allow: true };
const no = { allow: false };
const where = (kind: Kind, key: string, value: string | number) => ({
  allow: true,
  when: {
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: field(kind, key) }, right: { value } },
  },
});
/** `OWN_RECORDS` of the contract (§1.5), written out: the oracle judges what a tenant stores. */
const theirOwn = {
  allow: true,
  when: {
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: 'ownerId' }, right: { var: 'user.id' } },
  },
};
/** The records that have no `key`. */
const without = (kind: Kind, key: string) => ({
  allow: true,
  when: {
    v: 1 as const,
    root: { op: 'empty' as const, arg: { field: field(kind, key) } },
  },
});
/** The records whose `key` names one the holder may read, or read and change (§1.3). */
const through = (kind: Kind, key: string, action?: 'update') => ({
  allow: true,
  via: [{ field: field(kind, key), ...(action === undefined ? {} : { action }) }],
});
const hide = (kind: Kind, ...keys: string[]) => ({
  fields: Object.fromEntries(keys.map((key) => [field(kind, key), 'hidden' as const])),
});
/** The template's `admin` with a part of its rule on some types replaced; null takes the rule away. */
function admin(patches: Partial<Record<Kind, Record<string, unknown> | null>> = {}): RoleDef {
  const role = { ...structuredClone(templateRole('admin')), id: newId() };
  for (const [kind, patch] of Object.entries(patches) as [Kind, object | null][]) {
    if (patch === null) delete role.rules[typeId(kind)];
    else role.rules[typeId(kind)] = { ...role.rules[typeId(kind)], ...patch } as TypeRule;
  }
  return role;
}
const NO_ACTIONS = { actions: {} };
const POST = { actions: { post: yes } };

const reader: RoleDef = {
  id: newId(),
  grants: {},
  rules: Object.fromEntries(KINDS.map((kind) => [typeId(kind), { read: yes }])),
};
/** Holds `post` on both documents and may read neither. */
const blind = admin({ order: { read: no }, receipt: { read: no } });
/** Everything but what the tag `financial` marks: no money at all. */
const noMoney: RoleDef = { ...admin(), tagRules: { financial: 'hidden' } };

/**
 * Who calls. `rows`: a rule of theirs has a condition, so they are asked about these documents, one of
 * each; every other caller about one that is `ok`.
 */
export const CALLERS = {
  nobody: { roles: [] },
  // The two greatest grants say nothing about records (§1.2).
  'the grants alone': {
    roles: [{ id: newId(), grants: { customize: true, manageMembers: true }, rules: {} }],
  },
  'a reader': { roles: [reader] },
  'a writer without post': { roles: [admin({ order: NO_ACTIONS, receipt: NO_ACTIONS })] },
  'post without read': { roles: [blind] },
  'post on orders alone': { roles: [admin({ receipt: NO_ACTIONS })] },
  'post on receipts alone': { roles: [admin({ order: NO_ACTIONS })] },
  'post on some documents': {
    rows: ['ok', 'other'],
    roles: [
      admin({
        order: { actions: { post: where('order', 'supplier_reference', 'ok') } },
        receipt: { actions: { post: where('receipt', 'delivery_note', 'ok') } },
      }),
    ],
  },
  // §1.5: a condition reads the field although its holder may not.
  'post by a field they may not see': {
    rows: ['ok', 'other'],
    roles: [
      admin({
        order: {
          actions: { post: where('order', 'supplier_reference', 'ok') },
          ...hide('order', 'supplier_reference'),
        },
        receipt: {
          actions: { post: where('receipt', 'delivery_note', 'ok') },
          ...hide('receipt', 'delivery_note'),
        },
      }),
    ],
  },
  'a reader of some orders': {
    rows: ['ok', 'other'],
    roles: [admin({ order: { read: where('order', 'supplier_reference', 'ok'), ...POST } })],
  },
  'no rule on orders': { roles: [admin({ order: null, orderLine: null })] },
  'no rule on order lines': { roles: [admin({ orderLine: null })] },
  'no rule on companies': { roles: [admin({ supplier: null })] },
  'no new receipts': { roles: [admin({ receipt: { create: no } })] },
  'no new receipt lines': { roles: [admin({ receiptLine: { create: no } })] },
  'no rule on receipt lines': { roles: [admin({ receiptLine: null })] },
  'no money': { roles: [noMoney] },
  'no order total': { roles: [admin({ order: hide('order', 'net_total') })] },
  'no unit price': { roles: [admin({ orderLine: hide('orderLine', 'unit_price') })] },
  'no order line on receipt lines': {
    roles: [admin({ receiptLine: hide('receiptLine', 'order_line') })],
  },
  // What a posting copies, where it is taken from and where it goes.
  'no description of order lines': {
    roles: [admin({ orderLine: hide('orderLine', 'description') })],
  },
  'no unit of receipt lines': { roles: [admin({ receiptLine: hide('receiptLine', 'unit') })] },
  'no product of order lines, no order line on receipt lines': {
    roles: [
      admin({
        orderLine: hide('orderLine', 'product'),
        receiptLine: hide('receiptLine', 'order_line'),
      }),
    ],
  },
  'no received quantity': { roles: [admin({ receiptLine: hide('receiptLine', 'quantity') })] },
  // The lines of the receipts here stand at position 2; a line taken over from an order at 1.
  'a reader of some receipt lines': {
    roles: [admin({ receiptLine: { read: where('receiptLine', 'position', 1) } })],
  },
  // §2.2: one role reads, another one posts; together their holder does both.
  'a reader who also holds post without read': { roles: [reader, blind] },
  // §2.3: what one reading role shows is visible.
  'no money, beside a reader': { roles: [noMoney, reader] },
  // Rules by whose record it is (§1.5), the commonest there are.
  'their own orders and receipts': {
    rows: ['mine', 'ok'],
    roles: [
      admin({
        order: { read: theirOwn, actions: { post: theirOwn } },
        receipt: { read: theirOwn, actions: { post: theirOwn } },
      }),
    ],
  },
  'post on their own alone': {
    rows: ['mine', 'ok'],
    roles: [
      admin({
        order: { actions: { post: theirOwn } },
        receipt: { actions: { post: theirOwn } },
      }),
    ],
  },
  'their own order lines': {
    rows: ['mine', 'ok'],
    roles: [admin({ orderLine: { read: theirOwn } })],
  },
  // Their own beside those with the note, so they read the receipt they make.
  'a reader of some receipts': {
    rows: ['ok', 'other'],
    roles: [
      admin({
        receipt: {
          read: {
            allow: true,
            when: {
              v: 1 as const,
              root: {
                op: 'or' as const,
                args: [where('receipt', 'delivery_note', 'ok').when.root, theirOwn.when.root],
              },
            },
          },
        },
      }),
    ],
  },
  // They may create any receipt and would not read the one they make: it has no note
  // (records.md §6.16).
  'a reader of receipts with a note alone': {
    roles: [admin({ receipt: { read: where('receipt', 'delivery_note', 'ok') } })],
  },
  // §4.2: a condition on `create` is asked of the row as it was written.
  'new receipts with a note alone': {
    roles: [admin({ receipt: { create: where('receipt', 'delivery_note', 'ok') } })],
  },
  'new receipt lines at position 99 alone': {
    roles: [admin({ receiptLine: { create: where('receiptLine', 'position', 99) } })],
  },
  // §3.2: a line is read by the rule of the record it names.
  'lines by the rule of their document': {
    rows: ['ok', 'other'],
    roles: [
      admin({
        order: { read: where('order', 'supplier_reference', 'ok') },
        orderLine: { read: through('orderLine', 'order') },
        receiptLine: { read: through('receiptLine', 'receipt') },
      }),
    ],
  },
  'lines of the orders they may change, which is none': {
    roles: [
      admin({
        order: { update: no },
        orderLine: { read: through('orderLine', 'order', 'update') },
      }),
    ],
  },
  'no rule on products': { roles: [admin({ product: null })] },
  // §6.2: a refusal that rests on a hidden value does not tell its reason.
  'no rule on companies, no supplier on orders': {
    roles: [admin({ supplier: null, order: hide('order', 'supplier') })],
  },
  'no rule on products, no product on order lines': {
    roles: [admin({ product: null, orderLine: hide('orderLine', 'product') })],
  },
  'no rule on orders, no order on receipts': {
    roles: [admin({ order: null, orderLine: null, receipt: hide('receipt', 'order') })],
  },
  // What a posting copies of the order itself: refused when it is hidden there and shown here.
  'no supplier on orders': { roles: [admin({ order: hide('order', 'supplier') })] },
  'no company on orders': { roles: [admin({ order: hide('order', 'legal_entity') })] },
  'no supplier on receipts': { roles: [admin({ receipt: hide('receipt', 'supplier') })] },
  'no supplier on orders nor on receipts': {
    roles: [admin({ order: hide('order', 'supplier'), receipt: hide('receipt', 'supplier') })],
  },
  'no supplier on orders, no order on receipts': {
    roles: [admin({ order: hide('order', 'supplier'), receipt: hide('receipt', 'order') })],
  },
  'no state': {
    roles: [admin({ order: hide('order', 'status'), receipt: hide('receipt', 'status') })],
  },
  // The right is missing on this record alone, which might be for its state: they are not told so.
  'no state, post on some documents': {
    rows: ['ok', 'other'],
    roles: [
      admin({
        order: {
          actions: { post: where('order', 'supplier_reference', 'ok') },
          ...hide('order', 'status'),
        },
        receipt: {
          actions: { post: where('receipt', 'delivery_note', 'ok') },
          ...hide('receipt', 'status'),
        },
      }),
    ],
  },
  // A total or lines they may not see are refused for a draft alone, which would tell the state.
  'no state, no order total, no received quantity': {
    roles: [
      admin({
        order: hide('order', 'status', 'net_total'),
        receipt: hide('receipt', 'status'),
        receiptLine: hide('receiptLine', 'quantity'),
      }),
    ],
  },
  // The state of the order is its status and its closing time. A receipt is refused to these for what
  // only an open order gets as far as: the one they would make, and the posting of one.
  'no order status or supplier, a reader of receipts with a note alone': {
    roles: [
      admin({
        order: hide('order', 'status', 'supplier'),
        receipt: { read: where('receipt', 'delivery_note', 'ok') },
      }),
    ],
  },
  'no order closing time, new receipt lines at position 99 alone, no unit on them': {
    roles: [
      admin({
        order: hide('order', 'closed_at'),
        receiptLine: {
          create: where('receiptLine', 'position', 99),
          ...hide('receiptLine', 'unit'),
        },
      }),
    ],
  },
  purchasing: { roles: [templateRole('purchasing')] },
  finance: { roles: [templateRole('finance')] },
  sales: { roles: [templateRole('sales')] },
  viewer: { roles: [templateRole('viewer')] },
  admin: { roles: [templateRole('admin')] },
} satisfies Record<string, { roles: RoleDef[]; rows?: readonly Which[] }>;
export type Caller = keyof typeof CALLERS;
export const callers = Object.keys(CALLERS) as Caller[];

/** Roles of case 4 alone. */
export const HIDES = {
  // Of the lines of an order this one reads those named `Paper`, and of a receipt all.
  'order lines but Paper': admin({
    orderLine: { read: where('orderLine', 'description', 'Paper') },
  }),
  'what a receipt line says': admin({
    receiptLine: hide('receiptLine', 'description', 'product', 'unit'),
  }),
  // From these a posting is refused before anything is compared, which only a draft gets to.
  'no state of receipts, no unit of their lines': admin({
    receipt: hide('receipt', 'status'),
    receiptLine: hide('receiptLine', 'unit'),
  }),
  'no state of receipts, no supplier on orders': admin({
    order: hide('order', 'supplier'),
    receipt: hide('receipt', 'status'),
  }),
  // A condition reads the state although its holder may not (§1.5).
  'no state, post on drafts alone': admin({
    order: { actions: { post: where('order', 'status', 'draft') }, ...hide('order', 'status') },
    receipt: {
      actions: { post: where('receipt', 'status', 'draft') },
      ...hide('receipt', 'status'),
    },
  }),
  'no state, post on posted documents alone': admin({
    order: { actions: { post: where('order', 'status', 'posted') }, ...hide('order', 'status') },
    receipt: {
      actions: { post: where('receipt', 'status', 'posted') },
      ...hide('receipt', 'status'),
    },
  }),
  // The right rests on a state of the order they do not see, and all the rest of the state they do: on
  // receipts through the order (§3.2), on orders by the closing time.
  'no order status, post on receipts of the draft orders they may change': admin({
    order: { update: where('order', 'status', 'draft'), ...hide('order', 'status') },
    receipt: { actions: { post: through('receipt', 'order', 'update') } },
  }),
  // The number follows the state: the placing gives it.
  'no order status or number, post on receipts of the orders without one they may change': admin({
    order: { update: without('order', 'number'), ...hide('order', 'status', 'number') },
    receipt: { actions: { post: through('receipt', 'order', 'update') } },
  }),
  'no order closing time, post on orders without one': admin({
    order: {
      actions: { post: without('order', 'closed_at') },
      ...hide('order', 'closed_at'),
    },
  }),
  'no state, no post': admin({
    order: { ...NO_ACTIONS, ...hide('order', 'status') },
    receipt: { ...NO_ACTIONS, ...hide('receipt', 'status') },
  }),
  // Half of the state of an order, for the commands on receipts; that of a receipt they see.
  'no order closing time': admin({ order: hide('order', 'closed_at') }),
  'what an order line says': admin({
    orderLine: hide('orderLine', 'description', 'product', 'unit'),
  }),
};
export type Holder = Caller | keyof typeof HIDES;
export const rolesOf = (holder: Holder): RoleDef[] =>
  holder in HIDES ? [HIDES[holder as keyof typeof HIDES]] : CALLERS[holder as Caller].roles;

/** The roles as the objects a configuration holds; those of the template are published with it. */
function roleObjects(holders: readonly Holder[]): ConfigObject[] {
  const shipped = new Set(
    (['admin', 'purchasing', 'finance', 'sales', 'viewer'] as const).map(
      (key) => templateRole(key).id,
    ),
  );
  const own = new Map(
    holders
      .flatMap((holder) => rolesOf(holder))
      .filter((role) => !shipped.has(role.id))
      .map((role) => [role.id, role]),
  );
  return [...own.values()].map(
    ({ id, ...body }, n) =>
      ({
        id,
        kind: 'role',
        key: `x_k2_${n}`,
        rev: 1,
        body: { name: { en: `K2 ${n}` }, ...body },
      }) as unknown as ConfigObject,
  );
}

// ---------- the documents ----------

/** By the reference or note a document carries; `mine`: the caller's own, every other the admin's. */
export type Which = 'ok' | 'other' | 'mine';
/** The states the calls need; `open`: one placed order of each `Which`, on which every receipt is. */
export type State = 'draft' | 'placed' | 'open' | 'receipt' | 'posted';
export interface Doc {
  id: string;
  /** Its one line. */
  line: string;
  /** Of a receipt: the order line that line receives. */
  orderLine?: string;
}
/** What stands on the documents of the stock, and on the receipt `fromOrder` makes of one. */
export const factsOf = (which: Which): Facts => ({
  mine: which === 'mine',
  order: { supplier_reference: which },
  orderLine: { position: 1 },
  receipt: { delivery_note: which },
  receiptLine: { position: 2 },
  made: { receipt: {}, receiptLine: { position: 1 } },
});
/** A document that is nowhere. */
export const nothing = (): Doc => ({ id: newId(), line: newId(), orderLine: newId() });
/** `expectedLines` of a receipt: the one place that knows the form of its entries. */
export const linesShown = ({ line, orderLine }: Doc, quantity: string) => [
  { id: line, orderLineId: orderLine, quantity },
];

/** The state each call needs, and the one it leaves; null: the document is used up. */
export const STATES: Record<Call, [State, State | null]> = {
  'orders.calculate': ['draft', 'draft'],
  'orders.place': ['draft', 'placed'],
  'orders.close': ['placed', null],
  'orders.cancel': ['placed', null],
  'receipts.fromOrder': ['open', 'open'],
  'receipts.post': ['receipt', 'posted'],
  'receipts.reverse': ['posted', null],
};

/** What `send` sends. No job runs here, so a draft no call has taken stands at version 1. */
export function inputOf(call: Call, doc: Doc, shown: Shown, commandId = newId()): object {
  const { id } = doc;
  const named = (member: object) => (shown === 'none' ? {} : member);
  switch (call) {
    case 'orders.calculate':
      return { id };
    case 'orders.place': {
      const expectedTotal = SEK(shown === 'right' ? 60_000 : 60_001);
      return { id, expectedVersion: 1, commandId, ...named({ expectedTotal }) };
    }
    case 'orders.close':
      return { id, commandId, ...named({ lineIds: [shown === 'right' ? doc.line : newId()] }) };
    case 'receipts.fromOrder':
      return { orderId: id, commandId };
    case 'receipts.post': {
      const expectedLines = linesShown(doc, shown === 'right' ? '1' : '2');
      return { id, expectedVersion: 1, commandId, ...named({ expectedLines }) };
    }
    default:
      return { id, commandId };
  }
}

export interface Res {
  status: number;
  data: unknown;
}
export const refusal = ({ status, data }: Res): Expected => {
  const { code, data: more } = data as { code: string; data?: never };
  return { ok: false, status, code, ...(more === undefined ? {} : { data: more }) };
};
export async function done<T>(call: Promise<Res>): Promise<T> {
  const res = await call;
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
}

/** A place of its own in the stock of documents. */
export type Slot = `${State} ${Which}`;

/**
 * A workspace with the roles of `holders` published and one member who takes them in turn, and a
 * stock of documents. It registers no hook: `open` and `close` belong into the file's own.
 */
export function matrixWorkspace(holders: readonly Holder[]) {
  // `hold` alone changes who holds what here, and it empties this: every call after it reads the
  // roles anew, and the calls of one holder read them once. The clock stands still.
  const roles = createRoleCache({ now: () => 0 });
  const newApp = () => testApp({ roles, now: () => 0 });
  const app = newApp();
  let w: PurchasingWorkspace;
  let held: Holder | null = null;
  const stock = new Map<Slot, Doc[]>();
  /** What the last `leavesNothing` found, as long as nothing here has written since; else null. */
  let known: unknown = null;

  const as = async (
    session: { cookie: string },
    path: string,
    input: unknown,
    on = app,
  ): Promise<Res> => {
    const res = await on.as(session, w.ws.host).call(path, input);
    if (res.status === 200) known = null;
    return res;
  };
  const byMember = (path: string, input?: unknown, on = app) =>
    as(w.ws.mover.session, path, input, on);

  const own = (which: Which) => (which === 'mine' ? w.ws.mover : w.ws.members.admin).userId;
  /** Gives planted documents and their lines what `which` says of them, as the owner of the tables. */
  const mark = (kind: 'order' | 'receipt', which: Which, ids: readonly string[]) =>
    asOwner(
      w.ws.tenantId,
      async (c) => {
        const table = `tenant.rt_purchase_${kind}`;
        const note = kind === 'order' ? 'supplier_reference' : 'delivery_note';
        // The lines of the receipts stand at position 2; a line taken over from an order at 1.
        const position = kind === 'order' ? 1 : 2;
        const given = [w.ws.tenantId, ids, own(which)];
        await c.query(
          `update ${table} set ${note} = $4, owner_id = $3::uuid
            where tenant_id = $1::uuid and id = any($2::uuid[])`,
          [...given, which],
        );
        await c.query(
          `update ${table}_line set position = $4::numeric, owner_id = $3::uuid
            where tenant_id = $1::uuid and ${kind}_id = any($2::uuid[])`,
          [...given, position],
        );
      },
      true,
    );
  /** `count` new documents. Planted, for the store takes one record at a time; see `plantOrders`. */
  async function make(state: State, which: Which, count: number): Promise<Doc[]> {
    known = null;
    if (state === 'receipt' || state === 'posted') {
      const order = await take('open', which);
      put('open', which, order);
      let made: { id: string; lines: string[] }[] = [];
      if (state === 'receipt') {
        const one = { order: order.id, lines: [[order.line, 1]] as const };
        made = await plantReceipts(
          w,
          Array.from({ length: count }, () => one),
        );
      } else {
        for (let n = 0; n < count; n += 1) {
          const lines = [{ orderLineId: order.line, quantity: 1 }];
          const { id, lineIds } = await insertPostedReceipt(w.ws.tenantId, order.id, lines, {
            workspace: w,
          });
          made.push({ id, lines: lineIds });
        }
      }
      await mark(
        'receipt',
        which,
        made.map(({ id }) => id),
      );
      return made.map(({ id, lines }) => ({
        id,
        line: lines[0] as string,
        orderLine: order.line,
      }));
    }
    const made = await plantOrders(w, count, [state === 'open' ? 10_000 : 10]);
    const ids = made.map(({ id }) => id);
    await mark('order', which, ids);
    if (state !== 'draft') for (const id of ids) await placeBySystem(w, id);
    return made.map(({ id, lines }) => ({ id, line: lines[0] as string }));
  }
  const slot = (state: State, which: Which): Slot => `${state} ${which}`;
  const take = async (state: State, which: Which): Promise<Doc> =>
    stock.get(slot(state, which))?.pop() ?? ((await make(state, which, 1))[0] as Doc);
  function put(state: State, which: Which, ...docs: Doc[]): void {
    stock.set(slot(state, which), [...(stock.get(slot(state, which)) ?? []), ...docs]);
  }

  return {
    get w() {
      return w;
    },
    get to(): DocumentMaker {
      return documentMaker(w);
    },
    get tenantId() {
      return w.ws.tenantId;
    },
    newApp,
    byMember,
    byAdmin: (path: string, input?: unknown) => as(w.ws.members.admin.session, path, input),
    send: (call: Call, doc: Doc, shown: Shown = 'none', commandId?: string) =>
      byMember(`purchasing.${call}`, inputOf(call, doc, shown, commandId)),
    left: () => leftIn(w.ws.tenantId),
    /**
     * Runs `refusals`, calls of `send` that are all refused, and expects the logs to hold after them
     * what they held before. After refusals the reading serves the next ones too. For a file that
     * writes through this workspace alone.
     */
    async leavesNothing(refusals: () => Promise<void>, message: string): Promise<void> {
      const before = known ?? (await leftIn(w.ws.tenantId));
      known = null;
      await refusals();
      const after = await leftIn(w.ws.tenantId);
      expect(after, message).toEqual(before);
      known = after;
    },
    async features(overrides: Record<string, boolean>): Promise<void> {
      known = null;
      await overrideFeatures(w.ws.tenantId, overrides);
    },
    take,
    put,
    async open(features: Record<string, boolean> = {}): Promise<void> {
      w = await purchasingWorkspace(roleObjects(holders));
      if (Object.keys(features).length > 0) await overrideFeatures(w.ws.tenantId, features);
    },
    /** Makes what the cases will use up, before the first of them. */
    async stockUp(needs: ReadonlyMap<Slot, number>): Promise<void> {
      for (const [name, count] of needs) {
        const [state, which] = name.split(' ') as [State, Which];
        put(state, which, ...(await make(state, which, count)));
      }
    },
    async close(): Promise<void> {
      if (w) await purgeTenant(w.ws.tenantId);
    },
    /** Gives the member the roles of this holder and no other. */
    async hold(holder: Holder): Promise<void> {
      if (held === holder) return;
      const ids = rolesOf(holder).map((role) => role.id);
      known = null;
      await setUserRoles(w.ws.db, actor, w.ws.mover.userId, ids);
      roles.clear();
      held = holder;
    },
  };
}
