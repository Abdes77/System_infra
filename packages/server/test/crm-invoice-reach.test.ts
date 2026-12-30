// The reach of the CRM template's invoice, invoice line, tax row and product (step T15IS14): every
// place a person or a program reads them without a screen of invoicing keeps the money of the four
// types from the `viewer`, and no writer of `sales` changes a posted invoice. The rules themselves
// are judged on the store in `crm-template.test.ts`; here the published template is asked through
// the API: `records.*` with history, search and CSV, the tools of the AI chat, an API key, a
// webhook of the role. `finance` is the control that the money is there to leak.
import { effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { ensureDefaultEntity } from '@erp/records/entities';
import { insertSystemRows, type SystemCtx, writeSystemColumns } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type AskModelInput, setMockFixtures } from '../src/adapters/model.ts';
import { registerServerJobs } from '../src/index.ts';
import { testApp } from '../src/testing.ts';
import { webhookData } from '../src/webhooks/payload.ts';
import { principalOf } from '../src/workflows/principal.ts';
import { keyFor, v1 } from './api-keys/support.ts';
import { overrideFeatures } from './permissions/support.ts';
import {
  answer,
  COMPANY,
  crmWorkspace,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from './procedures/support.ts';

// Every model turn goes through this spy, so the test reads the tool results the model was given.
const seen = vi.hoisted((): AskModelInput[] => []);
vi.mock('../src/adapters/model.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/adapters/model.ts')>();
  return {
    ...real,
    askModel: vi.fn((input: AskModelInput) => {
      seen.push({ ...input, messages: structuredClone(input.messages) });
      return real.askModel(input);
    }),
  };
});

const KEYS = ['invoice', 'invoice_line', 'invoice_tax', 'product'] as const;
type Key = (typeof KEYS)[number];
const typeIdOf = (key: Key) => objectOf('record_type', key).id;
const f = (key: Key, field: string) => objectOf('field', field, typeIdOf(key)).id;
const FINANCE = objectOf('role', 'finance').id;
const MONEY: Record<Key, string[]> = {
  invoice: [
    'net_total',
    'tax_total',
    'total',
    'net_total_base',
    'tax_total_base',
    'total_base',
    'paid_amount',
    'credited_amount',
    'open_amount',
  ],
  invoice_line: ['unit_price', 'net_amount', 'net_base'],
  invoice_tax: ['taxable', 'tax', 'taxable_base', 'tax_base'],
  product: ['unit_price'],
};

/** Every amount written here is one of these two, in minor units; no other value holds them. */
const NET = 4321098;
const CHANGED = 7654321;
const MONEY_TEXTS = ['4321098', '43210.98', '43,210.98', '7654321', '76543.21', '76,543.21'];
const leaks = (value: unknown) => MONEY_TEXTS.filter((t) => JSON.stringify(value).includes(t));
const eur = (amount: number) => ({ amount, currency: 'EUR' });
const PRODUCT = 'Zirconreach hour';
const NOTE = 'Zirconreach invoice';

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}

const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
let ws: Workspace;
let finance: Member;
let ids: Record<Key, string>;
const as = (m: Member) => app.as(m.session, ws.host);
const ok = async <T>(m: Member, procedure: string, input: unknown): Promise<T> => {
  const res = await answer<T>(as(m).call(procedure, input));
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};

