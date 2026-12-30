// Every refusal of `purchasing.receipts.fromOrder`, `.post` and `.reverse` (step T17OS10; design part
// 17, 4.3), through the procedures as a signed-in member meets it: the status, the code and the
// issues, one row of a table each, and nothing left behind on the order, its receipts, the number
// series, the audit log and the outbox. What a receipt writes: `receipts.test.ts`.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RoleDef } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import type { RecordRow } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import { cancelOrder, closeOrder } from '../../src/purchasing/orders.ts';
import { testApp } from '../../src/testing.ts';
import { errorOf, refusal } from '../invoicing/support.ts';
import { objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  asOwner,
  type DocumentMaker,
  documentMaker,
  expectConsistentOrders,
  fieldId,
  fromOrder,
  invoiceBySystem,
  leftIn,
  memberOf,
  ORDERED,
  type PurchasingWorkspace,
  paperOnly,
  place,
  plainWorkspace,
  plantLines,
  postDraft,
  purchasingWorkspace,
  reversed,
  storedReceipt,
  templateRole,
  traces,
  unitIn,
} from './support.ts';

/** The roles of this file's workspace that the template has not, by what they keep from the member. */
const ROLES = [
  'noOrders',
  'noReceipts',
  'noNewLines',
  'onlyTens',
  'onlyPaper',
  'noQuantity',
  'noState',
  'noSupplier',
] as const;
type Own = (typeof ROLES)[number];
type Who = 'admin' | 'viewer' | 'sales' | 'finance' | Own;
type Path = 'fromOrder' | 'post' | 'reverse';

let w: PurchasingWorkspace;
/** Another tenant, for ids that are somebody else's. */
let other: PurchasingWorkspace;
let to: DocumentMaker;
let tenantId = '';
const tenants: string[] = [];
const roles = new Map<Own, RoleDef>();

const workspace = async (extra?: ConfigObject[]) => {
  const made = await purchasingWorkspace(extra);
  tenants.push(made.ws.tenantId);
  return made;
};
/** The rules of the roles; the ids of the template's types and fields are the same everywhere. */
function rolesOf(types: PurchasingWorkspace['types']): Record<Own, RoleDef> {
  const { receiptLine } = types;
  const root = {
    op: 'eq',
    left: { field: fieldId(receiptLine, 'quantity') },
    right: { value: 10 },
  };
  const tens = { read: { allow: true }, create: { allow: true, when: { v: 1, root } } };
  const readOnly = { read: { allow: true } };
  return {
    noOrders: adminWithout(types, {}, { order: null }),
    noReceipts: adminWithout(types, {}, { receipt: null }),
    noNewLines: adminWithout(
      types,
      {},
      { receiptLine: readOnly as unknown as RoleDef['rules'][string] },
    ),
    onlyTens: adminWithout(types, {}, { receiptLine: tens as unknown as RoleDef['rules'][string] }),
    onlyPaper: paperOnly({ types } as PurchasingWorkspace),
    noQuantity: adminWithout(types, { receiptLine: ['quantity'] }),
    noState: adminWithout(types, { order: ['status'], receipt: ['status'] }),
    noSupplier: adminWithout(types, { order: ['supplier'] }),
  };
}
beforeAll(async () => {
  other = await workspace();
  const own = rolesOf(other.types);
  for (const key of ROLES) roles.set(key, own[key]);
  w = await workspace(
    [...roles].map(([key, { id, grants, rules }]) => {
      const body = { name: { en: key }, grants, rules };
      return {
        id,
        kind: 'role',
        key: `x_${key.toLowerCase()}`,
        rev: 1,
        body,
      } as unknown as ConfigObject;
    }),
  );
  tenantId = w.ws.tenantId;
  to = documentMaker(w);
}, 180_000);
afterEach(async () => {
  for (const id of tenants) await expectConsistentOrders(id);
});
afterAll(async () => {
  for (const id of tenants) await purgeTenant(id);
}, 60_000);

// ---------- calling, and what a refusal looks like ----------

