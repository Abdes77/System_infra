// The server side of track T07D together, through the API (step T07DS12a; docs/design/part-07.md
// 2.20 to 2.28, 4.6 to 4.8). A tenant's configuration gains computed fields of the three modes, a
// default, a show-when, a rule and a number pattern in a draft (`builder.draftApply`, feature
// `records.formulas`) and is published; the jobs that follow (`formula.reconcile`,
// `formula.recalc`, `records.number.fill`) give the records that exist their values; saves through
// `records.create` and `records.update` compute `save` values, defaults and numbers and check the
// rule; `formula.recompute` keeps the `job` total current after a source change; `records.computed`
// answers the `read` field; `formulas.plans` and `formulas.status` say what was published and how
// far it is. The invoices are on the `json` or the `table` storage setting (`rt_sample`, with the
// number, the customer and the total in columns); `pnpm test:legacy` runs the legacy layout. A role
// that may not see a line's price sees neither the line's amount nor the invoice total anywhere.
import type { ConfigObject } from '@erp/config';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { FORMULA_VALUES_CHANGED } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import { FORMULA_RECALC_JOB } from '../../src/jobs/formula-recalc.ts';
import { FORMULA_RECOMPUTE_JOB, recomputeFormulas } from '../../src/jobs/formula-recompute.ts';
import { FORMULA_RECONCILE_JOB, reconcileFormulas } from '../../src/jobs/formula-reconcile.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../procedures/support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

// The CRM template's own stored formulas (step T10DS01): with no quote, they are ready at once
// and stay so while the tenant's invoice formulas change.
const QUOTE = objectOf('record_type', 'quote').id;
const QUOTE_LINE = objectOf('record_type', 'quote_line').id;
const QUOTE_TOTAL = objectOf('field', 'total', QUOTE).id;
const LINE_AMOUNT = objectOf('field', 'amount', QUOTE_LINE).id;

const STORAGES = ['json', 'table'] as const;
type Storage = (typeof STORAGES)[number];

const eur = (amount: number) => ({ amount, currency: 'EUR' });
const year = new Date().getUTCFullYear();

interface Row {
  id: string;
  typeId: string;
  version: number;
  createdAt: string;
  values: Record<string, unknown>;
}
interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string; ruleId?: string }[] };
}
interface View {
  open: boolean;
  baseVersion: number;
  rev: number;
}
interface StatusRow {
  fieldId: string;
  typeId: string;
  state: string;
  done: number;
  total: number | null;
  error: string | null;
}
type TypePlans = {
  computed: Record<string, { plan: unknown; mode: string }>;
  defaults: Record<string, unknown>;
  showWhen: Record<string, unknown>;
  rules: { id: string; plan: unknown; fieldId?: string; message: Record<string, string> }[];
};

/** The ids of one storage's world: the three types, their fields, the rule and the clerk role. */
function idsOf() {
  return Object.fromEntries(
    [
      'CUST',
      'custName',
      'since',
      'INV',
      'number',
      'customer',
      'note',
      'memo',
      'total',
      'LINE',
      'invoice',
      'qty',
      'price',
      'amount',
      'RULE',
      'CLERK',
      'FULL',
    ].map((k) => [k, newId()]),
  ) as Record<string, string>;
}
type Ids = ReturnType<typeof idsOf>;

const field = (
  id: string,
  typeId: string,
  key: string,
  order: number,
  body: Record<string, unknown>,
): ConfigObject =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId, name: { en: key }, order, ...body },
  }) as ConfigObject;

const typeBody = (storage: Storage | 'json', key: string, labelFieldId?: string) => ({
  name: { en: key },
  pluralName: { en: `${key}s` },
  storage,
  ...(storage === 'table' ? { table: 'rt_sample' } : {}),
  ...(labelFieldId === undefined ? {} : { labelFieldId }),
});

/** The invoice fields' bodies; `column` only on the table storage. */
function invoiceFields(storage: Storage, ids: Ids) {
  const col = (c: string) => (storage === 'table' ? { column: c } : {});
  return {
    number: { typeId: ids.INV, name: { en: 'x_number' }, order: 1, type: 'text', ...col('c_text') },
    customer: {
      typeId: ids.INV,
      name: { en: 'x_customer' },
      order: 2,
      type: 'reference',
      targetTypeId: ids.CUST,
      indexed: true,
      ...col('c_uuid'),
    },
    note: { typeId: ids.INV, name: { en: 'x_note' }, order: 3, type: 'text' },
    memo: { typeId: ids.INV, name: { en: 'x_memo' }, order: 4, type: 'text' },
    total: {
      typeId: ids.INV,
      name: { en: 'x_total' },
      order: 5,
      type: 'money',
      ...col('c_money'),
    },
  };
}

