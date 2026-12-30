// K2, part 17, purchase orders and goods receipts (docs/design/part-17.md section 5, K2 cases 2 to 4;
// step T17OS14): nobody does more, and nobody learns more, than their roles say. Case 1, the seven
// procedures by every caller, is in part-17-procedures.test.ts.
//   Case 2: `records.*` on closed documents, and on drafts with a value for every system field.
//   Case 3: a tenant's configuration that touches the tables of the module.
//   Case 4: hidden money, no half-made receipt, a command sent again; and what the reviews of T17OS04,
//           T17OS08, T17OS10 and this step ask about, as it was ruled on.
//
// One workspace; one member takes the roles in turn. Documents come from the stock of
// part-17-support.ts, which makes what is missing, so the cases pass in any order. Proven elsewhere and
// not repeated here: every refusal by the state of a document
// (packages/server/test/purchasing/{place,close,receipts,receipt-refusals}.test.ts) and what the
// template's roles write through the store (packages/config/test/templates).
import { newId } from '@erp/db/id';
import { createRecordStore, type FieldDef, type ValuesPatch } from '@erp/records';
import { isSystemField } from '@erp/records/model';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cancelOrder, closeOrder } from '../../../server/src/purchasing/orders.ts';
import { objectOf } from '../../../server/test/procedures/support.ts';
import {
  asOwner,
  type DocumentKind,
  type DocumentMaker,
  invoiceBySystem,
  leftIn,
  ORDERED,
  orderEvents,
  type PurchasingWorkspace,
  place,
  postDraft,
  reversed,
  storedLines,
  storedOrder,
  storedReceipts,
  unitIn,
  valuesOf,
} from '../../../server/test/purchasing/support.ts';
import { CALLS, type Call, type Expected, expectedOf, KINDS, type Kind } from './part-17-oracle.ts';
import {
  actor,
  type Doc,
  done,
  factsOf,
  field,
  type Holder,
  inputOf,
  linesShown,
  matrixWorkspace,
  type Res,
  refusal,
  rolesOf,
  SEK,
  STATES,
  typeId,
} from './part-17-support.ts';

const m = matrixWorkspace([
  'no money',
  'no new receipts',
  'no new receipt lines',
  'new receipts with a note alone',
  'new receipt lines at position 99 alone',
  'a writer without post',
  'post without read',
  'no rule on orders',
  'no state',
  'no state, no order total, no received quantity',
  'order lines but Paper',
  'what a receipt line says',
  'what an order line says',
  'no state of receipts, no unit of their lines',
  'no state of receipts, no supplier on orders',
  'no order status or supplier, a reader of receipts with a note alone',
  'no order closing time, new receipt lines at position 99 alone, no unit on them',
]);
const { byAdmin, byMember, hold, send } = m;
let w: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
beforeAll(async () => {
  await m.open({ builder: true, 'changes.feed': true, 'records.history': true });
  ({ w, to, tenantId } = m);
  // What the cases below take between them.
  await m.stockUp(
    new Map([
      ['open ok', 1],
      ['draft ok', 11],
      ['placed ok', 16],
      ['receipt ok', 10],
      ['posted ok', 5],
    ]),
  );
}, 180_000);
afterAll(() => m.close(), 60_000);