/** The member with the role; the roles of this file are given to `mover`. */
async function memberFor(who: Who) {
  const { members, mover, db } = w.ws;
  if (who === 'admin' || who === 'viewer' || who === 'sales') return members[who];
  const id = who === 'finance' ? templateRole('finance').id : roles.get(who)?.id;
  await setUserRoles(db, w.admin.actor, mover.userId, [id as string]);
  return mover;
}
/**
 * It keeps no roles: without a cache of its own an app takes the one of the process, which holds
 * those `mover` had in the case before for 30 s (docs/contracts/permissions.md §7.5).
 */
const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
const call = async (
  { session }: Awaited<ReturnType<typeof memberFor>>,
  path: Path,
  sent: Record<string, unknown>,
) =>
  (await app.as(session, w.ws.host).call(`purchasing.receipts.${path}`, sent)) as {
    status: number;
    data: { code?: string; data?: unknown };
  };

interface Issue {
  path: string;
  code: string;
  available?: string;
}
interface Said {
  status: number;
  code: string;
  data?: unknown;
}
const NOT_FOUND: Said = { status: 404, code: 'NOT_FOUND' };
const FORBIDDEN: Said = { status: 403, code: 'FORBIDDEN' };
const STALE: Said = { status: 409, code: 'CONFLICT', data: { reason: 'stale_version' } };
const issues = (...all: Issue[]): Said => ({
  status: 422,
  code: 'VALIDATION',
  data: { issues: all },
});
const issue = (path: string, code: string, available?: string): Said =>
  issues({ path, code, ...(available === undefined ? {} : { available }) });

/** What a row of a table prepares: the order it is about, the input, and what is said. */
interface Case {
  order: string;
  sent: Record<string, unknown>;
  said: Said;
  who?: Who;
}
type Row = [name: string, prepare: () => Promise<Case>];

/** Makes the case, sends it, and proves the answer and that nothing of the call stayed. */
async function judge(path: Path, prepare: Row[1]): Promise<void> {
  const { order, sent, said, who = 'admin' } = await prepare();
  // First: a role given is a change of its own.
  const member = await memberFor(who);
  const before = await traces(tenantId, order);
  const { status, data } = await call(member, path, sent);
  expect({ status, code: data.code, ...(data.data ? { data: data.data } : {}) }).toEqual(said);
  expect(await traces(tenantId, order)).toEqual(before);
}

// ---------- the states a row starts from ----------

const plant = (
  table: 'order' | 'receipt' | 'receipt_line',
  id: string,
  set: string,
  params: unknown[] = [],
) =>
  asOwner(
    tenantId,
    (c) =>
      c.query(`update tenant.rt_purchase_${table} set ${set} where id = $1::uuid`, [id, ...params]),
    true,
  );
const made = async (quantities: number[], header = {}) =>
  to.order(
    header,
    quantities.map((quantity) => ({ quantity })),
  );
const placed = async (quantities: number[], header = {}) => {
  const order = await made(quantities, header);
  await place(w.admin, order.id);
  return order;
};
/** A placed order and a draft receipt with these quantities on its lines, in their order. */
const drafted = async (ordered: number[], received: number[], header = {}) => {
  const order = await placed(ordered, header);
  const receipt = await to.receipt(
    order.id,
    received.map((n, i): [string, number] => [order.lines[i] as string, n]),
  );
  return { order: order.id, orderLines: order.lines, receipt: receipt.id, lines: receipt.lines };
};
const posted = async (ordered: number[], received: number[]) => {
  const all = await drafted(ordered, received);
  await postDraft(w.admin, all.receipt);
  return all;
};
const close = (id: string) => closeOrder(w.admin, { id, commandId: newId() });
const cancel = (id: string) => cancelOrder(w.admin, { id, commandId: newId() });

const make = (orderId: string) => ({ orderId, commandId: newId() });
const post = async (id: string) => ({
  id,
  expectedVersion: (await storedReceipt(tenantId, id)).header.version,
  commandId: newId(),
});
const reverse = (id: string) => ({ id, commandId: newId() });

const foreignOrder = async () => (await documentMaker(other).order()).id;
const foreignReceipt = async () => {
  const theirs = documentMaker(other);
  return (await theirs.receipt((await theirs.order()).id, [])).id;
};

