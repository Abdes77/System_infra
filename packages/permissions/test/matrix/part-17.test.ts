// K2, part 17, purchase orders and goods receipts (docs/design/part-17.md section 5, K2 cases 1 to 4;
// step T17OS14): nobody does more, and nobody learns more, than their roles say.
//   Case 1: the seven procedures by every caller of `CALLERS`, one case each; what is expected comes
//           from part-17-oracle.ts, written from docs/contracts/permissions.md. A caller who names a
//           total or lines says so wrong first and then right: who may not see them gets one answer.
//   Case 2: `records.*` on closed documents, and on drafts with a value for every system field.
//   Case 3: a tenant's configuration that touches the tables of the module.
//   Case 4: hidden money, no half-made receipt, a command sent again; and three behaviours the reviews
//           of T17OS04, T17OS08 and T17OS10 ask about, as they were ruled on.
//
// One workspace with every role published; one member (`mover`) takes the roles in turn. A document is
// taken from a stock and put back when the call left it as it was, so a case makes only what it uses
// up, and the cases pass in any order. Proven elsewhere and not repeated here: every refusal by the
// state of a document (packages/server/test/purchasing/{place,close,receipts,receipt-refusals}.test.ts)
// and what the template's roles write through the store (packages/config/test/templates).
// The server's test helpers are imported by relative path.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { createRecordStore, type FieldDef, type ValuesPatch } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ConfigObject } from '../../../config/src/index.ts';
import { cancelOrder } from '../../../server/src/purchasing/orders.ts';
import { testApp } from '../../../server/src/testing.ts';
import { overrideFeatures } from '../../../server/test/permissions/support.ts';
import { objectOf } from '../../../server/test/procedures/support.ts';
import {
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  documentMaker,
  invoiceBySystem,
  leftIn,
  ORDERED,
  orderEvents,
  type PurchasingWorkspace,
  place,
  postDraft,
  purchasingWorkspace,
  reversed,
  storedLines,
  storedReceipts,
  templateRole,
  unitIn,
  valuesOf,
} from '../../../server/test/purchasing/support.ts';
import type { RoleDef, TypeRule } from '../../src/index.ts';
import { createRoleCache, setUserRoles } from '../../src/server/index.ts';
import {
  CALLS,
  type Call,
  type Expected,
  expectedOf,
  type Facts,
  hiddenOf,
  KINDS,
  type Kind,
  type Shown,
} from './part-17-oracle.ts';

const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const actor = { userId: null, staffId: null, requestId: 'k2-part-17' };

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
const typeId = (kind: Kind) => objectOf('record_type', TYPE_KEYS[kind]).id;
const field = (kind: Kind, key: string) => objectOf('field', key, typeId(kind)).id;

const yes = { allow: true };
const no = { allow: false };
const where = (kind: Kind, key: string, value: string | number) => ({
  allow: true,
  when: {
    v: 1 as const,
    root: { op: 'eq' as const, left: { field: field(kind, key) }, right: { value } },
  },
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

/** Who calls. `rows`: a rule of theirs has a condition, so they are asked about two documents. */
const CALLERS = {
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
    rows: true,
    roles: [
      admin({
        order: { actions: { post: where('order', 'supplier_reference', 'ok') } },
        receipt: { actions: { post: where('receipt', 'delivery_note', 'ok') } },
      }),
    ],
  },
  // §1.5: a condition reads the field although its holder may not.
  'post by a field they may not see': {
    rows: true,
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
    rows: true,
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
  purchasing: { roles: [templateRole('purchasing')] },
  finance: { roles: [templateRole('finance')] },
  sales: { roles: [templateRole('sales')] },
  viewer: { roles: [templateRole('viewer')] },
  admin: { roles: [templateRole('admin')] },
} satisfies Record<string, { roles: RoleDef[]; rows?: true }>;
type Caller = keyof typeof CALLERS;
const callers = Object.keys(CALLERS) as Caller[];

/** Roles of case 4 alone. */
const HIDES = {
  state: admin({ order: hide('order', 'status'), receipt: hide('receipt', 'status') }),
  // Of the lines of an order this one reads those named `Paper`, and of a receipt all.
  'order lines but Paper': admin({
    orderLine: { read: where('orderLine', 'description', 'Paper') },
  }),
  'what a receipt line says': admin({
    receiptLine: hide('receiptLine', 'description', 'product', 'unit'),
  }),
  'what an order line says': admin({
    orderLine: hide('orderLine', 'description', 'product', 'unit'),
  }),
};
type Holder = Caller | keyof typeof HIDES;
const rolesOf = (holder: Holder): RoleDef[] =>
  holder in HIDES ? [HIDES[holder as keyof typeof HIDES]] : CALLERS[holder as Caller].roles;

const templateIds = new Set(
  (['admin', 'purchasing', 'finance', 'sales', 'viewer'] as const).map(
    (key) => templateRole(key).id,
  ),
);
const own = new Map(
  [...callers, ...(Object.keys(HIDES) as Holder[])]
    .flatMap((holder) => rolesOf(holder))
    .filter((role) => !templateIds.has(role.id))
    .map((role) => [role.id, role]),
);
const roleObjects = [...own.values()].map(
  ({ id, ...body }, n) =>
    ({
      id,
      kind: 'role',
      key: `x_k2_${n}`,
      rev: 1,
      body: { name: { en: `K2 ${n}` }, ...body },
    }) as unknown as ConfigObject,
);

// ---------- the workspace and its documents ----------

interface Res {
  status: number;
  data: unknown;
}
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  w = await purchasingWorkspace(roleObjects);
  tenantId = w.ws.tenantId;
  to = documentMaker(w);
  await overrideFeatures(tenantId, {
    builder: true,
    'changes.feed': true,
    'records.history': true,
  });
}, 180_000);
afterAll(async () => {
  if (w) await purgeTenant(w.ws.tenantId);
}, 60_000);