const issue = (path: string, code: string): Expected => ({
  ok: false,
  status: 422,
  code: 'VALIDATION',
  data: { issues: [{ path, code }] },
});
const FORBIDDEN: Expected = { ok: false, status: 403, code: 'FORBIDDEN' };
const NOT_FOUND: Expected = { ok: false, status: 404, code: 'NOT_FOUND' };
const STALE: Expected = {
  ok: false,
  status: 409,
  code: 'CONFLICT',
  data: { reason: 'stale_version' },
};
/** What a refusal says that rests on what the caller may not see. */
const HIDDEN = issue('id', 'hidden_field');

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
      const [cancelled, received] = [await m.take('placed', 'ok'), await m.take('placed', 'ok')];
      await cancelOrder(m.w.admin, { id: cancelled.id, commandId: newId() });
      const [posted, taken] = [await m.take('posted', 'ok'), await m.take('posted', 'ok')];
      await reversed(m.w.admin, taken.id);
      const ids = (order: Doc, receipt: Doc) => ({
        order: order.id,
        orderLine: order.line,
        receipt: receipt.id,
        receiptLine: receipt.line,
      });
      closed.posted = ids(received, posted);
      closed.reversed = ids(cancelled, taken);
    }, 60_000);

    /** Values the system alone writes, the state and the counters among them, by kind. */
    const OPERATIONAL: Record<DocumentKind, ValuesPatch> = {
      order: { status: 'draft' },
      orderLine: { received_quantity: 7, open_quantity: 0 },
      receipt: { status: 'draft' },
      receiptLine: { stock_value: SEK(4_711) },
    };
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
          // Nor by a value of the system: back to a draft, or the counters of a line, the one thing
          // the guard of the table lets change while the order is placed. Refused, not dropped: the
          // state of the document is judged first.
          const values = OPERATIONAL[kind];
          expect(await writer().update(kind, id, version, values), state).toEqual(
            refused(field(kind, Object.keys(values)[0] as string)),
          );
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

      const order = await m.take('draft', 'ok');
      const receipt = await m.take('receipt', 'ok');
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

  /** How many receipt lines there are, those of no receipt and the deleted ones too. */
  const receiptLines = async (): Promise<number> => {
    const [row] = await asOwner(m.tenantId, (c) =>
      c.query<{ n: number }>(
        'select count(*)::int as n from tenant.rt_purchase_receipt_line where tenant_id = $1::uuid',
        [m.tenantId],
      ),
    );
    return Number(row?.n);
  };
  // The first two are refused before anything is written. The conditions of the other two are asked of
  // the rows as they were written: the receipt is in the table by then, with its line.
  it.each([
    'no new receipts',
    'no new receipt lines',
    'new receipts with a note alone',
    'new receipt lines at position 99 alone',
  ] as const)(
    'part 17 K2 case 4: fromOrder by who may create %s is FORBIDDEN, and no half of a receipt stays',
    async (holder) => {
      const { id } = await m.take('placed', 'ok');
      await hold(holder);
      const lines = await receiptLines();
      const before = await leftIn(tenantId);
      const input = { orderId: id, commandId: newId() };
      expect(refusal(await byMember('purchasing.receipts.fromOrder', input))).toEqual(FORBIDDEN);
      expect(await storedReceipts(tenantId, id)).toEqual([]);
      expect(await receiptLines()).toBe(lines);
      expect(await leftIn(tenantId)).toEqual(before);
      // The control: the refused command was not kept either, and who may makes one whole.
      await done(byAdmin('purchasing.receipts.fromOrder', input));
      expect(await storedReceipts(tenantId, id)).toMatchObject([{ lines: [{ quantity: 10 }] }]);
    },
  );

  it.each(CALLS.filter((call) => call !== 'orders.calculate').map((call) => [call]))(
    'part 17 K2 case 4: %s sent again asks the rights of today, and is no command for another person',
    async (call) => {
      const doc = await m.take(STATES[call][0], 'ok');
      const commandId = newId();
      const again = () => send(call, doc, 'none', commandId);
      await hold('admin');
      const first = await done<{ id: string }>(again());
      expect((await done<{ id: string }>(again())).id).toBe(first.id);
      for (const [holder, want] of [
        [call === 'receipts.fromOrder' ? 'no new receipts' : 'a writer without post', FORBIDDEN],
        ['post without read', NOT_FOUND],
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
      if (call === 'receipts.fromOrder') m.put('open', 'ok', doc);
    },
  );

  // ---------- what the reviews ask about ----------

  /** A placed order of ten with a posted receipt of six of them. */
  async function receivedOrder() {
    const order = await m.take('placed', 'ok');
    const { id } = await to.receipt(order.id, [[order.line, 6]]);
    await postDraft(w.admin, id);
    return { order, receipt: id };
  }

  // Review of T17OS10, N1. permissions.md §6.2 says that a posting takes only an order the member may
  // read, and says nothing of the order for a reversal: `post` on a receipt they may read decides. So
  // the counters of an order the caller cannot see move. What the caller learns is one bit for each
  // posted receipt they may reverse: that more is invoiced than stays received without it. That the
  // masking holds for every cause: receipts.test.ts, "the order itself: its receipt is reversed all the
  // same, and a refusal tells nothing of it".
  it('part 17 K2 case 4: who may not read an order reverses its receipt, gets the receipt alone, and is not told how much of it was invoiced', async () => {
    const [free, one, all] = [await receivedOrder(), await receivedOrder(), await receivedOrder()];
    await invoiceBySystem(w, one.order.id, one.order.line, 1, 'partial');
    await invoiceBySystem(w, all.order.id, all.order.line, 6, 'partial');
    await hold('no rule on orders');
    // The order is not theirs to read, nor to act on.
    expect((await get('order', free.order.id)).status).toBe(403);
    const close = { id: free.order.id, commandId: newId() };
    expect(refusal(await byMember('purchasing.orders.close', close))).toEqual(NOT_FOUND);

    const reverse = (id: string) =>
      byMember('purchasing.receipts.reverse', { id, commandId: newId() });
    const said = [await reverse(one.receipt), await reverse(all.receipt)];
    // Neither the quantity nor what is `available`, and the same for both.
    for (const answer of said) {
      expect(refusal(answer)).toEqual(issue('id', 'hidden_field'));
      expect(answer).toEqual(said[0]);
    }
    const row = await done<{ values: Record<string, unknown> }>(reverse(free.receipt));
    // Of the order it names the id alone, which is the receipt's own value (§3.7).
    expect(row.values[field('receipt', 'order')]).toBe(free.order.id);
    const { number } = await storedOrder(tenantId, free.order.id);
    expect(number).toEqual(expect.any(String));
    expect(JSON.stringify(row)).not.toContain(String(number));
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

  // Reviews of T17OS08 (N1), T17OS10 (N8) and T17OS14 (S5). §6.2: a refusal that rests on a hidden
  // value says only `hidden_field`. A wrong version is told after the state was judged, so for who may
  // not see `status` the two answers differ. ACCEPTED, as for invoices (docs/DECISIONS.md, T17OS14):
  // one bit, a wrong version tells a draft from the rest. No more: a placed order and a cancelled one,
  // a posted receipt and a reversed one answer alike, and closing a line that is none says the same of
  // an order in any state.
  it('part 17 K2 case 4: a wrong version tells who may not see the state a draft from the rest, and nothing tells the rest apart', async () => {
    const [draft, placed, cancelled] = [
      await m.take('draft', 'ok'),
      await m.take('placed', 'ok'),
      await m.take('placed', 'ok'),
    ];
    await cancelOrder(w.admin, { id: cancelled.id, commandId: newId() });
    const [receipt, posted, taken] = [
      await m.take('receipt', 'ok'),
      await m.take('posted', 'ok'),
      await m.take('posted', 'ok'),
    ];
    await reversed(w.admin, taken.id);
    const wrong = async (call: Call, doc: Doc) =>
      refusal(
        await byMember(`purchasing.${call}`, {
          ...inputOf(call, doc, 'none'),
          expectedVersion: 999,
        }),
      );
    /** Closes a line that is none. */
    const close = async (doc: Doc) => refusal(await m.send('orders.close', doc, 'wrong'));
    const asked = async () => ({
      place: [
        await wrong('orders.place', draft),
        await wrong('orders.place', placed),
        await wrong('orders.place', cancelled),
      ],
      post: [
        await wrong('receipts.post', receipt),
        await wrong('receipts.post', posted),
        await wrong('receipts.post', taken),
      ],
      close: [await close(draft), await close(placed), await close(cancelled)],
    });

    const before = await leftIn(tenantId);
    await hold('no state');
    expect(await asked()).toEqual({
      place: [STALE, HIDDEN, HIDDEN],
      post: [STALE, HIDDEN, HIDDEN],
      close: [HIDDEN, HIDDEN, HIDDEN],
    });
    // Nor does a total or a line they may not see tell a draft, by a refusal the others do not get.
    await hold('no state, no order total, no received quantity');
    for (const doc of [draft, placed, cancelled]) {
      expect(refusal(await send('orders.place', doc, 'right'))).toEqual(HIDDEN);
    }
    for (const doc of [receipt, posted, taken]) {
      expect(refusal(await send('receipts.post', doc, 'right'))).toEqual(HIDDEN);
    }
    // Nor do goods or a supplier a posting would show them.
    for (const holder of [
      'no state of receipts, no unit of their lines',
      'no state of receipts, no supplier on orders',
    ] as const) {
      await hold(holder);
      const model = expectedOf('receipts.post', rolesOf(holder), w.types, factsOf('ok'));
      expect(model, holder).toEqual(HIDDEN);
      for (const doc of [receipt, posted, taken]) {
        expect(refusal(await send('receipts.post', doc)), holder).toEqual(HIDDEN);
      }
    }
    // The control: who sees the state is told it.
    await hold('admin');
    const [notDraft, notPlaced] = [issue('id', 'not_draft'), issue('id', 'not_placed')];
    expect(await asked()).toEqual({
      place: [STALE, notDraft, notDraft],
      post: [STALE, notDraft, notDraft],
      close: [notPlaced, issue('lineIds.0', 'unknown_line'), notPlaced],
    });
    expect(await leftIn(tenantId)).toEqual(before);
  });

  // §6.2, as T17OS10 has it: what only an open order gets as far as rests on the state of the order, its
  // status and its closing time. What still tells an open one from the rest is a command that succeeds,
  // and `CONFLICT` `stale_version` for lines of a receipt that are not the ones they saw.
  it('part 17 K2 case 4: who may not see the state of an order is not told by a refusal of a receipt whether it is open', async () => {
    const [draft, placed, closed, cancelled] = [
      await m.take('draft', 'ok'),
      await m.take('placed', 'ok'),
      await m.take('placed', 'ok'),
      await m.take('placed', 'ok'),
    ];
    const onOrder = async ({ id, line }: Doc): Promise<Doc> => {
      const receipt = await to.receipt(id, [[line, 1]]);
      return { id: receipt.id, line: receipt.lines[0] as string, orderLine: line };
    };
    const [ofOpen, ofClosed] = [await onOrder(placed), await onOrder(closed)];
    await closeOrder(w.admin, { id: closed.id, commandId: newId() });
    await cancelOrder(w.admin, { id: cancelled.id, commandId: newId() });
    const make = async (doc: Doc) => refusal(await send('receipts.fromOrder', doc));
    const post = async (doc: Doc) => refusal(await send('receipts.post', doc));

    const before = await leftIn(tenantId);
    const blind = 'no order closing time, new receipt lines at position 99 alone, no unit on them';
    for (const holder of [
      'no order status or supplier, a reader of receipts with a note alone',
      blind,
    ] as const) {
      await hold(holder);
      for (const doc of [draft, placed, closed, cancelled]) {
        expect(await make(doc), holder).toEqual(issue('orderId', 'hidden_field'));
      }
    }
    await hold(blind);
    for (const doc of [ofOpen, ofClosed]) {
      expect(await post(doc)).toEqual(HIDDEN);
    }
    // The accepted rest of it: lines that are not the ones they saw. Of a closed order they are told
    // no more than for the right ones; that the lines are wrong is said of an open one alone.
    await hold('no state');
    expect(refusal(await send('receipts.post', ofClosed, 'wrong'))).toEqual(HIDDEN);
    expect(refusal(await send('receipts.post', ofClosed, 'right'))).toEqual(HIDDEN);
    expect(refusal(await send('receipts.post', ofOpen, 'wrong'))).toEqual(STALE);
    // The control: who sees the state is told it.
    await hold('admin');
    for (const doc of [draft, closed, cancelled]) {
      expect(await make(doc)).toEqual(issue('orderId', 'order_not_open'));
    }
    expect(await post(ofClosed)).toEqual(issue('order', 'order_not_open'));
    expect(await leftIn(tenantId)).toEqual(before);
  });
});