// ---------- the tables ----------

const FROM_ORDER: Row[] = [
  [
    'an order there is not',
    async () => ({ order: (await placed([1])).id, sent: make(newId()), said: NOT_FOUND }),
  ],
  [
    'an order of another workspace',
    async () => ({
      order: (await placed([1])).id,
      sent: make(await foreignOrder()),
      said: NOT_FOUND,
    }),
  ],
  [
    'an order that was deleted',
    async () => {
      const { id } = await made([1]);
      await to.remove('order', id);
      return { order: id, sent: make(id), said: NOT_FOUND };
    },
  ],
  ...(['sales', 'noOrders'] as const).map(
    (who): Row => [
      `who may not read orders (${who})`,
      async () => {
        const { id } = await placed([1]);
        return { order: id, sent: make(id), said: NOT_FOUND, who };
      },
    ],
  ),
  ...(['viewer', 'finance', 'noReceipts', 'noNewLines'] as const).map(
    (who): Row => [
      `who may not create a receipt and its lines (${who})`,
      async () => {
        const { id } = await placed([1]);
        return { order: id, sent: make(id), said: FORBIDDEN, who };
      },
    ],
  ),
  [
    'whose right to create does not hold on every line as written',
    async () => {
      const { id } = await placed([10, 4]);
      return { order: id, sent: make(id), said: FORBIDDEN, who: 'onlyTens' };
    },
  ],
  [
    'who may not see what is taken over',
    async () => {
      const { id } = await placed([1]);
      return { order: id, sent: make(id), said: FORBIDDEN, who: 'noQuantity' };
    },
  ],
  [
    'who may not see a line of the order',
    async () => {
      const { id } = await to.order({}, [{}, { description: 'Secret' }]);
      await place(w.admin, id);
      return { order: id, sent: make(id), said: FORBIDDEN, who: 'onlyPaper' };
    },
  ],
  [
    'an order that is a draft',
    async () => {
      const { id } = await made([1]);
      return { order: id, sent: make(id), said: issue('orderId', 'order_not_open') };
    },
  ],
  [
    'an order that is closed',
    async () => {
      const { id } = await placed([1]);
      await close(id);
      return { order: id, sent: make(id), said: issue('orderId', 'order_not_open') };
    },
  ],
  [
    'an order that is cancelled',
    async () => {
      const { id } = await placed([1]);
      await cancel(id);
      return { order: id, sent: make(id), said: issue('orderId', 'order_not_open') };
    },
  ],
  [
    'an order that takes no goods, to who may not see why',
    async () => {
      const { id } = await placed([1]);
      await close(id);
      return {
        order: id,
        sent: make(id),
        said: issue('orderId', 'hidden_field'),
        who: 'noState',
      };
    },
  ],
  [
    'an order that has nothing open',
    async () => {
      const { order } = await posted([1], [1]);
      return { order, sent: make(order), said: issue('orderId', 'nothing_open') };
    },
  ],
  [
    'a command id used for another order',
    async () => {
      const [{ id: first }, { id }] = [await placed([1]), await placed([1])];
      const commandId = newId();
      await fromOrder(w.admin, first, commandId);
      return {
        order: id,
        sent: { orderId: id, commandId },
        said: issue('commandId', 'key_reused'),
      };
    },
  ],
  [
    'the command id of another member',
    async () => {
      const { id } = await placed([1]);
      const commandId = newId();
      await fromOrder(w.admin, id, commandId);
      const said = issue('commandId', 'key_reused');
      return { order: id, sent: { orderId: id, commandId }, said, who: 'onlyPaper' };
    },
  ],
];