const as = (session: { cookie: string }, path: string, input?: unknown, on = app): Promise<Res> =>
  on.as(session, w.ws.host).call(path, input);
const byMember = (path: string, input?: unknown, on = app) =>
  as(w.ws.mover.session, path, input, on);
const byAdmin = (path: string, input?: unknown) => as(w.ws.members.admin.session, path, input);
let held: Holder | null = null;
/** Gives the member the roles of this caller and no other. */
async function hold(holder: Holder): Promise<void> {
  if (held === holder) return;
  const ids = rolesOf(holder).map((role) => role.id);
  await setUserRoles(w.ws.db, actor, w.ws.mover.userId, ids);
  held = holder;
}
async function done<T>(call: Promise<Res>): Promise<T> {
  const res = await call;
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as T;
}

type Which = 'ok' | 'other';
/** The states the calls need; `open`: one placed order of each `Which`, on which every receipt is. */
type State = 'draft' | 'placed' | 'open' | 'receipt' | 'posted';
interface Doc {
  id: string;
  /** Its one line. */
  line: string;
  /** Of a receipt: the order line that line receives. */
  orderLine?: string;
}
/** A document that is nowhere. */
const nothing = (): Doc => ({ id: newId(), line: newId(), orderLine: newId() });
/** `expectedLines` of a receipt here: the one place that knows the form of its entries. */
const linesShown = ({ line, orderLine }: Doc, quantity: string) => [
  { id: line, orderLineId: orderLine, quantity },
];
const stock = new Map<string, Doc[]>();
const makers: Record<State, (which: Which) => Promise<Doc>> = {
  draft: async (which) => {
    const { id, lines } = await to.order({ supplier_reference: which });
    return { id, line: lines[0] as string };
  },
  placed: async (which) => {
    const doc = await makers.draft(which);
    await place(w.admin, doc.id);
    return doc;
  },
  open: async (which) => {
    const { id, lines } = await to.order({ supplier_reference: which }, [{ quantity: 10_000 }]);
    await place(w.admin, id);
    return { id, line: lines[0] as string };
  },
  receipt: async (which) => {
    const order = await take('open', which);
    put('open', which, order);
    const header = { order: order.id, receipt_date: ORDERED, delivery_note: which };
    const id = await to.make('receipt', header);
    const values = { receipt: id, position: 2, order_line: order.line, quantity: 1 };
    return { id, line: await to.make('receiptLine', values), orderLine: order.line };
  },
  posted: async (which) => {
    const doc = await makers.receipt(which);
    await postDraft(w.admin, doc.id);
    return doc;
  },
};
const take = async (state: State, which: Which): Promise<Doc> =>
  stock.get(`${state} ${which}`)?.pop() ?? (await makers[state](which));
function put(state: State, which: Which, doc: Doc): void {
  stock.set(`${state} ${which}`, [...(stock.get(`${state} ${which}`) ?? []), doc]);
}

/** The state each call needs, and the one it leaves; null: the document is used up. */
const STATES: Record<Call, [State, State | null]> = {
  'orders.calculate': ['draft', 'draft'],
  'orders.place': ['draft', 'placed'],
  'orders.close': ['placed', null],
  'orders.cancel': ['placed', null],
  'receipts.fromOrder': ['open', 'open'],
  'receipts.post': ['receipt', 'posted'],
  'receipts.reverse': ['posted', null],
};
/** What the caller says of what they were shown, in the order it is sent. */
const NAMED: Partial<Record<Call, readonly Shown[]>> = {
  'orders.place': ['wrong', 'right', 'none'],
  'receipts.post': ['wrong', 'right', 'none'],
};
/** No job runs here, so a draft no call has taken stands at version 1. */
function inputOf(call: Call, doc: Doc, shown: Shown, commandId = newId()): object {
  const { id } = doc;
  switch (call) {
    case 'orders.calculate':
      return { id };
    case 'orders.place': {
      const expectedTotal = SEK(shown === 'right' ? 60_000 : 60_001);
      return { id, expectedVersion: 1, commandId, ...(shown === 'none' ? {} : { expectedTotal }) };
    }
    case 'receipts.fromOrder':
      return { orderId: id, commandId };
    case 'receipts.post': {
      const expectedLines = linesShown(doc, shown === 'right' ? '1' : '2');
      return { id, expectedVersion: 1, commandId, ...(shown === 'none' ? {} : { expectedLines }) };
    }
    default:
      return { id, commandId };
  }
}
const send = (call: Call, doc: Doc, shown: Shown = 'none', commandId?: string) =>
  byMember(`purchasing.${call}`, inputOf(call, doc, shown, commandId));