/** What the tenant has before the draft: the three types without any formula, and the clerk. */
function provisioned(storage: Storage, ids: Ids): ConfigObject[] {
  const inv = invoiceFields(storage, ids);
  const allow = { allow: true };
  return [
    {
      id: ids.CUST,
      kind: 'record_type',
      key: 'x_customer',
      rev: 1,
      body: typeBody('json', 'x_customer', ids.custName),
    } as ConfigObject,
    field(ids.custName, ids.CUST, 'x_cust_name', 1, { type: 'text' }),
    {
      id: ids.INV,
      kind: 'record_type',
      key: 'x_invoice',
      rev: 1,
      body: typeBody(storage, 'x_invoice', ids.number),
    } as ConfigObject,
    { id: ids.number, kind: 'field', key: 'x_number', rev: 1, body: inv.number } as ConfigObject,
    {
      id: ids.customer,
      kind: 'field',
      key: 'x_customer',
      rev: 1,
      body: inv.customer,
    } as ConfigObject,
    { id: ids.note, kind: 'field', key: 'x_note', rev: 1, body: inv.note } as ConfigObject,
    { id: ids.memo, kind: 'field', key: 'x_memo', rev: 1, body: inv.memo } as ConfigObject,
    { id: ids.total, kind: 'field', key: 'x_total', rev: 1, body: inv.total } as ConfigObject,
    {
      id: ids.LINE,
      kind: 'record_type',
      key: 'x_invoice_line',
      rev: 1,
      body: typeBody('json', 'x_invoice_line'),
    } as ConfigObject,
    field(ids.invoice, ids.LINE, 'x_invoice', 1, {
      type: 'reference',
      targetTypeId: ids.INV,
      indexed: true,
    }),
    field(ids.qty, ids.LINE, 'x_qty', 2, { type: 'number' }),
    field(ids.price, ids.LINE, 'x_price', 3, { type: 'money' }),
    // Everything on the three types, beside the template's administrator role.
    {
      id: ids.FULL,
      kind: 'role',
      key: 'x_full',
      rev: 1,
      body: {
        name: { en: 'Full' },
        grants: {},
        rules: Object.fromEntries(
          [ids.CUST, ids.INV, ids.LINE].map((t) => [
            t,
            { read: allow, create: allow, update: allow, delete: allow },
          ]),
        ),
      },
    } as ConfigObject,
    // Reads and writes the three types, but never sees a line's price.
    {
      id: ids.CLERK,
      kind: 'role',
      key: 'x_clerk',
      rev: 1,
      body: {
        name: { en: 'Clerk' },
        grants: {},
        rules: {
          [ids.CUST]: { read: allow, create: allow },
          [ids.INV]: { read: allow, create: allow, update: allow },
          [ids.LINE]: {
            read: allow,
            create: allow,
            update: allow,
            delete: allow,
            fields: { [ids.price]: 'hidden' },
          },
        },
      },
    } as ConfigObject,
  ];
}

/** The draft: three computed fields (one per mode), a default, a show-when, a rule, a pattern. */
function formulaOps(storage: Storage, ids: Ids) {
  const inv = invoiceFields(storage, ids);
  return [
    {
      op: 'add',
      object: {
        id: ids.amount,
        kind: 'field',
        key: 'x_amount',
        body: {
          typeId: ids.LINE,
          name: { en: 'x_amount' },
          order: 4,
          type: 'money',
          computed: { formula: 'ROUND(x_qty * x_price, 2)' },
        },
      },
    },
    {
      op: 'update',
      id: ids.total,
      body: { ...inv.total, computed: { formula: 'SUM(x_invoice_line.x_amount)', stored: true } },
    },
    {
      op: 'add',
      object: {
        id: ids.since,
        kind: 'field',
        key: 'x_since',
        body: {
          typeId: ids.CUST,
          name: { en: 'x_since' },
          order: 2,
          type: 'number',
          computed: { formula: 'DAYS(TODAY() - DATE(created_at))' },
        },
      },
    },
    {
      op: 'update',
      id: ids.number,
      body: { ...inv.number, autoNumber: { pattern: 'INV-{YYYY}-{seq:5}' } },
    },
    { op: 'update', id: ids.note, body: { ...inv.note, defaultValue: { formula: '"Thank you"' } } },
    {
      op: 'update',
      id: ids.memo,
      body: { ...inv.memo, showWhen: { formula: 'NOT ISBLANK(x_customer)' } },
    },
    {
      op: 'update',
      id: ids.INV,
      body: {
        ...typeBody(storage, 'x_invoice', ids.number),
        rules: [
          {
            id: ids.RULE,
            // An empty total compares false (docs/FORMULAS.md "Empty values"): a new invoice has
            // none until `formula.recompute` gives it one.
            check: 'ISBLANK(x_total) OR x_total >= MONEY(0, "EUR")',
            message: { en: 'The total may not be negative' },
            fieldId: ids.total,
          },
        ],
      },
    },
  ];
}

beforeAll(() => {
  resetJobs();
  registerServerJobs();
});

afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
}, 120_000);