const POST: Row[] = [
  [
    'a receipt there is not',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      return { order, sent: { ...(await post(receipt)), id: newId() }, said: NOT_FOUND };
    },
  ],
  [
    'a receipt of another workspace',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const sent = { ...(await post(receipt)), id: await foreignReceipt() };
      return { order, sent, said: NOT_FOUND };
    },
  ],
  [
    'a receipt that was deleted',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      await to.remove('receipt', receipt);
      return { order, sent: await post(receipt), said: NOT_FOUND };
    },
  ],
  ...(['sales', 'noReceipts'] as const).map(
    (who): Row => [
      `who may not read receipts (${who})`,
      async () => {
        const { order, receipt } = await drafted([1], [1]);
        return { order, sent: await post(receipt), said: NOT_FOUND, who };
      },
    ],
  ),
  ...(['viewer', 'finance'] as const).map(
    (who): Row => [
      `who may read receipts and not post them (${who})`,
      async () => {
        const { order, receipt } = await drafted([1], [1]);
        return { order, sent: await post(receipt), said: FORBIDDEN, who };
      },
    ],
  ),
  [
    'a receipt that is posted',
    async () => {
      const { order, receipt } = await posted([1], [1]);
      return { order, sent: await post(receipt), said: issue('id', 'not_draft') };
    },
  ],
  [
    'a receipt that is reversed',
    async () => {
      const { order, receipt } = await posted([1], [1]);
      await reversed(w.admin, receipt);
      return { order, sent: await post(receipt), said: issue('id', 'not_draft') };
    },
  ],
  [
    'another version than the caller saw',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const sent = await post(receipt);
      await to.change('receipt', receipt, { note: 'x' });
      return { order, sent, said: STALE };
    },
  ],
  ...(
    [
      ['another quantity on a line', 'changed'],
      ['a line more', 'added'],
      ['a line less', 'removed'],
      ['another line of the order on a line', 'other'],
    ] as const
  ).map(
    ([what, how]): Row => [
      `${what} than the caller was shown`,
      async () => {
        const { order, orderLines, receipt, lines } = await drafted([4, 4, 4], [1]);
        const more = await to.make('receiptLine', {
          receipt,
          position: 2,
          order_line: orderLines[1] as string,
          quantity: 2,
        });
        const shown = [
          { id: lines[0] as string, orderLineId: orderLines[0] as string, quantity: '1' },
          { id: more, orderLineId: orderLines[1] as string, quantity: '2' },
        ];
        const sent = { ...(await post(receipt)), expectedLines: shown };
        if (how === 'changed') await to.change('receiptLine', more, { quantity: 3 });
        if (how === 'other') {
          await to.change('receiptLine', more, { order_line: orderLines[2] as string });
        }
        if (how === 'removed') await to.remove('receiptLine', more);
        if (how === 'added') sent.expectedLines = shown.slice(0, 1);
        return { order, sent, said: STALE };
      },
    ],
  ),
  ...(['1', '2'] as const).map(
    (quantity): Row => [
      `the lines shown, to who may not see their quantity (${quantity === '1' ? 'right' : 'wrong'})`,
      async () => {
        const { order, orderLines, receipt, lines } = await drafted([4], [1]);
        const [id, orderLineId] = [lines[0] as string, orderLines[0] as string];
        const expectedLines = [{ id, orderLineId, quantity }];
        const sent = { ...(await post(receipt)), expectedLines };
        return { order, sent, said: issue('expectedLines', 'hidden_field'), who: 'noQuantity' };
      },
    ],
  ),
  ...(
    ['no order', 'an unknown order', 'an order of another workspace', 'a deleted order'] as const
  ).map(
    (what): Row => [
      `a receipt of ${what}`,
      async () => {
        const { order, receipt } = await drafted([1], [1]);
        let named: string | null = null;
        if (what === 'an unknown order') named = newId();
        if (what === 'an order of another workspace') named = await foreignOrder();
        if (what === 'a deleted order') {
          named = (await made([1])).id;
          await to.remove('order', named);
        }
        await plant('receipt', receipt, 'order_id = $2::uuid', [named]);
        return { order, sent: await post(receipt), said: issue('order', 'unknown_order') };
      },
    ],
  ),
  [
    'a receipt of an order the caller may not read',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const said = issue('order', 'unknown_order');
      return { order, sent: await post(receipt), said, who: 'noOrders' };
    },
  ],
  [
    'a receipt of a draft order',
    async () => {
      const { id, lines } = await made([1]);
      const receipt = await to.receipt(id, [[lines[0] as string, 1]]);
      const said = issue('order', 'order_not_open');
      return { order: id, sent: await post(receipt.id), said };
    },
  ],
  ...(
    [
      ['a closed order', close],
      ['a cancelled order', cancel],
    ] as const
  ).map(
    ([what, end]): Row => [
      `a receipt of ${what}`,
      async () => {
        const { order, receipt } = await drafted([1], [1]);
        await end(order);
        return { order, sent: await post(receipt), said: issue('order', 'order_not_open') };
      },
    ],
  ),
  ...(
    [
      ['of another workspace', () => unitIn(other.ws.tenantId), 'unknown_org_unit'],
      ['there is not', async () => newId(), 'unknown_org_unit'],
      ['that is archived', () => unitIn(tenantId, true), 'archived_org_unit'],
    ] as const
  ).map(
    ([what, unit, code]): Row => [
      `a warehouse ${what}`,
      async () => {
        const { order, receipt } = await drafted([1], [1]);
        await plant('receipt', receipt, 'warehouse_id = $2::uuid', [await unit()]);
        return { order, sent: await post(receipt), said: issue('warehouse', code) };
      },
    ],
  ),
  [
    'a receipt without a day',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      await to.change('receipt', receipt, { receipt_date: null });
      const said = issue('receipt_date', 'receipt_date_required');
      return { order, sent: await post(receipt), said };
    },
  ],
  [
    'a receipt without a line',
    async () => {
      const { order, receipt } = await drafted([1], []);
      return { order, sent: await post(receipt), said: issue('lines', 'no_lines') };
    },
  ],
  [
    'a line of another order',
    async () => {
      const { order, receipt, lines } = await drafted([1], [1]);
      const strange = (await placed([1])).lines[0];
      await to.change('receiptLine', lines[0] as string, { order_line: strange as string });
      const said = issue(`lines.${lines[0]}.order_line`, 'order_line_mismatch');
      return { order, sent: await post(receipt), said };
    },
  ],
  [
    'a line without a line of the order',
    async () => {
      const { order, receipt, lines } = await drafted([1], [1]);
      await plant('receipt_line', lines[0] as string, 'order_line_id = null');
      const said = issue(`lines.${lines[0]}.order_line`, 'order_line_mismatch');
      return { order, sent: await post(receipt), said };
    },
  ],
  [
    'a line of the order twice',
    async () => {
      const { id, lines } = await placed([2]);
      const line = lines[0] as string;
      const receipt = await to.receipt(id, [
        [line, 1],
        [line, 1],
      ]);
      const said = issue(`lines.${receipt.lines[1]}.order_line`, 'duplicate_line');
      return { order: id, sent: await post(receipt.id), said };
    },
  ],
  [
    'a line without a quantity',
    async () => {
      const { order, receipt, lines } = await drafted([4], [1]);
      await plant('receipt_line', lines[0] as string, 'quantity = null');
      const said = issue(`lines.${lines[0]}.quantity`, 'quantity_positive', '4');
      return { order, sent: await post(receipt), said };
    },
  ],
  [
    'more than was ordered, with what is open',
    async () => {
      const { order, receipt, lines } = await drafted([10], [10.000001]);
      const said = issue(`lines.${lines[0]}.quantity`, 'over_receipt', '10');
      return { order, sent: await post(receipt), said };
    },
  ],
  [
    'more than an earlier receipt left, with what is open',
    async () => {
      const { order, orderLines } = await posted([10], [6.5]);
      const next = await to.receipt(order, [[orderLines[0] as string, 4]]);
      const said = issue(`lines.${next.lines[0]}.quantity`, 'over_receipt', '3.5');
      return { order, sent: await post(next.id), said };
    },
  ],
  [
    'more than 1,000 lines',
    async () => {
      const { id } = await made([1]);
      await plantLines(w, id, 999);
      await place(w.admin, id);
      const receipt = await fromOrder(w.admin, id);
      await asOwner(
        tenantId,
        (c) =>
          c.query(
            `insert into tenant.rt_purchase_receipt_line
               (tenant_id, id, type_id, receipt_id, position, order_line_id, quantity)
             select tenant_id, $2::uuid, type_id, receipt_id, 5000, order_line_id, 1
               from tenant.rt_purchase_receipt_line where receipt_id = $1::uuid limit 1`,
            [receipt, newId()],
          ),
        true,
      );
      return { order: id, sent: await post(receipt), said: issue('lines', 'too_many_lines') };
    },
  ],
  ...(['purchases', 'all'] as const).map(
    (area): Row => [
      `a day in a period closed for ${area}`,
      async () => {
        const own = await w.addEntity();
        const { order, receipt } = await drafted([1], [1], { legal_entity: own.id });
        await lockPeriod(w.admin, { legalEntityId: own.id, area, through: '2026-06-30' });
        const said = issue('receipt_date', 'period_locked');
        return { order, sent: await post(receipt), said };
      },
    ],
  ),
  [
    'what stands against it, to who may not see the quantity',
    async () => {
      const { order, receipt } = await drafted([1], [2]);
      const said = issue('id', 'hidden_field');
      return { order, sent: await post(receipt), said, who: 'noQuantity' };
    },
  ],
  [
    'its state, to who may not see it',
    async () => {
      const { order, receipt } = await posted([1], [1]);
      const said = issue('id', 'hidden_field');
      return { order, sent: await post(receipt), said, who: 'noState' };
    },
  ],
  ...([1, 99] as const).map(
    (quantity): Row => [
      `the supplier, which the caller may see on the receipt only (${quantity === 1 ? 'sound' : 'too much'})`,
      async () => {
        const { order, receipt } = await drafted([1], [quantity]);
        const said = issue('order', 'hidden_field');
        return { order, sent: await post(receipt), said, who: 'noSupplier' };
      },
    ],
  ),
  ...([1, 99] as const).map(
    (quantity): Row => [
      `a line of the order the caller may not see (${quantity === 1 ? 'sound' : 'too much'})`,
      async () => {
        const { id, lines } = await to.order({}, [{}, { description: 'Secret' }]);
        await place(w.admin, id);
        const receipt = await to.receipt(id, [[lines[1] as string, quantity]]);
        const said = issue(`lines.${receipt.lines[0]}.order_line`, 'hidden_field');
        return { order: id, sent: await post(receipt.id), said, who: 'onlyPaper' };
      },
    ],
  ),
  [
    'a command id used for another receipt',
    async () => {
      const [first, { order, receipt }] = [await drafted([1], [1]), await drafted([1], [1])];
      const commandId = newId();
      await postDraft(w.admin, first.receipt, { commandId });
      const sent = { ...(await post(receipt)), commandId };
      return { order, sent, said: issue('commandId', 'key_reused') };
    },
  ],
  [
    'the command id of another member',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const sent = await post(receipt);
      await postDraft(w.admin, receipt, sent);
      return { order, sent, said: issue('commandId', 'key_reused'), who: 'onlyPaper' };
    },
  ],
];