const refusal = ({ status, data }: Res): Expected => {
  const { code, data: more } = data as { code: string; data?: never };
  return { ok: false, status, code, ...(more === undefined ? {} : { data: more }) };
};
const issue = (path: string, code: string): Expected => ({
  ok: false,
  status: 422,
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});
const FORBIDDEN: Expected = { ok: false, status: 403, code: 'FORBIDDEN' };
const NOT_FOUND = { status: 404, code: 'NOT_FOUND' };
const factsOf = (which: Which): Facts => ({
  order: { supplier_reference: which },
  orderLine: {},
  receipt: { delivery_note: which },
  receiptLine: { position: 2 },
});

// ---------- case 1 ----------

describe('part 17 K2: the seven procedures', () => {
  const wants = (caller: Caller, call: Call, which: Which, shown: Shown = 'none', line = '') =>
    expectedOf(call, rolesOf(caller), w.types, factsOf(which), shown, line);

  // The model itself, against the words of design 4.6 and of the brief: a slip in it that agreed
  // with a slip of the code would show here.
  it('part 17 K2 case 1: the model says of the roles of the template what the design says, and every call has each answer in the table', () => {
    const code = (caller: Caller, call: Call, which: Which = 'ok', shown?: Shown) => {
      const want = wants(caller, call, which, shown);
      return want.ok ? 'ok' : want.code;
    };
    const all = (answer: string) => CALLS.map(() => answer);
    const said = (caller: Caller) => CALLS.map((call) => code(caller, call));
    expect(said('admin')).toEqual(all('ok'));
    expect(said('purchasing')).toEqual(all('ok'));
    // Reads all of it, money too, and does nothing.
    expect(said('finance')).toEqual(['ok', ...all('FORBIDDEN').slice(1)]);
    // Reads all of it but the money.
    expect(said('viewer')).toEqual(all('FORBIDDEN'));
    expect(said('sales')).toEqual(all('NOT_FOUND'));
    for (const call of CALLS) {
      const answers = new Set(
        callers.flatMap((caller) => [code(caller, call), code(caller, call, 'other')]),
      );
      expect([...answers], call).toEqual(expect.arrayContaining(['ok', 'FORBIDDEN', 'NOT_FOUND']));
    }
  });

  const cells = callers.flatMap((caller) => CALLS.map((call): [Call, Caller] => [call, caller]));
  it.each(cells)('part 17 K2 case 1: %s by %s', async (call, caller) => {
    await hold(caller);
    const [needs, leaves] = STATES[call];
    for (const which of 'rows' in CALLERS[caller]
      ? (['ok', 'other'] as const)
      : (['ok'] as const)) {
      const doc = await take(needs, which);
      const before = await leftIn(tenantId);
      const told = new Map<Shown, Res>();
      let answer: Res | null = null;
      for (const shown of NAMED[call] ?? (['none'] as const)) {
        const want = wants(caller, call, which, shown, doc.line);
        if (want.ok) {
          // What was refused before it left nothing.
          expect(await leftIn(tenantId), `${which} ${shown}`).toEqual(before);
          answer = await send(call, doc, shown);
          break;
        }
        const got = await send(call, doc, shown);
        told.set(shown, got);
        expect(refusal(got), `${which} ${shown}`).toEqual(want);
        if (want.code !== NOT_FOUND.code) continue;
        // What is not there for them is told as what is nowhere, word for word.
        const nowhere = await send(call, nothing(), shown);
        expect(got, `${which} ${shown}`).toEqual(nowhere);
      }
      // Who is refused both ways gets one answer, whatever they say they were shown.
      const [wrong, right] = [told.get('wrong'), told.get('right')];
      if (wrong !== undefined && right !== undefined) expect(right).toEqual(wrong);

      if (answer === null) {
        expect(await leftIn(tenantId), which).toEqual(before);
        put(needs, which, doc);
        continue;
      }
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      if (leaves !== null) put(leaves, which, doc);
      if (call === 'orders.calculate') {
        expect(answer.data).toMatchObject({ netTotal: SEK(60_000), issues: [] });
      } else if (call === 'receipts.fromOrder') {
        expect(answer.data).toEqual({ id: expect.any(String) });
      } else {
        // §3.4: the record as they may see it.
        const row = answer.data as { id: string; values: Record<string, unknown> };
        expect(row.id).toBe(doc.id);
        const hidden = hiddenOf(
          rolesOf(caller),
          w.types[needs === 'posted' || needs === 'receipt' ? 'receipt' : 'order'],
        );
        expect(Object.keys(row.values).filter((id) => hidden.has(id))).toEqual([]);
      }
    }
  });

  describe('with the feature off', () => {
    let off: typeof app;
    beforeAll(async () => {
      await overrideFeatures(tenantId, { 'purchasing.orders': false });
      off = testApp({ roles: createRoleCache({ ttlMs: 0 }), now: () => 0 });
    });
    afterAll(() => overrideFeatures(tenantId, { 'purchasing.orders': true }));

    it.each(CALLS.map((call) => [call]))(
      'part 17 K2 case 1: %s with the feature off is NOT_FOUND for everyone, before any other answer',
      async (call) => {
        const doc = await take(STATES[call][0], 'ok');
        const answers: Res[] = [];
        const ask = async (one: Doc) =>
          answers.push(await byMember(`purchasing.${call}`, inputOf(call, one, 'wrong'), off));
        for (const holder of ['nobody', 'a writer without post', 'viewer', 'admin'] as const) {
          await hold(holder);
          const before = await leftIn(tenantId);
          await ask(doc);
          await ask(nothing());
          expect(await leftIn(tenantId), holder).toEqual(before);
        }
        expect(refusal(answers[0] as Res)).toEqual({ ok: false, ...NOT_FOUND });
        for (const one of answers) expect(one).toEqual(answers[0]);
        put(STATES[call][0], 'ok', doc);
      },
    );
  });
});