beforeAll(async () => {
  delete process.env.ANTHROPIC_API_KEY;
  resetJobs();
  registerServerJobs();
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, {
    'records.csv': true,
    'records.search': true,
    'records.history': true,
    'ai.chat': true,
    'api.keys': true,
  });
  const actor = { userId: ws.members.admin.userId, staffId: null, requestId: 'invoice-reach' };
  await setUserRoles(ws.db, actor, ws.mover.userId, [FINANCE]);
  finance = ws.mover;

  const { admin, sales } = ws.members;
  const entity = await ensureDefaultEntity(ws.db, actor, {
    name: 'Harbour AB',
    baseCurrency: 'EUR',
  });
  const create = (m: Member, key: Key, values: Record<string, unknown>) =>
    ok<Row>(m, 'records.create', { typeId: typeIdOf(key), values });
  const company = await ok<Row>(admin, 'records.create', {
    typeId: COMPANY,
    values: { [objectOf('field', 'name', COMPANY).id]: 'Harbour Trading Ltd' },
  });
  const product = await create(admin, 'product', {
    [f('product', 'name')]: PRODUCT,
    [f('product', 'unit_price')]: eur(NET),
  });
  // `sales` writes the draft, as the role is meant to; `invoicing.core` is off all along.
  const invoice = await create(sales, 'invoice', {
    [f('invoice', 'legal_entity')]: entity.id,
    [f('invoice', 'customer')]: company.id,
    [f('invoice', 'note')]: NOTE,
  });
  const line = await create(sales, 'invoice_line', {
    [f('invoice_line', 'invoice')]: invoice.id,
    [f('invoice_line', 'description')]: PRODUCT,
    [f('invoice_line', 'product')]: product.id,
    [f('invoice_line', 'quantity')]: 1,
    [f('invoice_line', 'unit_price')]: eur(CHANGED),
  });
  await ok(sales, 'records.update', {
    typeId: typeIdOf('invoice_line'),
    id: line.id,
    expectedVersion: line.version,
    values: { [f('invoice_line', 'unit_price')]: eur(NET) },
  });

  // Prices and posts it with the system's own writes, so the history holds the amounts as well.
  const schema = toSchemaView(effectiveConfig(await loadConfigInput(ws.tenantId)));
  const amounts = (key: Key, fields: readonly string[], amount: number) =>
    Object.fromEntries(fields.map((field) => [f(key, field), eur(amount)]));
  const system = <T>(work: (c: SystemCtx) => Promise<T>): Promise<T> =>
    commitChange(ws.db, {
      actor,
      action: 'test.system',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: (tx) => work({ tx, schema, actor }),
      audit: () => ({}),
      events: () => [{ topic: 'test.system', payload: {} }],
    });
  const tax = await system(async (c) => {
    const [taxRow] = await insertSystemRows(c, typeIdOf('invoice_tax'), [
      {
        values: {
          [f('invoice_tax', 'invoice')]: invoice.id,
          [f('invoice_tax', 'tax_code')]: 'S',
          ...amounts('invoice_tax', MONEY.invoice_tax, NET),
        },
      },
    ]);
    await writeSystemColumns(
      c,
      typeIdOf('invoice_line'),
      line.id,
      amounts('invoice_line', ['net_amount', 'net_base'], NET),
    );
    await writeSystemColumns(
      c,
      typeIdOf('invoice'),
      invoice.id,
      amounts('invoice', MONEY.invoice, CHANGED),
    );
    return taxRow as string;
  });
  await system((c) =>
    writeSystemColumns(c, typeIdOf('invoice'), invoice.id, {
      ...amounts('invoice', MONEY.invoice, NET),
      [f('invoice', 'status')]: 'posted',
      [f('invoice', 'number')]: 'INV-2026-000001',
      [f('invoice', 'posted_at')]: '2026-03-15T10:00:00.000Z',
      [f('invoice', 'posted_by')]: actor.userId,
    }),
  );
  ids = { invoice: invoice.id, invoice_line: line.id, invoice_tax: tax, product: product.id };
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });

  setMockFixtures([
    {
      match: 'invoice money',
      steps: [
        { toolCalls: [{ name: 'describe_schema', input: {} }] },
        // At most four calls in one step (`MAX_CALLS_PER_STEP`).
        {
          toolCalls: KEYS.map((key) => ({
            name: 'list_records',
            input: { typeId: typeIdOf(key) },
          })),
        },
        {
          toolCalls: KEYS.map((key) => ({
            name: 'totals',
            input: {
              typeId: typeIdOf(key),
              measures: [{ fn: 'sum', field: f(key, MONEY[key][0] as string) }],
            },
          })),
        },
        { text: 'Invoices: {{last}}' },
      ],
    },
  ]);
}, 120_000);

afterAll(async () => {
  setMockFixtures([]);
  await closeJobsHarness();
  resetJobs();
});