const REVERSE: Row[] = [
  [
    'a receipt there is not',
    async () => ({ order: (await placed([1])).id, sent: reverse(newId()), said: NOT_FOUND }),
  ],
  [
    'a receipt of another workspace',
    async () => ({
      order: (await placed([1])).id,
      sent: reverse(await foreignReceipt()),
      said: NOT_FOUND,
    }),
  ],
  ...(['sales', 'noReceipts'] as const).map(
    (who): Row => [
      `who may not read receipts (${who})`,
      async () => {
        const { order, receipt } = await posted([1], [1]);
        return { order, sent: reverse(receipt), said: NOT_FOUND, who };
      },
    ],
  ),
  ...(['viewer', 'finance'] as const).map(
    (who): Row => [
      `who may read receipts and not post them (${who})`,
      async () => {
        const { order, receipt } = await posted([1], [1]);
        return { order, sent: reverse(receipt), said: FORBIDDEN, who };
      },
    ],
  ),
  [
    'a receipt that is a draft',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      return { order, sent: reverse(receipt), said: issue('id', 'not_posted') };
    },
  ],
  [
    'a receipt that is reversed already',
    async () => {
      const { order, receipt } = await posted([1], [1]);
      await reversed(w.admin, receipt);
      return { order, sent: reverse(receipt), said: issue('id', 'already_reversed') };
    },
  ],
  ...(
    [
      ['in part', 2, 'partial', '4'],
      ['beyond what came', 9, 'full', '0'],
    ] as const
  ).map(
    ([what, quantity, state, available]): Row => [
      `goods that are invoiced ${what}, with what may be reversed`,
      async () => {
        const { order, orderLines, receipt, lines } = await posted([10], [6]);
        await invoiceBySystem(w, order, orderLines[0] as string, quantity, state);
        const said = issue(`lines.${lines[0]}.quantity`, 'already_invoiced', available);
        return { order, sent: reverse(receipt), said };
      },
    ],
  ),
  ...(['noQuantity', 'noOrders'] as const).map(
    (who): Row => [
      `goods that are invoiced, to who may not see it (${who})`,
      async () => {
        const { order, orderLines, receipt } = await posted([10], [6]);
        await invoiceBySystem(w, order, orderLines[0] as string, 6, 'full');
        return { order, sent: reverse(receipt), said: issue('id', 'hidden_field'), who };
      },
    ],
  ),
  [
    'its state, to who may not see it',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const said = issue('id', 'hidden_field');
      return { order, sent: reverse(receipt), said, who: 'noState' };
    },
  ],
  [
    'the command id of its posting',
    async () => {
      const { order, receipt } = await drafted([1], [1]);
      const commandId = newId();
      await postDraft(w.admin, receipt, { commandId });
      return { order, sent: { id: receipt, commandId }, said: issue('commandId', 'key_reused') };
    },
  ],
  [
    'the command id of another member',
    async () => {
      const { order, receipt } = await posted([1], [1]);
      const sent = reverse(receipt);
      await reversed(w.admin, receipt, sent.commandId);
      return { order, sent, said: issue('commandId', 'key_reused'), who: 'onlyPaper' };
    },
  ],
];