// ---------- case 2 ----------

describe('part 17 K2: the writes of the record store on documents', () => {
  interface Outcome {
    code: string;
    issues?: { path: string; code: string }[];
    id?: string;
  }
  /** The three writes, answered alike whether they go through the API or the store. */
  interface Writer {
    create(kind: DocumentKind, values: ValuesPatch): Promise<Outcome>;
    update(kind: DocumentKind, id: string, version: number, values: ValuesPatch): Promise<Outcome>;
    remove(kind: DocumentKind, id: string, version: number): Promise<Outcome>;
  }
  const throughTheApi = (): Writer => {
    const call = async (path: string, input: object): Promise<Outcome> => {
      const { status, data } = await byAdmin(`records.${path}`, input);
      if (status === 200) return { code: 'ok', id: (data as { id: string }).id };
      const { code, data: more } = data as { code: string; data?: Pick<Outcome, 'issues'> };
      return { code, ...(more?.issues ? { issues: more.issues } : {}) };
    };
    return {
      create: (kind, values) =>
        call('create', { typeId: w.types[kind].id, values: valuesOf(w.types[kind], values) }),
      update: (kind, id, expectedVersion, values) => {
        const type = w.types[kind];
        return call('update', {
          typeId: type.id,
          id,
          expectedVersion,
          values: valuesOf(type, values),
        });
      },
      remove: (kind, id, expectedVersion) =>
        call('remove', { typeId: w.types[kind].id, id, expectedVersion }),
    };
  };
  const asTheSystem = (): Writer => {
    const { schema } = w.admin;
    const store = createRecordStore({ db: w.ws.db, schema, policy: systemPolicy(), actor });
    const outcome = async (write: Promise<{ id: string } | null>): Promise<Outcome> => {
      try {
        const row = await write;
        return { code: 'ok', ...(row ? { id: row.id } : {}) };
      } catch (error) {
        const { code, issues } = error as Outcome;
        if (typeof code !== 'string') throw error;
        return { code, ...(issues ? { issues } : {}) };
      }
    };
    return {
      create: (kind, values) =>
        outcome(store.create(w.types[kind].id, { values: valuesOf(w.types[kind], values) })),
      update: (kind, id, expectedVersion, values) => {
        const type = w.types[kind];
        return outcome(
          store.update(type.id, id, { expectedVersion, values: valuesOf(type, values) }),
        );
      },
      remove: (kind, id, expectedVersion) =>
        outcome(store.remove(w.types[kind].id, id, { expectedVersion }).then(() => null)),
    };
  };
  const WRITERS: [string, () => Writer][] = [
    ['through the API as an admin', throughTheApi],
    ['under the system policy', asTheSystem],
  ];
  const DOCUMENT_KINDS = ['order', 'orderLine', 'receipt', 'receiptLine'] as const;
  const each = DOCUMENT_KINDS.flatMap((kind) =>
    WRITERS.map(([name, writer]): [DocumentKind, string, () => Writer] => [kind, name, writer]),
  );

  /** The stored row, every column of it. */
  const rowOf = async (kind: DocumentKind, id: string): Promise<Record<string, unknown>> => {
    const [found] = await asOwner(tenantId, (c) =>
      c.query<{ row: Record<string, unknown> }>(
        `select to_jsonb(r) as row from tenant.${w.types[kind].table} r
          where r.tenant_id = $1::uuid and r.id = $2::uuid`,
        [tenantId, id],
      ),
    );
    if (!found) throw new Error(`no ${kind} ${id}`);
    return found.row;
  };
  const differing = (a: Record<string, unknown>, b: Record<string, unknown>, but: string[]) =>
    Object.keys(b)
      .filter((column) => !but.includes(column))
      .filter((column) => JSON.stringify(a[column]) !== JSON.stringify(b[column]))
      .sort();

  describe('on documents that are closed', () => {
    /** The two states no document comes back from, each with the ids by kind. */
    const closed: Record<string, Record<DocumentKind, string>> = {};
    beforeAll(async () => {
      const [cancelled, received] = [await makers.placed('ok'), await makers.placed('ok')];
      await cancelOrder(w.admin, { id: cancelled.id, commandId: newId() });
      const [posted, taken] = [
        await to.receipt(received.id, [[received.line, 1]]),
        await to.receipt(received.id, [[received.line, 1]]),
      ];
      for (const { id } of [posted, taken]) await postDraft(w.admin, id);
      await reversed(w.admin, taken.id);
      const ids = (order: Doc, receipt: { id: string; lines: string[] }) => ({
        order: order.id,
        orderLine: order.line,
        receipt: receipt.id,
        receiptLine: receipt.lines[0] as string,
      });
      closed.posted = ids(received, posted);
      closed.reversed = ids(cancelled, taken);
    }, 60_000);

    /** A field of a person, by kind. */
    const TEXT = { order: 'note', orderLine: 'description', receipt: 'note', receiptLine: 'note' };
    it.each(each)(
      'part 17 K2 case 2: %s of a placed or cancelled order, a posted or reversed receipt: records.update and records.remove are document_posted, %s',
      async (kind, _name, writer) => {
        const refused = (path: string) => ({
          code: 'VALIDATION',
          issues: [{ path, code: 'document_posted' }],
        });
        for (const [state, ids] of Object.entries(closed)) {
          const id = ids[kind];
          const before = await rowOf(kind, id);
          const left = await leftIn(tenantId);
          const version = Number(before.version);
          const key = TEXT[kind];
          expect(await writer().update(kind, id, version, { [key]: 'k2' }), state).toEqual(
            refused(field(kind, key)),
          );
          // Nor by a value of the system, back to a draft among them.
          const system = kind === 'order' || kind === 'receipt' ? { status: 'draft' } : null;
          if (system !== null) {
            expect(await writer().update(kind, id, version, system), state).toEqual(
              refused(field(kind, 'status')),
            );
          }
          // A removal says so before it looks at the version (records.md §6.10).
          for (const one of [version, version + 7]) {
            expect(await writer().remove(kind, id, one), state).toEqual(refused('id'));
          }
          expect(await rowOf(kind, id), state).toEqual(before);
          expect(await leftIn(tenantId), state).toEqual(left);
        }
      },
    );
  });

  /** The system and operational columns of design 3.1, by the key of their field. */
  const SYSTEM: Record<DocumentKind, string[]> = {
    order: [
      'status',
      'number',
      'net_total',
      'receipt_state',
      'invoice_state',
      'closed_at',
      'sent_at',
      'posted_at',
      'posted_by',
    ],
    orderLine: [
      'net_amount',
      'warehouse',
      'received_quantity',
      'invoiced_quantity',
      'cancelled_quantity',
      'open_quantity',
      'received_value_base',
      'grni_cleared_base',
    ],
    receipt: [
      'status',
      'number',
      'legal_entity',
      'supplier',
      'stock_move',
      'reversed_at',
      'reversed_by',
      'posted_at',
      'posted_by',
    ],
    receiptLine: ['product', 'description', 'unit', 'stock_value'],
  };
  /** Rows of this tenant that a forged reference may name: each value is a sound one. */
  let real = { unit: '', entity: '' };
  beforeAll(async () => {
    real = { unit: await unitIn(tenantId), entity: (await w.addEntity()).id };
  });
  function forged(one: FieldDef): ValuesPatch[string] {
    // The last option is never the default of a column.
    if (one.type === 'choice') return one.options?.at(-1)?.id as string;
    if (one.type === 'reference') return one.key === 'supplier' ? w.supplier : w.products[1];
    if (one.type === 'orgUnit') return real.unit;
    if (one.type === 'legalEntity') return real.entity;
    if (one.type === 'user') return w.ws.members.sales.userId;
    if (one.type === 'money') return SEK(4_711);
    if (one.type === 'number') return 7;
    if (one.type === 'dateTime') return '2026-01-02T03:04:05.000Z';
    if (one.type === 'text') return 'forged';
    throw new Error(`no value for a field of type ${one.type}: add one here`);
  }
  /** A value for every field the registry says the system alone writes. */
  const systemValues = (kind: DocumentKind): ValuesPatch =>
    Object.fromEntries(
      w.types[kind].fields
        .filter((one) => isSystemField(w.types[kind], one))
        .map((one) => [one.key, forged(one)]),
    );

  it.each(each)(
    'part 17 K2 case 2: %s of a draft: a value sent for each system and operational field is dropped, on create and on update, %s',
    async (kind, _name, writer) => {
      const values = systemValues(kind);
      // The registry of the code and the list of the design name the same fields.
      expect(Object.keys(values).sort()).toEqual([...SYSTEM[kind]].sort());

      const order = await makers.draft('ok');
      const receipt = await makers.receipt('ok');
      const sound: Record<DocumentKind, ValuesPatch> = {
        order: {
          legal_entity: w.entity.id,
          supplier: w.supplier,
          order_date: ORDERED,
          currency: 'SEK',
        },
        orderLine: {
          order: order.id,
          position: 2,
          product: w.products[0],
          description: 'Paper',
          quantity: 1,
          unit: 'C62',
          unit_price: SEK(100),
        },
        receipt: { order: order.id, receipt_date: ORDERED },
        receiptLine: { receipt: receipt.id, position: 3, order_line: order.line, quantity: 1 },
      };
      const made = async (sent: ValuesPatch) => {
        const got = await writer().create(kind, sent);
        expect(got).toEqual({ code: 'ok', id: expect.any(String) });
        return got.id as string;
      };
      // Made with and without them, the two rows are the same in every column.
      const [plain, id] = [await made(sound[kind]), await made({ ...sound[kind], ...values })];
      const born = await rowOf(kind, id);
      const itsOwn = ['id', 'created_at', 'updated_at'];
      expect(differing(await rowOf(kind, plain), born, itsOwn)).toEqual([]);

      // Any save writes who made it and when; these columns tell nothing of a sent value.
      const trail = ['updated_at', 'updated_by', 'version'];
      expect(await writer().update(kind, id, 1, values)).toMatchObject({ code: 'ok' });
      expect(differing(born, await rowOf(kind, id), trail)).toEqual([]);
      // Beside a field of a person only that field is written.
      const key = kind === 'orderLine' ? 'description' : 'note';
      const mixed = await writer().update(kind, id, 2, { ...values, [key]: 'k2 written' });
      expect(mixed).toMatchObject({ code: 'ok' });
      expect(differing(born, await rowOf(kind, id), trail)).toEqual([key]);
    },
  );
});