/** The context of one run of `job` for `event`, as the queue gives it, for a direct call. */
function jobContext(
  ws: Workspace,
  job: string,
  event: { topic: string; payload: Record<string, unknown> } = {
    topic: 'config.published',
    payload: {},
  },
): JobContext {
  const eventId = newId();
  return {
    job,
    tenantId: ws.tenantId,
    attempt: 1,
    lastAttempt: false,
    signal: new AbortController().signal,
    remainingMs: () => 20_000,
    db: ws.db,
    actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
    event: { id: eventId, ...event, createdAt: new Date() } as JobContext['event'],
    idempotencyKey: `${job}:${eventId}`,
    commit: (change) => commitChange(ws.db, change),
  };
}

const outcomes = (ran: RanJob[], job: string) =>
  ran.filter((r) => r.job === job).map((r) => r.outcome);

describe.each(STORAGES)(
  'computed fields, rules and a number pattern end to end, invoices on %s',
  (storage) => {
    const ids = idsOf();
    let ws: Workspace;
    let app: ReturnType<typeof testApp>;
    let admin: Member;
    let clerk: Member;
    const call = <T>(m: Member, path: string, input?: unknown) =>
      answer<T>(app.as(m.session, ws.host).call(path, input));
    const ok = async <T>(m: Member, path: string, input?: unknown): Promise<T> => {
      const res = await call<T>(m, path, input);
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
      return res.data;
    };
    const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const get = (m: Member, typeId: string, id: string) =>
      ok<Row | null>(m, 'records.get', { typeId, id });
    /** The context of one run of `formula.reconcile`, as the queue gives it, for a direct call. */
    const reconcileContext = (): JobContext => jobContext(ws, FORMULA_RECONCILE_JOB);
    const status = async () =>
      (await ok<{ fields: StatusRow[] }>(admin, 'formulas.status', {})).fields;

    // The records: customer C, invoice A with two lines before the draft; B made after the publish.
    let C: Row;
    let A: Row;
    let L1: Row;
    let L2: Row;
    let B: Row;
    let L3: Row;

    beforeAll(async () => {
      ws = await crmWorkspace('standard', provisioned(storage, ids));
      await overrideFeatures(ws.tenantId, { 'records.formulas': true, 'records.history': true });
      app = testApp();
      admin = ws.members.admin;
      clerk = ws.mover;
      const actor = { userId: null, staffId: null, requestId: 'records-formula-flow' };
      await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin, ids.FULL]);
      await setUserRoles(ws.db, actor, clerk.userId, [ids.CLERK]);
      await run();
    }, 180_000);

    it('records made before the formulas exist have none of their values', async () => {
      C = await ok<Row>(admin, 'records.create', {
        typeId: ids.CUST,
        values: { [ids.custName]: 'Acme' },
      });
      A = await ok<Row>(admin, 'records.create', {
        typeId: ids.INV,
        values: { [ids.customer]: C.id },
      });
      L1 = await ok<Row>(admin, 'records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: A.id, [ids.qty]: 2, [ids.price]: eur(1000) },
      });
      L2 = await ok<Row>(admin, 'records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: A.id, [ids.qty]: 1, [ids.price]: eur(550) },
      });
      expect(A.values[ids.number] ?? null).toBeNull();
      expect(A.values[ids.note] ?? null).toBeNull();
      await run();
    }, 120_000);

    it('the draft takes the formula members with records.formulas, and publishing starts the jobs', async () => {
      const { draft } = await ok<{ draft: View }>(admin, 'builder.draftGet');
      const view = await ok<View>(admin, 'builder.draftApply', {
        expectedRev: draft.rev,
        ops: formulaOps(storage, ids),
      });
      expect(view.open).toBe(true);
      // Not yet published: no plan of the draft is sent.
      const before = await ok<{ types: Record<string, TypePlans> }>(admin, 'formulas.plans');
      expect(before.types[ids.LINE]).toBeUndefined();

      await ok(admin, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
      // The reconcile of the publish sets the stored fields filling from the start.
      const ran = await run();
      expect(outcomes(ran, FORMULA_RECONCILE_JOB)).toContain('done');
      expect(outcomes(ran, FORMULA_RECALC_JOB).length).toBeGreaterThan(0);
      expect(new Set(outcomes(ran, FORMULA_RECALC_JOB))).not.toContain('failed');

      const states = await status();
      expect(states.map((s) => [s.fieldId, s.typeId, s.state, s.error]).sort()).toEqual(
        [
          [ids.amount, ids.LINE, 'ready', null],
          [ids.total, ids.INV, 'ready', null],
          [QUOTE_TOTAL, QUOTE, 'ready', null],
          [LINE_AMOUNT, QUOTE_LINE, 'ready', null],
        ].sort(),
      );
      expect(states.find((s) => s.fieldId === ids.amount)).toMatchObject({ done: 2, total: 2 });
      expect(
        (await ok<{ fields: StatusRow[] }>(admin, 'formulas.status', { typeId: ids.INV })).fields,
      ).toEqual([expect.objectContaining({ fieldId: ids.total, state: 'ready' })]);
    }, 180_000);

    it('the existing records got their save, job and numbered values from the jobs', async () => {
      expect((await get(admin, ids.LINE, L1.id))?.values[ids.amount]).toEqual(eur(2000));
      expect((await get(admin, ids.LINE, L2.id))?.values[ids.amount]).toEqual(eur(550));
      const a = (await get(admin, ids.INV, A.id)) as Row;
      expect(a.values[ids.total]).toEqual(eur(2550));
      expect(a.values[ids.number]).toBe(`INV-${year}-00001`);
      // The number fill is an update of the record (one version, T03); the recalculation adds none.
      expect(a.version).toBe(A.version + 1);
      const history = await ok<{ entries: { version: number }[] }>(admin, 'records.history', {
        typeId: ids.INV,
        id: A.id,
      });
      expect(history.entries.map((e) => e.version).sort()).toEqual([1, 2]);
    });

    it('a save computes save values, fills defaults and the next number; the job total follows', async () => {
      B = await ok<Row>(admin, 'records.create', {
        typeId: ids.INV,
        values: { [ids.customer]: C.id, [ids.total]: eur(999_999) },
      });
      expect(B.values[ids.number]).toBe(`INV-${year}-00002`);
      expect(B.values[ids.note]).toBe('Thank you');
      // A sent value of a computed field is dropped; the job gives the total after the save.
      expect(B.values[ids.total] ?? null).toBeNull();
      L3 = await ok<Row>(admin, 'records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: B.id, [ids.qty]: 3, [ids.price]: eur(200), [ids.amount]: eur(1) },
      });
      expect(L3.values[ids.amount]).toEqual(eur(600));
      const ran = await run();
      expect(outcomes(ran, FORMULA_RECOMPUTE_JOB)).toContain('done');
      expect((await get(admin, ids.INV, B.id))?.values[ids.total]).toEqual(eur(600));

      // A change of a source: the line's amount on save, the invoice total by formula.recompute.
      const l1 = await ok<Row>(admin, 'records.update', {
        typeId: ids.LINE,
        id: L1.id,
        expectedVersion: L1.version,
        values: { [ids.qty]: 4 },
      });
      expect(l1.values[ids.amount]).toEqual(eur(4000));
      L1 = l1;
      await run();
      expect((await get(admin, ids.INV, A.id))?.values[ids.total]).toEqual(eur(4550));
      // A moved line leaves one total and joins the other.
      L2 = await ok<Row>(admin, 'records.update', {
        typeId: ids.LINE,
        id: L2.id,
        expectedVersion: L2.version,
        values: { [ids.invoice]: B.id },
      });
      await run();
      expect((await get(admin, ids.INV, A.id))?.values[ids.total]).toEqual(eur(4000));
      expect((await get(admin, ids.INV, B.id))?.values[ids.total]).toEqual(eur(1150));
      const totals = await ok<{ groups: { values: unknown[] }[] }>(admin, 'records.totals', {
        typeId: ids.INV,
        measures: [{ fn: 'sum', field: ids.total }],
      });
      expect(totals.groups[0]?.values[0]).toEqual([eur(5150)]);
      const sorted = await ok<{ rows: Row[] }>(admin, 'records.list', {
        typeId: ids.INV,
        sort: [{ field: ids.total, dir: 'desc' }],
      });
      expect(sorted.rows.map((r) => r.id)).toEqual([A.id, B.id]);
    }, 180_000);

    it('the rule refuses a save while the total is negative, with its rule id', async () => {
      const minus = await ok<Row>(admin, 'records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: A.id, [ids.qty]: 1, [ids.price]: eur(-5000) },
      });
      await run();
      const a = (await get(admin, ids.INV, A.id)) as Row;
      expect(a.values[ids.total]).toEqual(eur(-1000));
      const refused = await call<Failure>(admin, 'records.update', {
        typeId: ids.INV,
        id: A.id,
        expectedVersion: a.version,
        values: { [ids.memo]: 'checked' },
      });
      expect(refused.status, JSON.stringify(refused.data)).toBe(422);
      expect(refused.data.data?.issues).toEqual([
        { path: ids.total, code: 'rule_failed', ruleId: ids.RULE },
      ]);
      await ok(admin, 'records.remove', {
        typeId: ids.LINE,
        id: minus.id,
        expectedVersion: minus.version,
      });
      await run();
      const saved = await ok<Row>(admin, 'records.update', {
        typeId: ids.INV,
        id: A.id,
        expectedVersion: a.version,
        values: { [ids.memo]: 'checked' },
      });
      expect(saved.values[ids.total]).toEqual(eur(4000));
      expect(saved.values[ids.memo]).toBe('checked');
      A = saved;
      await run();
    }, 180_000);

    it('a changed formula: the values are recalculated, the job total is stale until then', async () => {
      const { draft } = await ok<{ draft: View }>(admin, 'builder.draftGet');
      const view = await ok<View>(admin, 'builder.draftApply', {
        expectedRev: draft.rev,
        ops: [
          {
            op: 'update',
            id: ids.amount,
            body: {
              typeId: ids.LINE,
              name: { en: 'x_amount' },
              order: 4,
              type: 'money',
              computed: { formula: 'ROUND(x_qty * x_price * 2, 2)' },
            },
          },
        ],
      });
      await ok(admin, 'builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
      // The reconcile of the publish, before any recalculation: the amount and the total over it
      // are filling (the total's hash covers the amount's).
      await reconcileFormulas(reconcileContext());
      expect((await status()).map((s) => [s.fieldId, s.state]).sort()).toEqual(
        [
          [ids.amount, 'filling'],
          [ids.total, 'filling'],
          [QUOTE_TOTAL, 'ready'],
          [LINE_AMOUNT, 'ready'],
        ].sort(),
      );
      // A `save` field being recalculated is computed when read; filters, sorts and totals on it
      // wait for the recalculation.
      expect((await get(admin, ids.LINE, L1.id))?.values[ids.amount]).toEqual(eur(8000));
      const notReady = await call<Failure>(admin, 'records.list', {
        typeId: ids.LINE,
        sort: [{ field: ids.amount, dir: 'asc' }],
      });
      expect(notReady.status, JSON.stringify(notReady.data)).toBe(422);
      expect(notReady.data.data?.issues?.map((i) => i.code)).toEqual(['field_not_ready']);
      // The `job` total keeps its stored value, which records.computed calls stale.
      const stale = await ok<Record<string, Record<string, unknown>>>(admin, 'records.computed', {
        typeId: ids.INV,
        ids: [A.id],
      });
      expect(stale).toEqual({
        [A.id]: { [ids.total]: { value: eur(4000), partial: false, stale: true } },
      });

      // A line saved meanwhile gets its amount from the new formula; the total it changes waits
      // for the amounts' recalculation and is not refused on the way (T07DS12a repair: the
      // recompute leaves a waiting `job` field to its recalculation instead of failing).
      const l3 = await ok<Row>(admin, 'records.update', {
        typeId: ids.LINE,
        id: L3.id,
        expectedVersion: L3.version,
        values: { [ids.qty]: 5 },
      });
      expect(l3.values[ids.amount]).toEqual(eur(2000));
      L3 = l3;

      const ran = await run();
      expect(outcomes(ran, FORMULA_RECALC_JOB)).not.toContain('failed');
      expect(outcomes(ran, FORMULA_RECALC_JOB).at(-1)).toBe('done');
      expect(outcomes(ran, FORMULA_RECOMPUTE_JOB)).toContain('done');
      expect(outcomes(ran, FORMULA_RECOMPUTE_JOB)).not.toContain('failed');
      expect((await status()).map((s) => [s.fieldId, s.state, s.error]).sort()).toEqual(
        [
          [ids.amount, 'ready', null],
          [ids.total, 'ready', null],
          [QUOTE_TOTAL, 'ready', null],
          [LINE_AMOUNT, 'ready', null],
        ].sort(),
      );
      expect((await get(admin, ids.LINE, L1.id))?.values[ids.amount]).toEqual(eur(8000));
      expect((await get(admin, ids.INV, A.id))?.values[ids.total]).toEqual(eur(8000));
      expect((await get(admin, ids.INV, B.id))?.values[ids.total]).toEqual(eur(3100));
      // Not an edit: the recalculation raised no version.
      expect((await get(admin, ids.INV, A.id))?.version).toBe(A.version);
      expect((await get(admin, ids.LINE, L1.id))?.version).toBe(L1.version);
      const sorted = await ok<{ rows: Row[] }>(admin, 'records.list', {
        typeId: ids.LINE,
        sort: [{ field: ids.amount, dir: 'desc' }],
      });
      expect(sorted.rows.map((r) => r.values[ids.amount])).toEqual([
        eur(8000),
        eur(2000),
        eur(1100),
      ]);
    }, 180_000);

    it('records.computed answers the read field; a ready job field is not stale', async () => {
      const customers = await ok<Record<string, Record<string, unknown>>>(
        admin,
        'records.computed',
        {
          typeId: ids.CUST,
          ids: [C.id],
        },
      );
      expect(customers).toEqual({ [C.id]: { [ids.since]: { value: 0, partial: false } } });
      const invoices = await ok<Record<string, Record<string, unknown>>>(
        admin,
        'records.computed',
        {
          typeId: ids.INV,
          ids: [A.id, B.id],
        },
      );
      expect(invoices).toEqual({ [A.id]: {}, [B.id]: {} });
    });

    it('formulas.plans names every published plan with its mode, never a formula text', async () => {
      const { types } = await ok<{ types: Record<string, TypePlans> }>(admin, 'formulas.plans');
      const line = types[ids.LINE] as TypePlans;
      const inv = types[ids.INV] as TypePlans;
      const cust = types[ids.CUST] as TypePlans;
      expect(
        Object.fromEntries(Object.entries(line.computed).map(([k, v]) => [k, v.mode])),
      ).toEqual({
        [ids.amount]: 'save',
      });
      expect(Object.fromEntries(Object.entries(inv.computed).map(([k, v]) => [k, v.mode]))).toEqual(
        {
          [ids.total]: 'job',
        },
      );
      expect(
        Object.fromEntries(Object.entries(cust.computed).map(([k, v]) => [k, v.mode])),
      ).toEqual({
        [ids.since]: 'read',
      });
      expect(Object.keys(inv.defaults)).toEqual([ids.note]);
      expect(Object.keys(inv.showWhen)).toEqual([ids.memo]);
      expect(inv.rules.map((r) => [r.id, r.plan !== null, r.fieldId, r.message])).toEqual([
        [ids.RULE, true, ids.total, { en: 'The total may not be negative' }],
      ]);
      expect(JSON.stringify(types)).not.toContain('x_qty * x_price');
    });

    it('a role that may not see the price sees neither the amount nor the total, anywhere', async () => {
      const line = (await get(clerk, ids.LINE, L1.id)) as Row;
      expect(Object.keys(line.values).sort()).toEqual([ids.invoice, ids.qty].sort());
      const inv = (await get(clerk, ids.INV, A.id)) as Row;
      expect(inv.values[ids.number]).toBe(`INV-${year}-00001`);
      expect(ids.total in inv.values).toBe(false);
      const listed = await ok<{ rows: Row[] }>(clerk, 'records.list', { typeId: ids.INV });
      expect(listed.rows).toHaveLength(2);
      for (const r of listed.rows) expect(ids.total in r.values).toBe(false);
      const lines = await ok<{ rows: Row[] }>(clerk, 'records.list', { typeId: ids.LINE });
      for (const r of lines.rows) {
        expect(ids.amount in r.values).toBe(false);
        expect(ids.price in r.values).toBe(false);
      }
      // Not a field for a filter, a sort or a total either.
      for (const [path, input] of [
        ['records.list', { typeId: ids.INV, sort: [{ field: ids.total, dir: 'asc' }] }],
        ['records.totals', { typeId: ids.INV, measures: [{ fn: 'sum', field: ids.total }] }],
        [
          'records.list',
          {
            typeId: ids.LINE,
            filter: { v: 1, root: { op: 'gt', left: { field: ids.amount }, right: { value: 0 } } },
          },
        ],
      ] as const) {
        const res = await call<Failure>(clerk, path, input);
        expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(422);
        expect(res.data.data?.issues?.map((i) => i.code)).toEqual(['unknown_field']);
      }
      // Not answered by records.computed, even when asked for.
      const computed = await ok<Record<string, Record<string, unknown>>>(
        clerk,
        'records.computed',
        {
          typeId: ids.INV,
          ids: [A.id],
          fieldIds: [ids.total],
        },
      );
      expect(JSON.stringify(computed)).not.toContain(ids.total);
      // The read field over a system field stays visible to the clerk.
      const since = await ok<Record<string, Record<string, unknown>>>(clerk, 'records.computed', {
        typeId: ids.CUST,
        ids: [C.id],
      });
      expect(since[C.id]?.[ids.since]).toEqual({ value: 0, partial: false });
      // No plan reads it; the rule over it keeps its message without its plan or field.
      const { types } = await ok<{ types: Record<string, TypePlans> }>(clerk, 'formulas.plans');
      expect(Object.keys(types[ids.LINE]?.computed ?? {})).toEqual([]);
      expect(Object.keys(types[ids.INV]?.computed ?? {})).toEqual([]);
      expect(types[ids.INV]?.rules).toEqual([
        { id: ids.RULE, plan: null, message: { en: 'The total may not be negative' } },
      ]);
      const text = JSON.stringify(types);
      expect(text).not.toContain(ids.amount);
      expect(text).not.toContain(ids.total);
      expect(text).not.toContain(ids.price);
      // A save of the clerk still computes the hidden values, and answers without them: the
      // amount from the hidden price, and the total over it by formula.recompute.
      const changed = await ok<Row>(clerk, 'records.update', {
        typeId: ids.LINE,
        id: L1.id,
        expectedVersion: L1.version,
        values: { [ids.qty]: 5 },
      });
      expect(Object.keys(changed.values).sort()).toEqual([ids.invoice, ids.qty].sort());
      await run();
      expect((await get(admin, ids.LINE, L1.id))?.values).toMatchObject({
        [ids.qty]: 5,
        [ids.price]: eur(1000),
        [ids.amount]: eur(10000),
      });
      expect((await get(admin, ids.INV, A.id))?.values[ids.total]).toEqual(eur(10000));
      expect(ids.total in ((await get(clerk, ids.INV, A.id)) as Row).values).toBe(false);
      const made = await ok<Row>(clerk, 'records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: B.id, [ids.qty]: 1, [ids.amount]: eur(123) },
      });
      expect(ids.amount in made.values).toBe(false);
      await run();
      expect((await get(admin, ids.LINE, made.id))?.values[ids.amount] ?? null).toBeNull();
      expect((await get(admin, ids.INV, B.id))?.values[ids.total]).toEqual(eur(3100));
    }, 120_000);
  },
);