describe('the money of invoices as the viewer reaches it', () => {
  it.each(KEYS)('records.get, list, history and CSV of %s give none', async (key) => {
    const at = { typeId: typeIdOf(key), id: ids[key] };
    const hidden = MONEY[key].map((field) => f(key, field));
    const reads = async (m: Member) => ({
      get: await ok<Row>(m, 'records.get', at),
      list: await ok<{ rows: Row[] }>(m, 'records.list', { typeId: at.typeId }),
      history: await ok<{ entries: { action: string }[] }>(m, 'records.history', at),
      csv: await ok<{ csv: string }>(m, 'records.exportCsv', { typeId: at.typeId }),
    });
    // The control: each of the four places does hold the amounts.
    for (const [place, data] of Object.entries(await reads(finance))) {
      expect(leaks(data).length, `finance ${place}`).toBeGreaterThan(0);
    }
    const got = await reads(ws.members.viewer);
    expect(got.get.id).toBe(at.id);
    expect(got.list.rows.map((r) => r.id)).toContain(at.id);
    expect(got.history.entries.map((e) => e.action)).toContain('create');
    for (const [place, data] of Object.entries(got)) {
      expect(leaks(data), `viewer ${place}`).toEqual([]);
      for (const id of hidden) expect(JSON.stringify(data), place).not.toContain(id);
    }
    const header = got.csv.csv.split('\r\n')[0]?.split(',') ?? [];
    expect(header).toContain('id');
    const columns = MONEY[key].flatMap((field) => [field, `${field}_currency`]);
    expect(header.filter((column) => columns.includes(column))).toEqual([]);
  });

  it.each(KEYS)(
    'a filter, a sort, a group or a sum over the money of %s is refused',
    async (key) => {
      const typeId = typeIdOf(key);
      for (const name of MONEY[key]) {
        const field = f(key, name);
        const right = { value: eur(1) };
        const filter = { v: 1, root: { op: 'gt', left: { field }, right } };
        const known = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field } } } };
        const count = [{ fn: 'count' }];
        const asked: [string, Record<string, unknown>][] = [
          ['records.list', { typeId, filter }],
          ['records.list', { typeId, filter: known }],
          ['records.list', { typeId, sort: [{ field, dir: 'desc' }] }],
          ['records.totals', { typeId, filter, measures: count }],
          ['records.totals', { typeId, groupBy: { field }, measures: count }],
          ['records.totals', { typeId, measures: [{ fn: 'sum', field }] }],
          ['records.totals', { typeId, measures: [{ fn: 'avg', field }] }],
          ['records.exportCsv', { typeId, filter }],
          ['records.exportCsv', { typeId, sort: [{ field, dir: 'asc' }] }],
        ];
        for (const [procedure, input] of asked) {
          const at = `${procedure} ${name} ${JSON.stringify(input)}`;
          const res = await answer(as(ws.members.viewer).call(procedure, input));
          expect(res.status, at).toBe(422);
          expect(JSON.stringify(res.data), at).toContain('unknown_field');
          expect(leaks(res.data), at).toEqual([]);
        }
      }
    },
  );

  it('search finds the records by their text, never by an amount, and shows none', async () => {
    const find = (m: Member, query: string) =>
      ok<{ rows: Row[] }>(m, 'records.search', { query }).then((r) => r.rows);
    const expected = [ids.invoice, ids.invoice_line, ids.product].sort();
    const found = await find(ws.members.viewer, 'zirconreach');
    expect(found.map((r) => r.id).sort()).toEqual(expected);
    expect(leaks(found)).toEqual([]);
    expect(leaks(await find(finance, 'zirconreach')).length).toBeGreaterThan(0);
    for (const text of ['4321098', '43210', '7654321']) {
      expect(await find(ws.members.viewer, text), text).toEqual([]);
    }
  });

  it("the AI chat's tools give none, and refuse a sum", async () => {
    const ask = async (m: Member) => {
      const { answer: text } = await ok<{ answer: string }>(m, 'ai.ask', {
        messages: [{ role: 'user', content: 'invoice money please' }],
      });
      const messages = seen.at(-1)?.messages ?? [];
      return { text, results: messages.flatMap((x) => (x.role === 'tool' ? x.results : [])) };
    };
    const control = await ask(finance);
    expect(control.results.every((r) => !r.isError)).toBe(true);
    expect(leaks(control).length).toBeGreaterThan(0);

    const got = await ask(ws.members.viewer);
    expect(got.results.length).toBe(1 + 2 * KEYS.length);
    // The schema and the lists answer; every sum over a hidden field is an error of the tool.
    expect(got.results.map((r) => r.isError === true)).toEqual([
      ...Array(1 + KEYS.length).fill(false),
      ...Array(KEYS.length).fill(true),
    ]);
    expect(leaks(got)).toEqual([]);
    const answers = JSON.stringify(got.results.slice(0, 1 + KEYS.length));
    expect(answers).toContain(PRODUCT);
    for (const key of KEYS) {
      for (const field of MONEY[key]) expect(answers, field).not.toContain(f(key, field));
    }
  });

  it('an API key and a webhook of the role give none', async () => {
    const { key: viewerKey } = await keyFor(ws, ROLE_IDS.viewer);
    const { key: financeKey } = await keyFor(ws, FINANCE);
    for (const key of KEYS) {
      const typeId = typeIdOf(key);
      const at = { typeId, id: ids[key] };
      const field = f(key, MONEY[key][0] as string);
      for (const [path, input] of [
        ['records/get', at],
        ['records/list', { typeId }],
      ] as const) {
        const control = await v1(app, ws.host, financeKey, path, input);
        expect(control.status, `${path} ${key}`).toBe(200);
        expect(leaks(control.body).length, `${path} ${key}`).toBeGreaterThan(0);
        const got = await v1(app, ws.host, viewerKey, path, input);
        expect(got.status, `${path} ${key}`).toBe(200);
        expect(JSON.stringify(got.body)).toContain(at.id);
        expect(leaks(got.body), `${path} ${key}`).toEqual([]);
      }
      const sorted = { typeId, sort: [{ field, dir: 'desc' }] };
      expect((await v1(app, ws.host, viewerKey, 'records/list', sorted)).status, key).toBe(422);

      const eventId = newId();
      const payload = async (roleId: string) => {
        const role = { kind: 'role', userId: null, roleId } as const;
        return webhookData(
          ws.db,
          { endpointId: newId(), eventId, topic: 'record.updated', typeId, recordId: at.id },
          new Date().toISOString(),
          { id: eventId, topic: 'record.updated', payload: at },
          await principalOf(ws.db, role, 'invoice-reach'),
        );
      };
      expect(leaks(await payload(FINANCE)).length, key).toBeGreaterThan(0);
      const sent = await payload(ROLE_IDS.viewer);
      expect(sent, key).toMatchObject({ id: at.id });
      expect(leaks(sent), key).toEqual([]);
    }
  });
});