describe('purchasing.receipts.fromOrder refuses', () => {
  it.each(FROM_ORDER)('%s', (_name, prepare) => judge('fromOrder', prepare));
});
describe('purchasing.receipts.post refuses', () => {
  it.each(POST)('%s', (_name, prepare) => judge('post', prepare));
});
describe('purchasing.receipts.reverse refuses', () => {
  it.each(REVERSE)('%s', (_name, prepare) => judge('reverse', prepare));
});

// ---------- the three alike ----------

describe('the three of purchasing.receipts', () => {
  it('say so where the workspace has no such types', async () => {
    const plain = await plainWorkspace();
    tenants.push(plain.tenantId);
    const before = await leftIn(plain.tenantId);
    for (const [path, sent] of [
      ['fromOrder', make(newId())],
      ['post', { ...reverse(newId()), expectedVersion: 1 }],
      ['reverse', reverse(newId())],
    ] as const) {
      const answer = await testApp()
        .as(plain.session, plain.host)
        .call(`purchasing.receipts.${path}`, sent);
      expect(answer, path).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND', data: { reason: 'purchasing_not_installed' } },
      });
    }
    expect(await leftIn(plain.tenantId)).toEqual(before);
  }, 30_000);

  it('take no input of another form', async () => {
    const { order, receipt } = await drafted([1], [1]);
    const before = await traces(tenantId, order);
    for (const [path, sent] of [
      ['fromOrder', { ...make(order), commandId: 'x' }],
      ['fromOrder', { ...make(order), id: order }],
      ['post', { ...(await post(receipt)), commandId: 'x' }],
      ['post', { ...(await post(receipt)), exchangeRate: 1.5 }],
      ['post', { ...(await post(receipt)), expectedLines: [] }],
      ['post', { ...(await post(receipt)), expectedLines: [{ id: receipt, quantity: '1' }] }],
      ['post', reverse(receipt)],
      ['reverse', { ...reverse(receipt), expectedVersion: 1 }],
    ] as [Path, Record<string, unknown>][]) {
      expect((await call(w.ws.members.admin, path, sent)).status, JSON.stringify(sent)).toBe(400);
    }
    expect(await traces(tenantId, order)).toEqual(before);
  });
});