// T07DS12a review: `notWaiting` decides which `job` fields wait as the recalculation does, over
// every `filling` `job` field of the type, not only over the fields the recompute stage names. A
// `job` field that reads another `job` field of its own type that is `filling` but computable is
// computed with it in the same slice of the recalculation, so it does not wait: a recompute
// caused by that field's new values (`formula.values.changed`, stage fields: only the reader) must
// compute it, or a record the recalculation has already passed keeps its old value.
describe.each(STORAGES)(
  'a job field over a filling job field of its own type is recomputed, invoices on %s',
  (storage) => {
    const ids = { ...idsOf(), grand: newId() };
    let ws: Workspace;
    let app: ReturnType<typeof testApp>;
    let admin: Member;
    const ok = async <T>(path: string, input?: unknown): Promise<T> => {
      const res = await answer<T>(app.as(admin.session, ws.host).call(path, input));
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
      return res.data;
    };
    const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const inv = () => invoiceFields(storage, ids);
    const publish = async (total: string, grand: string) => {
      const { draft } = await ok<{ draft: View }>('builder.draftGet');
      const exists = await ok<{ types: Record<string, TypePlans> }>('formulas.plans');
      const grandBody = {
        typeId: ids.INV,
        name: { en: 'x_grand' },
        order: 6,
        type: 'money',
        computed: { formula: grand, stored: true },
      };
      const view = await ok<View>('builder.draftApply', {
        expectedRev: draft.rev,
        ops: [
          {
            op: 'update',
            id: ids.total,
            body: { ...inv().total, computed: { formula: total, stored: true } },
          },
          ids.grand in (exists.types[ids.INV]?.computed ?? {})
            ? { op: 'update', id: ids.grand, body: grandBody }
            : {
                op: 'add',
                object: { id: ids.grand, kind: 'field', key: 'x_grand', body: grandBody },
              },
        ],
      });
      await ok('builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
    };
    const values = async (id: string) =>
      (await ok<Row>('records.get', { typeId: ids.INV, id })).values;

    beforeAll(async () => {
      ws = await crmWorkspace('standard', provisioned(storage, ids));
      await overrideFeatures(ws.tenantId, { 'records.formulas': true });
      app = testApp();
      admin = ws.members.admin;
      const actor = { userId: null, staffId: null, requestId: 'records-formula-flow-chain' };
      await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin, ids.FULL]);
      await run();
    }, 180_000);

    it('computes the reader in a values recompute while both are filling', async () => {
      const A = await ok<Row>('records.create', { typeId: ids.INV, values: {} });
      await ok<Row>('records.create', {
        typeId: ids.LINE,
        values: { [ids.invoice]: A.id, [ids.qty]: 1, [ids.price]: eur(1000) },
      });
      await publish('SUM(x_invoice_line.x_price)', 'x_total + SUM(x_invoice_line.x_price)');
      await run();
      expect(await values(A.id)).toMatchObject({ [ids.total]: eur(1000), [ids.grand]: eur(2000) });

      // Both formulas change: both fields are `filling` from the start, and both can be computed
      // (the price is a plain field).
      await publish(
        'ROUND(SUM(x_invoice_line.x_price) * 2, 2)',
        'x_total + ROUND(SUM(x_invoice_line.x_price) * 3, 2)',
      );
      await reconcileFormulas(jobContext(ws, FORMULA_RECONCILE_JOB));
      // The total's values changed for A: the recompute of its own type's readers.
      await recomputeFormulas(
        jobContext(ws, FORMULA_RECOMPUTE_JOB, {
          topic: FORMULA_VALUES_CHANGED,
          payload: { typeId: ids.INV, ids: [A.id] },
        }),
      );
      // The grand total is computed with the new formula from the stored total (not waiting).
      expect(await values(A.id)).toMatchObject({ [ids.total]: eur(1000), [ids.grand]: eur(4000) });

      const ran = await run();
      expect(outcomes(ran, FORMULA_RECALC_JOB)).not.toContain('failed');
      expect(await values(A.id)).toMatchObject({ [ids.total]: eur(2000), [ids.grand]: eur(5000) });
    }, 180_000);
  },
);