// ---------- case 3 ----------

describe("part 17 K2: a tenant's configuration", () => {
  interface Draft {
    open: boolean;
    baseVersion: number;
    rev: number;
    issues: { path: string; code: string }[];
  }
  const draftOf = async () => (await done<{ draft: Draft }>(byAdmin('builder.draftGet'))).draft;
  const discard = async () => {
    const { open, rev } = await draftOf();
    if (open) await done(byAdmin('builder.draftDiscard', { expectedRev: rev }));
  };
  /** The published versions, and what a publish would write beside them. */
  const published = async () => [
    await asOwner(tenantId, (c) =>
      c.query(
        'select x::text as row from tenant.config_versions x where tenant_id = $1 order by 1',
        [tenantId],
      ),
    ),
    await leftIn(tenantId),
  ];
  /** Applies `ops` to an empty draft and tries to publish it; answers the issues, all refused. */
  async function attempt(ops: object[]): Promise<string[]> {
    await discard();
    const { baseVersion, rev: expectedRev } = await draftOf();
    await done(byAdmin('builder.draftApply', { expectedRev, ops }));
    const { rev, issues } = await draftOf();
    const before = await published();
    const refused = await byAdmin('builder.publish', { baseVersion, expectedRev: rev });
    expect(refused).toMatchObject({ status: 422, data: { code: 'VALIDATION', data: { issues } } });
    expect(await published()).toEqual(before);
    await discard();
    expect((await draftOf()).baseVersion, 'the published version').toBe(baseVersion);
    return issues.map(({ path, code }) => `${path} ${code}`);
  }

  it("part 17 K2 case 3: a type of the tenant's own on rt_purchase_order_line is invalid_storage, and nothing is published", async () => {
    // A copy of the template's type, soundly mapped, under ids of its own that are smaller: of two
    // types on one table the schema rule names the larger id, so what names this one is the rule that
    // only a template brings such a type.
    const type = objectOf('record_type', 'purchase_order_line');
    const objects = [
      type,
      ...w.types.orderLine.fields.map((one) => objectOf('field', one.key, type.id)),
    ];
    const mine = new Map(
      objects.map(({ id }, n) => [
        id,
        `0190a5e0-0000-7000-8000-0000000e17${n.toString(16).padStart(2, '0')}`,
      ]),
    );
    const ops = objects.map(({ id, kind, key, body }) => {
      let text = JSON.stringify(body);
      for (const [from, copy] of mine) text = text.replaceAll(from, copy);
      return {
        op: 'add',
        object: { id: mine.get(id), kind, key: `x_${key}`, body: JSON.parse(text) },
      };
    });
    // Others follow: the template's type is the second one on the table now.
    expect(await attempt(ops)).toContain(`objects.${mine.get(type.id)} invalid_storage`);
  });

  it("part 17 K2 case 3: the template's order line without received_quantity is invalid_column, and nothing is published", async () => {
    const ops = [{ op: 'remove', id: field('orderLine', 'received_quantity') }];
    expect(await attempt(ops)).toContain(`objects.${typeId('orderLine')} invalid_column`);
  });
});