// ---------- the configuration of a tenant ----------

describe('a field the tenant defined otherwise', () => {
  const changedField = (
    key: string,
    type: string,
    change: (body: JsonObject) => JsonObject,
  ): ConfigObject => {
    const field = objectOf('field', key, objectOf('record_type', type).id);
    return {
      ...field,
      base: { layer: w.ws.pin.templateId, rev: field.rev },
      body: change(field.body as JsonObject),
    } as unknown as ConfigObject;
  };
  const formula = (key: string, type: string, text: string) =>
    changedField(key, type, ({ defaultValue: _none, required: _any, ...body }) => ({
      ...body,
      computed: { formula: text },
    }));
  /**
   * Posts a receipt in a workspace with the field, `later` run before it, and gives what is said and
   * its one line.
   */
  const postedIn = async (
    field: ConfigObject | null,
    later: (own: PurchasingWorkspace) => Promise<void> = async () => {},
  ) => {
    const own = await workspace(field === null ? [] : [field]);
    const maker = documentMaker(own);
    const { id, lines } = await maker.order();
    await place(own.admin, id);
    const receipt = await maker.make('receipt', { order: id, receipt_date: ORDERED });
    // Nobody gives a value to a field that is a formula.
    const line = await maker.make('receiptLine', {
      receipt,
      position: 1,
      order_line: lines[0] as string,
      ...(field?.key === 'quantity' ? {} : { quantity: 5 }),
    });
    await later(own);
    const before = await traces(own.ws.tenantId, id);
    const { version: expectedVersion } = (await storedReceipt(own.ws.tenantId, receipt)).header;
    const { status, data } = (await testApp()
      .as(own.ws.members.admin.session, own.ws.host)
      .call('purchasing.receipts.post', { id: receipt, expectedVersion, commandId: newId() })) as {
      status: number;
      data: Partial<RecordRow> & { code?: string; data?: unknown };
    };
    expect(await traces(own.ws.tenantId, id)).toEqual(before);
    return { own, line, receipt, said: { status, code: data.code, data: data.data } };
  };

  it('without its numbering is refused in words', async () => {
    const plain = changedField(
      'number',
      'purchase_receipt',
      ({ autoNumber: _taken, ...body }) => body,
    );
    const { own, receipt, said } = await postedIn(plain);
    expect(said).toEqual(issue(fieldId(own.types.receipt, 'number'), 'no_number_at_posting'));
    // Only a draft of an open order gets as far, so it is not said where a state is hidden.
    for (const kind of ['receipt', 'order'] as const) {
      const blind = await memberOf(own.ws, adminWithout(own.types, { [kind]: ['status'] }));
      expect(refusal(await errorOf(() => postDraft(blind, receipt))), kind).toEqual([
        { path: 'id', code: 'hidden_field' },
      ]);
    }
  }, 60_000);

  it('and that takes no such value is refused at the column of the line', async () => {
    // A type is never changed: the tenant took the field away and has one of its own on the column.
    const { line, said } = await postedIn(null, async ({ ws, admin }) => {
      const unit = objectOf('field', 'unit', objectOf('record_type', 'purchase_receipt_line').id);
      const { options: _none, ...body } = unit.body as JsonObject;
      const email = { id: newId(), kind: 'field', key: 'x_unit' };
      const draft = await getDraft(ws.db);
      const ops = [
        { op: 'remove', id: unit.id },
        { op: 'add', object: { ...email, body: { ...body, type: 'email' } } },
      ];
      const { rev } = await applyDraftOps(ws.db, admin.actor, {
        expectedRev: draft?.rev ?? 0,
        ops: ops as unknown as Parameters<typeof applyDraftOps>[2]['ops'],
      });
      const versions = (await listVersions(ws.db)).map(({ version }) => version);
      await publish(ws.db, admin.actor, { baseVersion: Math.max(...versions), expectedRev: rev });
    });
    expect(said).toEqual(issue(`lines.${line}.unit`, 'invalid_format'));
  }, 60_000);

  it('and that the copied text moves makes the receipt contradict itself', async () => {
    const text = 'IF(LEN(description) > 0, 5, 4)';
    const { said } = await postedIn(formula('quantity', 'purchase_receipt_line', text));
    expect(said).toEqual(issue('lines', 'formula_conflict'));
  }, 60_000);
});