// Track TUI05 (step TUI05S11): the browser suite only sees a small list become ready
// (e2e/a11y/formulas.spec.ts); that a changed formula reaches every record is proven here.
describe('many records', () => {
  const COUNT = 3_000;
  const ids = { TYPE: newId(), qty: newId(), rate: newId(), total: newId(), fee: newId() };

  it('QU05.37: 3,000 records are recalculated after a formula changed, and each one is right', async () => {
    const allow = { allow: true };
    const FULL = newId();
    const ws = await crmWorkspace('standard', [
      {
        id: ids.TYPE,
        kind: 'record_type',
        key: 'x_item',
        rev: 1,
        body: typeBody('json', 'x_item'),
      } as ConfigObject,
      field(ids.qty, ids.TYPE, 'x_qty', 1, { type: 'number' }),
      field(ids.rate, ids.TYPE, 'x_rate', 2, { type: 'number' }),
      {
        id: FULL,
        kind: 'role',
        key: 'x_full',
        rev: 1,
        body: {
          name: { en: 'Full' },
          grants: {},
          rules: { [ids.TYPE]: { read: allow, create: allow, update: allow, delete: allow } },
        },
      } as ConfigObject,
    ]);
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    const { admin } = ws.members;
    const actor = { userId: null, staffId: null, requestId: 'records-formula-flow-many' };
    await setUserRoles(ws.db, actor, admin.userId, [ROLE_IDS.admin, FULL]);
    const app = testApp();
    const ok = async <T>(path: string, input?: unknown): Promise<T> => {
      const res = await answer<T>(app.as(admin.session, ws.host).call(path, input));
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
      return res.data;
    };
    const run = async () => {
      const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
      expect(outcomes(ran, FORMULA_RECALC_JOB)).not.toContain('failed');
      return outcomes(ran, FORMULA_RECALC_JOB).length;
    };

    // Written by one statement: no value of a calculated field, as records from before it.
    const inserted = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = await c.query(
        `insert into ${testRecordTable()} (tenant_id, id, type_id, data)
         select $1::uuid, r.id, $2::uuid, jsonb_build_object($3::text, r.n, $4::text, r.n % 7)
           from unnest($5::uuid[]) with ordinality as r(id, n)
         returning id`,
        [ws.tenantId, ids.TYPE, ids.qty, ids.rate, Array.from({ length: COUNT }, () => newId())],
      );
      await c.query('commit');
      return rows.length;
    });
    expect(inserted).toBe(COUNT);

    /** Publishes the formula of the total; the fee reads the total. */
    const publish = async (op: 'add' | 'update', formula: string) => {
      const { draft } = await ok<{ draft: View }>('builder.draftGet');
      const computed = (id: string, key: string, order: number, text: string) => {
        const { rev: _rev, ...object } = field(id, ids.TYPE, key, order, {
          type: 'number',
          computed: { formula: text },
        }) as ConfigObject & { body: unknown };
        return op === 'add' ? { op, object } : { op, id, body: object.body };
      };
      const view = await ok<View>('builder.draftApply', {
        expectedRev: draft.rev,
        ops: [
          computed(ids.total, 'x_total', 3, formula),
          ...(op === 'add' ? [computed(ids.fee, 'x_fee', 4, 'x_total + 1')] : []),
        ],
      });
      await ok('builder.publish', { baseVersion: view.baseVersion, expectedRev: view.rev });
    };
    const states = async () =>
      (await ok<{ fields: StatusRow[] }>('formulas.status', { typeId: ids.TYPE })).fields.map(
        ({ state, done, total, error }) => ({ state, done, total, error }),
      );
    const ready = { state: 'ready', done: COUNT, total: COUNT, error: null };

    await publish('add', 'x_qty * x_rate');
    await run();
    expect(await states()).toEqual([ready, ready]);

    // Only the total's formula changes; the fee over it has to follow.
    await publish('update', 'x_qty * x_rate - 2 * x_qty');
    expect(await run()).toBeGreaterThan(1);
    expect(await states()).toEqual([ready, ready]);

    // The stored values themselves, not what a read works out.
    const stored = await withConn('migrator', 'tenant', async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      const rows = (await c.query(
        `select (data->>$3)::int as n, (data->>$4)::float8 as total, (data->>$5)::float8 as fee
           from ${testRecordTable()} where tenant_id = $1::uuid and type_id = $2::uuid order by 1`,
        [ws.tenantId, ids.TYPE, ids.qty, ids.total, ids.fee],
      )) as { n: number; total: number; fee: number }[];
      await c.query('commit');
      return rows;
    });
    const right = (n: number) => n * (n % 7) - 2 * n;
    expect(stored).toEqual(
      Array.from({ length: COUNT }, (_, i) => i + 1).map((n) => ({
        n,
        total: right(n),
        fee: right(n) + 1,
      })),
    );

    const sorted = await ok<{ rows: Row[] }>('records.list', {
      typeId: ids.TYPE,
      sort: [{ field: ids.fee, dir: 'desc' }],
      limit: 200,
    });
    const highest = stored.map((r) => r.fee).sort((a, b) => b - a);
    expect(sorted.rows.map((r) => r.values[ids.fee])).toEqual(highest.slice(0, 200));
  }, 120_000);
});