// ---------- case 4 ----------

describe('part 17 K2: what a caller is not told, and what they do not make', () => {
  const get = (kind: Kind, id: string) => byMember('records.get', { typeId: typeId(kind), id });

  it('part 17 K2 case 4: who may see no money places, receives, reverses and cancels, and no answer, refusal, history or feed shows any', async () => {
    // An amount nobody could take for an id, a version or a count.
    const PRICE = 7_654_321;
    const money = KINDS.slice(0, 4).flatMap((kind) =>
      w.types[kind].fields.filter((f) => f.tags?.includes('financial')).map((f) => f.id),
    );
    // Design 4.6: all money of the four types, the order's `net_total` by name.
    expect(money).toHaveLength(6);
    expect(money).toContain(field('order', 'net_total'));
    const { id, lines } = await to.order({}, [{ quantity: 1, unit_price: SEK(PRICE) }]);
    const faulty = await to.order({}, [
      { unit_price: SEK(PRICE) },
      { unit_price: { amount: PRICE, currency: 'EUR' } },
    ]);
    const { cursor } = await done<{ cursor: string }>(byAdmin('changes.since', { cursor: null }));

    await hold('no money');
    const shown: [string, unknown][] = [];
    const ask = async <T>(path: string, input: object): Promise<T> => {
      const answer = await done<T>(byMember(path, input));
      shown.push([path, answer]);
      return answer;
    };
    await ask('purchasing.orders.place', { id, expectedVersion: 1, commandId: newId() });
    const receipt = (
      await ask<{ id: string }>('purchasing.receipts.fromOrder', {
        orderId: id,
        commandId: newId(),
      })
    ).id;
    const posting = { id: receipt, expectedVersion: 1, commandId: newId() };
    await ask('purchasing.receipts.post', posting);
    await ask('purchasing.receipts.reverse', { id: receipt, commandId: newId() });
    await ask('purchasing.orders.cancel', { id, commandId: newId() });

    const refusals: [string, Res, Expected][] = [
      ['calculate', await byMember('purchasing.orders.calculate', { id }), FORBIDDEN],
      // Its lines are in two currencies, which is said to who sees prices.
      [
        'place',
        await byMember('purchasing.orders.place', {
          id: faulty.id,
          expectedVersion: 1,
          commandId: newId(),
        }),
        issue('id', 'hidden_field'),
      ],
    ];
    for (const [name, got, want] of refusals) {
      expect(refusal(got), name).toEqual(want);
      shown.push([name, got]);
    }

    const [line] = lines as [string];
    await ask('records.get', { typeId: typeId('order'), id });
    await ask('records.get', { typeId: typeId('orderLine'), id: line });
    await ask('records.list', { typeId: typeId('orderLine') });
    await ask('records.history', { typeId: typeId('order'), id, limit: 100 });
    await ask('records.history', { typeId: typeId('orderLine'), id: line, limit: 100 });
    const feed = await ask<{ types: { typeId: string; ids: string[] }[] }>('changes.since', {
      cursor,
    });
    // The feed does tell them of the order: by its id.
    expect(feed.types.find((t) => t.typeId === typeId('order'))?.ids).toContain(id);
    // What the outbox hands on to whoever listens names the documents and no amount.
    const events = [
      ...(await orderEvents(tenantId, id)),
      ...(await orderEvents(tenantId, receipt, 'receipt')),
    ];
    expect(events.map((event) => event.topic)).toEqual([
      'purchasing.order.placed',
      'purchasing.order.cancelled',
      'purchasing.receipt.posted',
      'purchasing.receipt.reversed',
    ]);
    shown.push(['the events', events]);
    for (const [name, answer] of shown) {
      const text = JSON.stringify(answer);
      expect(text, name).not.toContain(String(PRICE));
      for (const one of money) expect(text, `${name}: field ${one}`).not.toContain(one);
    }
    // The control: the total is there, for who may see it.
    const row = await done(byAdmin('records.get', { typeId: typeId('order'), id }));
    expect(row).toMatchObject({ values: { [field('order', 'net_total')]: SEK(PRICE) } });
  }, 30_000);

  it.each(['no new receipts', 'no new receipt lines'] as const)(
    'part 17 K2 case 4: fromOrder by who may create %s is FORBIDDEN, and no half of a receipt stays',
    async (holder) => {
      const { id } = await makers.placed('ok');
      await hold(holder);
      const before = await leftIn(tenantId);
      const input = { orderId: id, commandId: newId() };
      expect(refusal(await byMember('purchasing.receipts.fromOrder', input))).toEqual(FORBIDDEN);
      expect(await storedReceipts(tenantId, id)).toEqual([]);
      expect(await leftIn(tenantId)).toEqual(before);
      // The control: the refused command was not kept either, and who may makes one whole.
      await done(byAdmin('purchasing.receipts.fromOrder', input));
      expect(await storedReceipts(tenantId, id)).toMatchObject([{ lines: [{ quantity: 10 }] }]);
    },
  );

  it.each(CALLS.filter((call) => call !== 'orders.calculate').map((call) => [call]))(
    'part 17 K2 case 4: %s sent again asks the rights of today, and is no command for another person',
    async (call) => {
      const doc = await take(STATES[call][0], 'ok');
      const commandId = newId();
      const again = () => send(call, doc, 'none', commandId);
      await hold('admin');
      const first = await done<{ id: string }>(again());
      expect((await done<{ id: string }>(again())).id).toBe(first.id);
      for (const [holder, want] of [
        [call === 'receipts.fromOrder' ? 'no new receipts' : 'a writer without post', FORBIDDEN],
        ['post without read', { ok: false, ...NOT_FOUND }],
      ] as [Holder, Expected][]) {
        await hold(holder);
        const before = await leftIn(tenantId);
        expect(refusal(await again()), holder).toEqual(want);
        expect(await leftIn(tenantId), holder).toEqual(before);
      }
      const input = inputOf(call, doc, 'none', commandId);
      const before = await leftIn(tenantId);
      expect(refusal(await byAdmin(`purchasing.${call}`, input))).toEqual(
        issue('commandId', 'key_reused'),
      );
      expect(await leftIn(tenantId)).toEqual(before);
      if (call === 'receipts.fromOrder') put('open', 'ok', doc);
    },
  );

  // ---------- what the reviews ask about ----------

  /** A placed order of ten with a posted receipt of six of them. */
  async function receivedOrder() {
    const order = await makers.placed('ok');
    const { id } = await to.receipt(order.id, [[order.line, 6]]);
    await postDraft(w.admin, id);
    return { order, receipt: id };
  }

  // Review of T17OS10, N1. permissions.md §6.2 says that a posting takes only an order the member may
  // read, and says nothing of the order for a reversal: `post` on a receipt they may read decides. So
  // the counters of an order the caller cannot see move. What the caller learns is one bit: that the
  // goods were invoiced, or were not. That the masking holds for every cause: receipts.test.ts, "the
  // order itself: its receipt is reversed all the same, and a refusal tells nothing of it".
  it('part 17 K2 case 4: who may not read an order reverses its receipt, gets the receipt alone, and is not told how much of it was invoiced', async () => {
    const [free, one, all] = [await receivedOrder(), await receivedOrder(), await receivedOrder()];
    await invoiceBySystem(w, one.order.id, one.order.line, 1, 'partial');
    await invoiceBySystem(w, all.order.id, all.order.line, 6, 'partial');
    await hold('no rule on orders');
    // The order is not theirs to read, nor to act on.
    expect((await get('order', free.order.id)).status).toBe(403);
    const close = { id: free.order.id, commandId: newId() };
    expect(refusal(await byMember('purchasing.orders.close', close))).toEqual({
      ok: false,
      ...NOT_FOUND,
    });

    const reverse = (id: string) =>
      byMember('purchasing.receipts.reverse', { id, commandId: newId() });
    const said = [await reverse(one.receipt), await reverse(all.receipt)];
    // Neither the quantity nor what is `available`, and the same for both.
    for (const answer of said) {
      expect(refusal(answer)).toEqual(issue('id', 'hidden_field'));
      expect(answer).toEqual(said[0]);
    }
    const row = await done<{ values: Record<string, unknown> }>(reverse(free.receipt));
    const ofReceipt = new Set(w.types.receipt.fields.map((f) => f.id));
    expect(Object.keys(row.values).filter((id) => !ofReceipt.has(id))).toEqual([]);
    const [line] = await storedLines(tenantId, free.order.id);
    expect([line?.received_quantity, line?.open_quantity].map(Number)).toEqual([0, 10]);
  });

  // Review of T17OS10, N3, repaired there. §6.2: a posting copies only of order lines, and into fields,
  // the member may see; else `hidden_field` at the line, before anything is compared. A line that
  // names no line of the order, and a line they do see beside a hidden one: receipts.test.ts, "a line
  // of the order a rule keeps from the caller" and the case after it.
  it.each([
    ['order lines but Paper', 'one'],
    ['what an order line says', 'both'],
    ['what a receipt line says', 'both'],
  ] as const)(
    'part 17 K2 case 4: a posting copies no goods the caller may not see (%s): hidden_field at %s of two lines, and nothing is received',
    async (holder, which) => {
      const text = `k2 secret ${newId()}`;
      const { id, lines } = await to.order({}, [
        {},
        { description: text, product: w.products[1], unit: 'HUR' },
      ]);
      await place(w.admin, id);
      const receipt = await to.receipt(
        id,
        lines.map((line): [string, number] => [line, 1]),
      );
      const named = which === 'one' ? receipt.lines.slice(1) : receipt.lines;
      const want = named.map((line) => `lines.${line}.order_line hidden_field`).sort();
      const shownAs = (quantity: string) =>
        receipt.lines.flatMap((line, i) =>
          linesShown({ id: receipt.id, line, orderLine: lines[i] as string }, quantity),
        );

      await hold(holder);
      const before = await leftIn(tenantId);
      // Whether the lines they send are the right ones is not told either.
      for (const sent of [{}, { expectedLines: shownAs('1') }, { expectedLines: shownAs('2') }]) {
        const input = { id: receipt.id, expectedVersion: 1, commandId: newId(), ...sent };
        const answer = await byMember('purchasing.receipts.post', input);
        expect(answer).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });
        const { issues } = (answer.data as { data: { issues: { path: string; code: string }[] } })
          .data;
        expect(issues.map(({ path, code }) => `${path} ${code}`).sort()).toEqual(want);
        for (const secret of [text, w.products[1]]) {
          expect(JSON.stringify(answer)).not.toContain(secret);
        }
      }
      expect(await leftIn(tenantId)).toEqual(before);
      expect(await storedReceipts(tenantId, id)).toMatchObject([
        { header: { status: 'draft' }, lines: [{ description: null }, { description: null }] },
      ]);

      // Making a receipt copies the quantity, and no goods: it refuses for a line that is hidden.
      const fromOrder = { orderId: id, commandId: newId() };
      const drafted = await byMember('purchasing.receipts.fromOrder', fromOrder);
      expect(drafted.status).toBe(holder === 'order lines but Paper' ? 403 : 200);
      // The control: who may see all of it posts it.
      await postDraft(w.admin, receipt.id);
    },
  );

  // Reviews of T17OS08 (N1) and T17OS10 (N8). §6.2: a refusal that rests on a hidden value says only
  // `hidden_field`. A wrong version is told after the state was judged, so for who may not see
  // `status` the two answers differ, and with them a caller learns of any document they may post
  // whether it is a draft, without changing it. That one bit is accepted, as it is for invoices
  // (docs/DECISIONS.md, T17OS14); the case holds it where it is.
  it('part 17 K2 case 4: a wrong version tells who may not see the state whether a document is a draft', async () => {
    const STALE = {
      ok: false,
      status: 409,
      code: 'CONFLICT',
      data: { reason: 'stale_version' },
    };
    for (const [call, draft, closed] of [
      ['orders.place', 'draft', 'placed'],
      ['receipts.post', 'receipt', 'posted'],
    ] as const) {
      const [one, two] = [await take(draft, 'ok'), await take(closed, 'ok')];
      const wrong = (doc: Doc) =>
        byMember(`purchasing.${call}`, { ...inputOf(call, doc, 'none'), expectedVersion: 999 });
      await hold('state');
      const before = await leftIn(tenantId);
      expect(refusal(await wrong(one)), call).toEqual(STALE);
      expect(refusal(await wrong(two)), call).toEqual(issue('id', 'hidden_field'));
      expect(await leftIn(tenantId)).toEqual(before);
      // The control: who sees the state is told it.
      await hold('admin');
      expect(refusal(await wrong(one)), call).toEqual(STALE);
      expect(refusal(await wrong(two)), call).toEqual(issue('id', 'not_draft'));
      put(draft, 'ok', one);
      put(closed, 'ok', two);
    }
  });
});