describe('a posted invoice as sales reaches it', () => {
  it('no write of the API, of a CSV or of an API key changes it, its line or its tax row', async () => {
    const { sales } = ws.members;
    const { key: salesKey } = await keyFor(ws, ROLE_IDS.sales);
    const state = async () =>
      Promise.all(
        (['invoice', 'invoice_line', 'invoice_tax'] as const).map((key) =>
          ok<Row>(finance, 'records.get', { typeId: typeIdOf(key), id: ids[key] }),
        ),
      );
    const before = await state();
    const [invoice, line, tax] = before as [Row, Row, Row];
    const text = {
      invoice: { [f('invoice', 'note')]: 'changed' },
      invoice_line: { [f('invoice_line', 'description')]: 'changed' },
      invoice_tax: { [f('invoice_tax', 'tax_code')]: 'Z' },
    };
    for (const [key, row, refusal] of [
      ['invoice', invoice, 'FORBIDDEN'],
      ['invoice_line', line, 'document_posted'],
      ['invoice_tax', tax, 'FORBIDDEN'],
    ] as const) {
      const at = { typeId: typeIdOf(key), id: row.id, expectedVersion: row.version };
      for (const [name, input] of [
        ['update', { ...at, values: text[key] }],
        ['remove', at],
      ] as const) {
        const api = await answer(as(sales).call(`records.${name}`, input));
        expect(api.status, `${name} ${key}`).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(api.data), `${name} ${key}`).toContain(refusal);
        const byKey = await v1(app, ws.host, salesKey, `records/${name}`, input);
        expect(byKey.status, `key ${name} ${key}`).toBeGreaterThanOrEqual(400);
        expect(JSON.stringify(byKey.body), `key ${name} ${key}`).toContain(refusal);
      }
    }
    const upsert = async (key: 'invoice' | 'invoice_line', column: string, id: string) =>
      ok<{ updated: number; failed: number }>(sales, 'records.importCsv', {
        typeId: typeIdOf(key),
        mode: 'upsert',
        dryRun: false,
        csv: `id,${column}\r\n${id},changed\r\n`,
      });
    for (const report of [
      await upsert('invoice', 'note', invoice.id),
      await upsert('invoice_line', 'description', line.id),
    ]) {
      expect(report).toMatchObject({ updated: 0, failed: 1 });
    }
    expect(await state()).toEqual(before);
  });

  it('a sent status, number or payment is left out of a draft of sales: no way to post or pay', async () => {
    const { sales } = ws.members;
    const typeId = typeIdOf('invoice');
    const posted = {
      [f('invoice', 'status')]: 'posted',
      [f('invoice', 'number')]: 'INV-2026-999999',
      [f('invoice', 'payment_state')]: 'paid',
      [f('invoice', 'paid_amount')]: eur(NET),
    };
    const source = await ok<Row>(sales, 'records.get', { typeId, id: ids.invoice });
    const made = await ok<Row>(sales, 'records.create', {
      typeId,
      values: {
        [f('invoice', 'legal_entity')]: source.values[f('invoice', 'legal_entity')],
        ...posted,
      },
    });
    const { version: expectedVersion } = made;
    const note = { [f('invoice', 'note')]: 'still a draft' };
    const saved = await ok<Row>(sales, 'records.update', {
      typeId,
      id: made.id,
      expectedVersion,
      values: { ...posted, ...note },
    });
    for (const row of [made, saved]) {
      expect(row.values[f('invoice', 'status')]).toBe('draft');
      expect(row.values[f('invoice', 'number')] ?? null).toBeNull();
      expect(row.values[f('invoice', 'payment_state')]).not.toBe('paid');
      expect(row.values[f('invoice', 'paid_amount')] ?? null).toBeNull();
    }
    expect(saved.values).toMatchObject(note);
  });
});
