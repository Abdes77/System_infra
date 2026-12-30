// Track T15U as one whole (step T15US14), as its users walk it: a company in the US from its setup to
// a credit note, only through the API, each call by a person with a role of the template. The jobs run
// through the real dispatcher and runner. The provider is the fake over a folder of its own. SQL is
// used to look, never to write. The parts build on each other, in the order they stand in.
//
// The figures are worked out by hand from `src/adapters/fixtures/tax-provider-fake.json`, each
// jurisdiction rounded for itself per line: 94110 is taxed at 6, 1.25 and 0.5 per cent, 10001 at 4,
// 4.5 and 0.375.
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import { type RunOutcome, runJob } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { localDay } from '@erp/money';
import type { ListQuery, RecordRow, ValuesPatch } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  TaxCalcRequest,
  TaxProvider,
  TaxRecordRequest,
} from '../../../src/adapters/tax-provider.ts';
import { setTaxProviderForTests } from '../../../src/adapters/tax-provider-choice.ts';
import { type FakeTaxProvider, fakeTaxProvider } from '../../../src/adapters/tax-provider-fake.ts';
import { registerInvoicingJobs } from '../../../src/invoicing/jobs.ts';
import { INVOICING_TAX_RECORD_JOB } from '../../../src/jobs/invoicing-tax-record.ts';
import { INVOICING_TAX_RETRY_JOB } from '../../../src/jobs/invoicing-tax-retry.ts';
import { usePackRegistryForTests } from '../../../src/packs/registry.ts';
import { type TestApp, testApp } from '../../../src/testing.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import {
  answer,
  crmWorkspace,
  type Member,
  objectOf,
  ROLE_IDS,
  type Workspace,
} from '../../procedures/support.ts';
import {
  expectBalanced,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  memberOf,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  valuesOf,
} from '../support.ts';
import { ACCOUNT, ADDRESS, expectStoredBalance, USD, useExemptClass, waitsOf } from './support.ts';

const FINANCE = objectOf('role', 'finance').id;
const MINUTE = 60_000;
const NEW_YORK = 'America/New_York';

type Who = 'admin' | 'sales' | 'finance' | 'second';
type Values = Record<string, unknown>;
interface Row {
  id: string;
  version: number;
  /** By field key. */
  values: Values;
}
interface Draft {
  id: string;
  lines: string[];
}
interface Issue {
  path: string;
  code: string;
}
interface Refused {
  code: string;
  data?: { issues?: Issue[]; reason?: string };
}
interface Figures {
  netTotal: number | null;
  taxTotal: number | null;
  total: number | null;
  taxPending?: boolean;
  jurisdictions?: Values[];
  issues: Issue[];
  lines: Values[];
}

let ws: Workspace;
let app: TestApp;
let people: Record<Who, Member>;
let store = '';
let fake: FakeTaxProvider;
/** What the provider was asked to calculate. */
const calls: { account: string; request: TaxCalcRequest }[] = [];
/** Which posted invoices it was told of, each try of a job. */
const told: { account: string; request: TaxRecordRequest }[] = [];
/** How far the clock of the jobs is ahead. */
let ahead = 0;
/** The posted documents whose figures were found balanced, in the order they were posted (KI2). */
const balanced: string[] = [];

beforeAll(async () => {
  useExemptClass();
  store = await mkdtemp(join(tmpdir(), 'us-tax-walk-'));
  fake = fakeTaxProvider({ dir: store });
  const counted: TaxProvider = {
    provider: 'fake',
    calculate: (account, request) => {
      calls.push({ account, request });
      return fake.calculate(account, request);
    },
    recordTransaction: (account, request) => {
      told.push({ account, request });
      return fake.recordTransaction(account, request);
    },
    reverseTransaction: (account, r) => fake.reverseTransaction(account, r),
  };
  setTaxProviderForTests(counted);
  resetJobs();
  registerInvoicingJobs({ now: () => new Date(Date.now() + ahead) });

  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, {
    'invoicing.core': true,
    'finance.tax': true,
    'finance.tax_provider': true,
    'money.packs': true,
    'money.entities': true,
  });
  app = testApp();
  const { admin, sales, limited } = ws.members;
  people = { admin, sales, finance: ws.mover, second: limited };
}, 120_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  setTaxProviderForTests(null);
  usePackRegistryForTests(null);
  if (store) await rm(store, { recursive: true, force: true });
});

// ---------- the API ----------

const call = <T = Refused>(who: Who, path: string, input?: unknown) =>
  answer<T>(app.as(people[who].session, ws.host).call(path, input));
/** The answer of a call that must succeed. */
async function ok<T>(who: Who, path: string, input?: unknown): Promise<T> {
  const res = await call<T>(who, path, input);
  expect(res.status, `${who} ${path} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
async function forbidden(who: Who, path: string, input: unknown): Promise<void> {
  const { status, data } = await call(who, path, input);
  expect([status, data.code], `${who} ${path}`).toEqual([403, 'FORBIDDEN']);
}

/** A record of the API with its values by the keys asked for; null for one that is empty. */
const byKey = <K extends string>(type: TypeName, row: RecordRow, keys: readonly K[]) =>
  Object.fromEntries(keys.map((key) => [key, row.values[fieldId(type, key)] ?? null])) as Record<
    K,
    unknown
  >;
const create = async (who: Who, type: TypeName, values: ValuesPatch): Promise<string> =>
  (await ok<Row>(who, 'records.create', { typeId: TYPES[type], values: valuesOf(type, values) }))
    .id;
const read = (who: Who, type: TypeName, id: string) =>
  ok<RecordRow>(who, 'records.get', { typeId: TYPES[type], id });
async function change(who: Who, type: TypeName, id: string, values: ValuesPatch): Promise<void> {
  const { version: expectedVersion } = await read(who, type, id);
  const typeId = TYPES[type];
  await ok(who, 'records.update', { typeId, id, expectedVersion, values: valuesOf(type, values) });
}
async function remove(who: Who, type: TypeName, id: string): Promise<void> {
  const { version: expectedVersion } = await read(who, type, id);
  await ok(who, 'records.remove', { typeId: TYPES[type], id, expectedVersion });
}

const HEADER = [
  'number',
  'kind',
  'status',
  'net_total',
  'tax_total',
  'total',
  'credited_amount',
  'open_amount',
  'payment_state',
  'tax_state',
  'posted_by',
] as const;
/** The header of a document as the person who does the invoices sees it. */
const header = async (id: string, who: Who = 'finance') =>
  byKey('invoice', await read(who, 'invoice', id), HEADER);

// ---------- documents ----------

let seller = '';
const products: Record<'lamp' | 'planner' | 'handbook', string> = {} as never;
const PRICES = { lamp: 1999, planner: 12_000, handbook: 3500 };
type Product = keyof typeof PRICES;

const customer = (name: string, values: ValuesPatch) =>
  create('sales', 'company', { name, country: 'US', ...values });

/** What sales writes for a customer: a line per product, at its price. */
async function draft(
  buyer: string,
  lines: readonly (readonly [Product, ValuesPatch?])[],
  values: ValuesPatch = {},
): Promise<Draft> {
  const id = await create('sales', 'invoice', {
    legal_entity: seller,
    customer: buyer,
    issue_date: localDay(new Date(), NEW_YORK),
    ...values,
  });
  const made: string[] = [];
  for (const [i, [product, line = {}]] of lines.entries()) {
    made.push(
      await create('sales', 'line', {
        invoice: id,
        position: i + 1,
        product: products[product],
        description: `The ${product}`,
        supply: product === 'planner' ? 'services' : 'goods',
        quantity: 1,
        unit_price: USD(PRICES[product]),
        ...line,
      }),
    );
  }
  return { id, lines: made };
}

/** The request of a posting as a screen sends it: the version read, and the total that was shown. */
async function requestOf(who: Who, id: string, total?: number) {
  const { version } = await read(who, 'invoice', id);
  const expectedTotal = total === undefined ? {} : { expectedTotal: USD(total) };
  return { id, expectedVersion: version, commandId: newId(), ...expectedTotal };
}
type PostAnswer = RecordRow & { status?: string; nextAttemptAt?: string };
/** Posts at the total shown; the document's figures must balance per line and jurisdiction. */
async function posted(id: string, total: number, who: Who = 'finance') {
  const request = await requestOf(who, id, total);
  const first = await ok<PostAnswer>(who, 'invoicing.documents.post', request);
  const row = byKey('invoice', first, HEADER);
  expect(row).toMatchObject({ status: 'posted', total: USD(total), tax_state: 'none' });
  await balances(id);
  return { request, first, row };
}
async function balances(id: string): Promise<void> {
  await expectStoredBalance(ws.tenantId, id);
  balanced.push(id);
}
async function refusedAt(who: Who, id: string, issues: Issue[]): Promise<void> {
  const before = await storedInvoice(ws.tenantId, id);
  const res = await call(who, 'invoicing.documents.post', await requestOf(who, id));
  expect(res).toMatchObject({ status: 422, data: { code: 'VALIDATION' } });
  expect(res.data.data?.issues?.map(({ path, code }) => ({ path, code }))).toEqual(issues);
  expect(await storedInvoice(ws.tenantId, id)).toEqual(before);
  expect(before).toMatchObject({ status: 'draft', number: null });
}

const YEAR = localDay(new Date(), NEW_YORK).slice(0, 4);
const number = (n: number) => `INV-${YEAR}-${String(n).padStart(6, '0')}`;
/** The numbers the US company has given so far, in order. */
const numbers = async () =>
  (
    await sql<{ number: string }>(
      ws.tenantId,
      `select number from tenant.rt_invoice
        where legal_entity_id = $1::uuid and number is not null order by number`,
      [seller],
    )
  ).map((row) => row.number);

/** The tax rows of a document as stored: `level name code rate taxable tax`, in the order of the lines. */
async function taxRows(id: string): Promise<string[]> {
  const lines = (await storedRows(ws.tenantId, 'rt_invoice_line', id)).map((l) => l.id);
  const LEVELS = ['state', 'county', 'city', null];
  const rank = (row: Values) =>
    lines.indexOf(row.line_id as string) * 10 + LEVELS.indexOf(row.jurisdiction_level as string);
  return (await storedRows(ws.tenantId, 'rt_invoice_tax', id))
    .sort((a, b) => rank(a) - rank(b))
    .map((row) =>
      [
        row.jurisdiction_level ?? '-',
        row.jurisdiction_name ?? '-',
        row.tax_code,
        Number(row.rate),
        row.taxable,
        row.tax,
      ].join(' '),
    );
}

// ---------- the jobs ----------

/** What the workspace's events start; how the runs of `job` ended. */
const work = async (job?: string) =>
  (await runJobsUntilIdle({ tenantIds: [ws.tenantId] }))
    .filter((ran) => job === undefined || ran.job === job)
    .map(({ outcome }) => outcome);
/**
 * One run of a job that is due later than now, as the queue would start it then: the scheduled one
 * (`ref` null), or the next try for an event. The schedule's own row is shared by every test file.
 */
function runLater(job: string, ref: string | null, n = 0): Promise<RunOutcome> {
  const queue = { send: async () => newId(), complete: async () => true, fail: async () => true };
  const data = { v: 1 as const, job, tenantId: ws.tenantId, ref, n };
  const fetched = { id: newId(), queue: 'automation' as const, data, attempt: 1 };
  return runJob(
    { ...fetched, lastAttempt: false, createdOn: new Date() },
    { queue: queue as unknown as Queue },
  );
}
const eventsOf = (topic: string) =>
  sql<{ id: string; payload: Values }>(
    ws.tenantId,
    `select id, payload from (select * from tenant.outbox_v2 union all select * from tenant.outbox) o
      where topic = $1 order by created_at, id`,
    [topic],
  );

// ---------- the walk ----------

const buyers: Record<string, string> = {};
const sales: Record<string, Draft> = {};
const CREDITS: string[] = [];

describe('a US company from its setup to a credit note', () => {
  it('1: the admin sets it up, and sales may do none of it', async () => {
    const entity = {
      code: 'US1',
      name: 'Pacific Desk Inc.',
      country: 'US',
      baseCurrency: 'USD',
      timeZone: NEW_YORK,
    };
    await forbidden('sales', 'money.entities.create', entity);
    seller = (await ok<{ id: string }>('admin', 'money.entities.create', entity)).id;
    const legalEntityId = seller;
    const validFrom = '2026-01-01';
    const steps: [string, Values][] = [
      ['money.packs.apply', { legalEntityId }],
      ...['CA', 'NY'].map((region): [string, Values] => [
        'finance.tax.registrations.create',
        { legalEntityId, country: 'US', region, scheme: 'us_sales_tax', validFrom },
      ]),
      ['finance.taxProvider.set', { legalEntityId, accountRef: ACCOUNT, expectedVersion: 0 }],
      ['members.setRoles', { userId: people.finance.userId, roleIds: [FINANCE] }],
      ['members.setRoles', { userId: people.second.userId, roleIds: [FINANCE] }],
    ];
    for (const [path, input] of steps) {
      await forbidden('sales', path, input);
      await ok('admin', path, input);
    }
    for (const who of ['sales', 'finance'] as const) {
      await forbidden(who, 'finance.taxProvider.get', { legalEntityId });
    }

    expect(await ok('admin', 'finance.taxProvider.get', { legalEntityId })).toEqual({
      legalEntityId,
      provider: 'stripe_tax',
      accountRef: ACCOUNT,
      version: 1,
    });
    // The codes of the pack, as who makes the invoices reads them.
    const { packId, codes } = await ok<{ packId: string; codes: Values[] }>(
      'finance',
      'finance.tax.codes.list',
      { legalEntityId },
    );
    expect(packId).toBe('us');
    expect(codes.map((c) => c.code).sort()).toEqual(['US_EX', 'US_NT', 'US_ST']);
    const { registrations } = await ok<{ registrations: Values[] }>(
      'admin',
      'finance.tax.registrations.list',
      { legalEntityId },
    );
    expect(registrations.map((r) => [r.region, r.scheme, r.validTo]).sort()).toEqual([
      ['CA', 'us_sales_tax', null],
      ['NY', 'us_sales_tax', null],
    ]);
  }, 60_000);

  it('2: finance makes the products, sales the customers', async () => {
    const classes = {
      lamp: { tax_class: 'general-goods', kind: 'goods' },
      planner: { tax_class: 'software-as-a-service', kind: 'service' },
      handbook: { tax_class: 'digital-goods', kind: 'goods' },
    };
    for (const [key, values] of Object.entries(classes) as [Product, ValuesPatch][]) {
      const product = { name: `The ${key}`, code: key, unit_price: USD(PRICES[key]), ...values };
      const sent = { typeId: TYPES.product, values: valuesOf('product', product) };
      await forbidden('sales', 'records.create', sent);
      products[key] = await create('finance', 'product', product);
    }
    const made: Record<string, ValuesPatch> = {
      ca: ADDRESS.CA,
      ny: ADDRESS.NY,
      wa: ADDRESS.WA,
      or: ADDRESS.OR,
      de: { country: 'DE', city: 'Hamburg', vat_number: 'DE123456788' },
      exempt: { ...ADDRESS.CA, tax_exempt: true },
    };
    for (const [key, values] of Object.entries(made)) {
      buyers[key] = await customer(`Buyer ${key}`, values);
    }
    const seen = await read('finance', 'company', buyers.exempt as string);
    expect(byKey('company', seen, ['region', 'postal_code', 'tax_exempt'])).toEqual({
      region: 'CA',
      postal_code: '94110',
      tax_exempt: true,
    });
  }, 60_000);

  it('3: a draft has its net and no tax, a quote tells the jurisdictions', async () => {
    const make = async (key: string, lines: Parameters<typeof draft>[1]) => {
      sales[key] = await draft(buyers[key] as string, lines);
    };
    await make('ca', [
      ['lamp', { quantity: 3 }],
      ['planner', { quantity: 2, discount_percent: 10 }],
      ['handbook'],
    ]);
    await make('ny', [['lamp'], ['planner']]);
    await make('wa', [['lamp', { quantity: 2 }]]);
    await make('or', [['lamp']]);
    await make('de', [['planner']]);
    await make('exempt', [['lamp'], ['planner']]);
    expect(new Set(await work())).toEqual(new Set(['done']));

    const { id } = sales.ca as Draft;
    expect(await header(id, 'sales')).toMatchObject({
      number: null,
      status: 'draft',
      net_total: USD(5997 + 21_600 + 3500),
      tax_total: null,
      total: null,
    });
    expect(await ok('sales', 'invoicing.documents.calculate', { id })).toMatchObject({
      taxPending: true,
      jurisdictions: [],
      netTotal: 31_097,
      taxTotal: null,
      total: null,
      issues: [],
      lines: [{ net: 5997 }, { net: 21_600 }, { net: 3500 }],
    });
    expect(calls).toEqual([]);

    const quote = await ok<Figures>('sales', 'invoicing.documents.quote', { id });
    expect(quote).toMatchObject({
      netTotal: 31_097,
      taxTotal: 2139,
      total: 33_236,
      issues: [],
      lines: [
        { taxCode: 'US_ST', rate: '7.75' },
        { taxCode: 'US_ST', rate: '7.75' },
        { taxCode: 'US_EX', rate: '0' },
      ],
    });
    expect(
      quote.jurisdictions?.map((j) =>
        [j.level, j.region, j.name, j.taxCode, j.rate, j.taxable, j.tax].join(' '),
      ),
    ).toEqual([
      'state CA California US_EX 0 3500 0',
      'state CA California US_ST 6 27597 1656',
      'county CA Bayside County US_ST 1.25 27597 345',
      'city CA Bayside US_ST 0.5 27597 138',
    ]);
    // What the provider was told of the sale: where it goes, its tax point, each line's net and class.
    const issued = byKey('invoice', await read('sales', 'invoice', id), ['issue_date']);
    const [lamps, planners, handbook] = (sales.ca as Draft).lines;
    expect(calls).toEqual([
      {
        account: ACCOUNT,
        request: {
          currency: 'USD',
          taxDate: issued.issue_date,
          customer: {
            line1: '1 Pier',
            city: 'Bayside',
            region: 'CA',
            postalCode: '94110',
            country: 'US',
            exempt: false,
          },
          lines: [
            { reference: lamps, amount: 5997, quantity: '3', taxCode: 'txcd_99999999' },
            { reference: planners, amount: 21_600, quantity: '2', taxCode: 'txcd_10103000' },
            { reference: handbook, amount: 3500, quantity: '1', taxCode: 'txcd_90000001' },
          ],
        },
      },
    ]);
    expect(await header(id)).toMatchObject({ status: 'draft', tax_total: null, total: null });
    expect(await numbers()).toEqual([]);
  }, 60_000);

  it('4: finance posts each: the tax, the codes, the rows, the next number', async () => {
    const { id: first } = sales.ca as Draft;
    await forbidden('sales', 'invoicing.documents.post', await requestOf('sales', first, 33_236));

    const expected: [string, { net: number; tax: number; rows: string[] }][] = [
      [
        'ca',
        {
          net: 31_097,
          tax: 2139,
          rows: [
            'state California US_ST 6 5997 360',
            'county Bayside County US_ST 1.25 5997 75',
            'city Bayside US_ST 0.5 5997 30',
            'state California US_ST 6 21600 1296',
            'county Bayside County US_ST 1.25 21600 270',
            'city Bayside US_ST 0.5 21600 108',
            'state California US_EX 0 3500 0',
          ],
        },
      ],
      [
        'ny',
        {
          net: 13_999,
          tax: 1242,
          rows: [
            'state New York US_ST 4 1999 80',
            'county Hudson Fake County US_ST 4.5 1999 90',
            'city Fake Metro US_ST 0.375 1999 7',
            'state New York US_ST 4 12000 480',
            'county Hudson Fake County US_ST 4.5 12000 540',
            'city Fake Metro US_ST 0.375 12000 45',
          ],
        },
      ],
      ['wa', { net: 3998, tax: 0, rows: ['- - US_NT 0 3998 0'] }],
      ['or', { net: 1999, tax: 0, rows: ['- - US_NT 0 1999 0'] }],
      ['de', { net: 12_000, tax: 0, rows: ['- - US_NT 0 12000 0'] }],
      [
        'exempt',
        {
          net: 13_999,
          tax: 0,
          rows: ['state California US_EX 0 1999 0', 'state California US_EX 0 12000 0'],
        },
      ],
    ];
    for (const [i, [key, { net, tax, rows }]] of expected.entries()) {
      const { id } = sales[key] as Draft;
      const { request, first: said, row } = await posted(id, net + tax);
      expect(row, key).toMatchObject({
        number: number(i + 1),
        kind: 'invoice',
        net_total: USD(net),
        tax_total: USD(tax),
        open_amount: USD(net + tax),
        posted_by: people.finance.userId,
      });
      expect(await taxRows(id), key).toEqual(rows);
      // Sent again, as after an answer that was lost: the same document, and nobody is asked.
      const asked = calls.length;
      expect(await ok('finance', 'invoicing.documents.post', request), key).toEqual(said);
      expect(calls).toHaveLength(asked);
    }
    // The quote, and the three with a line for the provider.
    expect(calls).toHaveLength(4);
    expect(await numbers()).toEqual([1, 2, 3, 4, 5, 6].map(number));
  }, 60_000);

  it('5: a wrong address or a buyer without a VAT number is refused at its field, then posts', async () => {
    const { postal_code: _none, ...noPostalCode } = ADDRESS.NY;
    const cases: [ValuesPatch, Product, (draft: Draft) => Issue, ValuesPatch, number][] = [
      [
        noPostalCode,
        'lamp',
        () => ({ path: 'buyer_postal_code', code: 'required' }),
        { postal_code: '10001' },
        1999 + 177,
      ],
      [
        { ...ADDRESS.CA, postal_code: '00000' },
        'lamp',
        () => ({ path: 'buyer_postal_code', code: 'invalid_address' }),
        { postal_code: '94110' },
        1999 + 155,
      ],
      [
        { country: 'DE' },
        'planner',
        ({ lines }) => ({ path: `lines.${lines[0]}`, code: 'regime_not_supported' }),
        { vat_number: 'DE123456788' },
        12_000,
      ],
    ];
    for (const [i, [values, product, issue, corrected, total]] of cases.entries()) {
      const buyer = await customer(`Late buyer ${i}`, values);
      const made = await draft(buyer, [[product]]);
      await refusedAt('finance', made.id, [issue(made)]);
      // Sales corrects the customer; the draft takes the address from there.
      await change('sales', 'company', buyer, corrected);
      if (i === 0) {
        // Another total than the one the poster was shown: asked, and nothing is posted.
        const other = await requestOf('finance', made.id, total - 1);
        expect(await call('finance', 'invoicing.documents.post', other)).toMatchObject({
          status: 409,
          data: { data: { reason: 'stale_version' } },
        });
        expect(await header(made.id)).toMatchObject({ status: 'draft', number: null });
      }
      expect((await posted(made.id, total)).row.number).toBe(number(7 + i));
      sales[`late${i}`] = made;
    }
    expect(await numbers()).toHaveLength(9);
  }, 60_000);

  it('6: with the provider down three drafts wait, and one of them is posted by the job', async () => {
    const a = await draft(buyers.ca as string, [['lamp', { quantity: 2 }]]);
    const edited = await draft(buyers.ca as string, [['lamp']]);
    const lost = await draft(buyers.ny as string, [['planner']]);
    await work();
    const before = await numbers();
    fake.switches.unavailable = true;
    expect(await ok('sales', 'invoicing.documents.quote', { id: a.id })).toMatchObject({
      taxPending: true,
      total: null,
      issues: [{ code: 'provider_unavailable' }],
    });
    for (const [who, { id }] of [
      ['finance', a],
      ['finance', edited],
      ['second', lost],
    ] as const) {
      const waiting = await ok<PostAnswer>(
        who,
        'invoicing.documents.post',
        await requestOf(who, id),
      );
      expect(waiting).toMatchObject({ status: 'waiting_tax_provider' });
      const inFive = Date.parse(waiting.nextAttemptAt as string) - Date.now();
      expect(inFive).toBeGreaterThan(4 * MINUTE);
      expect(inFive).toBeLessThanOrEqual(5 * MINUTE);
      expect(await header(id)).toMatchObject({
        status: 'draft',
        number: null,
        tax_state: 'waiting',
        tax_total: null,
      });
    }
    // The jobs that run for these events leave the drafts waiting.
    await work();
    expect(await numbers()).toEqual(before);

    await change('sales', 'line', edited.lines[0] as string, { quantity: 5 });
    const { userId } = people.second;
    await ok('admin', 'members.setRoles', { userId, roleIds: [ROLE_IDS.viewer] });
    fake.switches.unavailable = false;
    const asked = calls.length;
    expect(await runLater(INVOICING_TAX_RETRY_JOB, null)).toBe('done');
    expect(calls).toHaveLength(asked);
    ahead = 6 * MINUTE;
    expect(await runLater(INVOICING_TAX_RETRY_JOB, null)).toBe('done');
    expect(calls).toHaveLength(asked + 1);

    expect(await header(a.id)).toMatchObject({
      status: 'posted',
      number: number(10),
      net_total: USD(3998),
      tax_total: USD(310),
      total: USD(4308),
      tax_state: 'none',
      posted_by: people.finance.userId,
    });
    await balances(a.id);
    expect(await header(edited.id)).toMatchObject({
      status: 'draft',
      number: null,
      tax_state: 'none',
    });
    expect(await header(lost.id)).toMatchObject({
      status: 'draft',
      number: null,
      tax_state: 'failed',
    });
    expect(await numbers()).toEqual([...before, number(10)]);
    const ends = [];
    for (const { id } of [a, edited, lost]) ends.push(await waitsOf(ws.tenantId, id));
    expect(ends).toMatchObject([
      [{ state: 'done', last_issue: '' }],
      [{ state: 'done', last_issue: 'changed' }],
      [{ state: 'failed', last_issue: 'not_allowed' }],
    ]);
    const failed = { typeId: TYPES.invoice, legalEntityId: seller, issue: 'not_allowed' };
    expect((await eventsOf('invoicing.tax.failed')).map(({ payload }) => payload)).toEqual([
      { ...failed, id: lost.id },
    ]);

    // Who may still post it does: nothing of the ended wait is in the way. (What the API answers the
    // one who lost the role is not asked: it follows within 30 seconds, permissions.md §7.5.)
    expect((await posted(lost.id, 12_000 + 1065)).row.number).toBe(number(11));
    Object.assign(sales, { waited: a, lost, edited });
  }, 60_000);

  it('a US invoice is paid in two parts', async () => {
    const { id } = sales.ny as Draft;
    const pay = (amount: number) => ({
      documentId: id,
      paidOn: localDay(new Date(), NEW_YORK),
      amount: USD(amount),
      method: 'bank',
      commandId: newId(),
    });
    await forbidden('sales', 'invoicing.payments.record', pay(5000));
    await ok('finance', 'invoicing.payments.record', pay(5000));
    expect(await header(id)).toMatchObject({
      payment_state: 'partial',
      open_amount: USD(10_241),
    });
    expect(await call('finance', 'invoicing.payments.record', pay(10_242))).toMatchObject({
      status: 422,
    });
    await ok('finance', 'invoicing.payments.record', pay(10_241));
    expect(await header(id)).toMatchObject({ payment_state: 'paid', open_amount: USD(0) });
  }, 60_000);

  it('7: a part and then the rest are credited, one with the provider down', async () => {
    // What was posted so far is told to the provider first.
    expect(await work(INVOICING_TAX_RECORD_JOB)).toEqual(['done', 'done']);
    const { id, lines: sold } = sales.ca as Draft;
    /** The draft of a credit note of the invoice, and its line for each line that was sold. */
    const credit = async () => {
      await forbidden('sales', 'invoicing.documents.credit', { id, commandId: newId() });
      const sent = { id, commandId: newId() };
      const note = (await ok<{ id: string }>('finance', 'invoicing.documents.credit', sent)).id;
      expect(await ok('finance', 'invoicing.documents.credit', sent)).toEqual({ id: note });
      const lines = await storedRows(ws.tenantId, 'rt_invoice_line', note);
      expect(lines.map((line) => line.credits_line_id)).toEqual(sold);
      CREDITS.push(note);
      return { note, lines: lines.map((line) => line.id) as [string, string, string] };
    };

    const part = await credit();
    // Half the price of one lamp: 10.00 of the 59.97. Its tax does not divide: 4.65 × 1000 / 5997 is
    // 77.5 cents, so 78; of the rows 60.03, 12.51 and 5.00 the county takes the cent that is over.
    await change('finance', 'line', part.lines[0], { quantity: 1, discount_percent: 50 });
    await remove('finance', 'line', part.lines[1]);
    await remove('finance', 'line', part.lines[2]);
    const asked = calls.length;
    expect((await posted(part.note, 1000 + 78)).row).toMatchObject({
      kind: 'credit_note',
      number: number(12),
      net_total: USD(1000),
      tax_total: USD(78),
    });
    expect(await header(id)).toMatchObject({
      status: 'posted',
      credited_amount: USD(1078),
      open_amount: USD(33_236 - 1078),
    });
    expect(await work(INVOICING_TAX_RECORD_JOB)).toEqual(['done']);

    fake.switches.unavailable = true;
    const rest = await credit();
    // 10.00 of the lamps is credited: the whole of them is more than is left.
    await refusedAt('finance', rest.note, [
      { path: `lines.${rest.lines[0]}`, code: 'credit_exceeds_line' },
    ]);
    await change('finance', 'line', rest.lines[0], { quantity: 1, unit_price: USD(4997) });
    expect((await posted(rest.note, 33_236 - 1078)).row).toMatchObject({
      kind: 'credit_note',
      number: number(13),
      net_total: USD(30_097),
      tax_total: USD(2061),
    });
    expect(calls).toHaveLength(asked);
    expect(await header(id)).toMatchObject({
      status: 'reversed',
      credited_amount: USD(33_236),
      open_amount: USD(0),
    });
    expect(await taxRows(part.note)).toEqual([
      'state California US_ST 6 1000 60',
      'county Bayside County US_ST 1.25 1000 13',
      'city Bayside US_ST 0.5 1000 5',
    ]);
    expect(await taxRows(rest.note)).toEqual([
      'state California US_ST 6 4997 300',
      'county Bayside County US_ST 1.25 4997 62',
      'city Bayside US_ST 0.5 4997 25',
      'state California US_ST 6 21600 1296',
      'county Bayside County US_ST 1.25 21600 270',
      'city Bayside US_ST 0.5 21600 108',
      'state California US_EX 0 3500 0',
    ]);
    expect(await call('finance', 'invoicing.documents.credit', { id, commandId: newId() })).toEqual(
      expect.objectContaining({
        status: 422,
        data: expect.objectContaining({
          data: { issues: [expect.objectContaining({ path: 'id', code: 'fully_credited' })] },
        }),
      }),
    );

    // The reversal waits for the provider, and is told once it answers.
    expect(await work(INVOICING_TAX_RECORD_JOB)).toEqual(['again']);
    expect(await books()).toHaveLength(8);
    fake.switches.unavailable = false;
    const events = await eventsOf('invoicing.tax.posted');
    const event = events.find(({ payload }) => payload.id === rest.note);
    expect(await runLater(INVOICING_TAX_RECORD_JOB, event?.id as string, 1)).toBe('done');
  }, 60_000);

  interface Transaction {
    id: string;
    kind: 'record' | 'reversal';
    reference: string;
    original?: string;
    lines: { reference: string; amount: number; tax: number }[];
  }
  /** Every transaction in the provider's folder, whatever its account. */
  async function books(): Promise<Transaction[]> {
    expect((await readdir(store)).filter((name) => !name.startsWith('.'))).toEqual([ACCOUNT]);
    const dir = join(store, ACCOUNT, 'tx');
    const files = (await readdir(dir)).filter((name) => name.endsWith('.json'));
    return Promise.all(
      files.map(async (file) => JSON.parse(await readFile(join(dir, file), 'utf8'))),
    );
  }

  it('8: the provider holds each invoice it taxed and its reversals, nothing else', async () => {
    const all = await books();
    const of = (kind: Transaction['kind']) => all.filter((tx) => tx.kind === kind);
    const taxed = ['ca', 'ny', 'exempt', 'late0', 'late1', 'waited', 'lost'].map(
      (key) => (sales[key] as Draft).id,
    );
    expect(
      of('record')
        .map((tx) => tx.reference)
        .sort(),
    ).toEqual([...taxed].sort());
    expect(
      of('reversal')
        .map((tx) => tx.reference)
        .sort(),
    ).toEqual([...CREDITS].sort());

    for (const tx of all) {
      const doc = await storedInvoice(ws.tenantId, tx.reference);
      expect(doc.tax_transaction_ref).toBe(tx.id);
      const taxes = await storedRows(ws.tenantId, 'rt_invoice_tax', doc.id);
      const ours = (await storedRows(ws.tenantId, 'rt_invoice_line', doc.id)).map((line) => ({
        reference: tx.kind === 'record' ? line.id : line.credits_line_id,
        amount: line.net_amount,
        tax: taxes
          .filter((row) => row.line_id === line.id)
          .reduce((sum, row) => sum + (row.tax as number), 0),
      }));
      const sorted = (lines: { reference: unknown }[]) =>
        [...lines].sort((a, b) => String(a.reference).localeCompare(String(b.reference)));
      expect(sorted(tx.lines), `${tx.kind} ${doc.number}`).toEqual(sorted(ours));
    }
    // Each invoice was told once, with the calculation it was posted with, and of the day it was
    // posted on where the company is: the period its tax is owed in.
    const said = [];
    for (const id of taxed) {
      const doc = await storedInvoice(ws.tenantId, id);
      const postedOn = localDay(new Date(doc.posted_at as string), NEW_YORK);
      const request = { calculationId: doc.tax_calculation_ref, reference: id, postedOn };
      said.push({ account: ACCOUNT, request });
    }
    expect(told).toHaveLength(said.length);
    expect(told).toEqual(expect.arrayContaining(said));
    const sold = all.find((tx) => tx.reference === taxed[0]);
    expect(of('reversal').map((tx) => tx.original)).toEqual([sold?.id, sold?.id]);
    // And no job has anything left to tell.
    expect(await work(INVOICING_TAX_RECORD_JOB)).toEqual([]);
    expect(await books()).toHaveLength(9);
  }, 60_000);

  it('9: a Swedish company beside it is taxed by its pack, without the provider', async () => {
    const { id: swedish } = await ok<{ id: string }>('admin', 'money.entities.create', {
      code: 'SE1',
      name: 'Nordisk Lampa AB',
      country: 'SE',
      baseCurrency: 'SEK',
      vatNumber: 'SE556677889901',
      timeZone: 'Europe/Stockholm',
    });
    await ok('admin', 'money.packs.apply', { legalEntityId: swedish });
    const SEK = (amount: number) => ({ amount, currency: 'SEK' });
    const asked = calls.length;
    const buyer = await customer('Köpare AB', { country: 'SE', vat_number: 'SE556000475401' });
    const day = localDay(new Date(), 'Europe/Stockholm');
    const { id } = await draft(buyer, [['lamp', { unit_price: SEK(19_900), quantity: 2 }]], {
      legal_entity: swedish,
      issue_date: day,
    });
    const post = async (document: string) => {
      const sent = await requestOf('finance', document);
      const row = await ok<RecordRow>('finance', 'invoicing.documents.post', sent);
      await expectBalanced(ws.tenantId, document);
      balanced.push(document);
      return byKey('invoice', row, HEADER);
    };
    const money = { net_total: SEK(39_800), tax_total: SEK(9950), total: SEK(49_750) };
    const own = (n: string) => `INV-${day.slice(0, 4)}-00000${n}`;
    expect(await post(id)).toMatchObject({ ...money, status: 'posted', number: own('1') });
    const sent = { id, commandId: newId() };
    const note = (await ok<{ id: string }>('finance', 'invoicing.documents.credit', sent)).id;
    expect(await post(note)).toMatchObject({ ...money, kind: 'credit_note', number: own('2') });
    expect(await header(id)).toMatchObject({ status: 'reversed', open_amount: SEK(0) });
    expect(await work(INVOICING_TAX_RECORD_JOB)).toEqual([]);
    expect(calls).toHaveLength(asked);
    expect(await books()).toHaveLength(9);
  }, 60_000);

  it('10: the rows by jurisdiction add up to the totals of the invoices', async () => {
    const actor = { userId: people.finance.userId, staffId: null, requestId: 'test.us-tax.walk' };
    const tenant = { id: ws.tenantId, name: 'Walk' };
    const ctx = { db: ws.db, actor, tenant, limits: {} };
    const w = { ws, ctx } as unknown as InvoicingWorkspace;
    const client = await memberOf(w, templateRole('finance'));
    const all = async (q: ListQuery) => {
      const { rows, nextCursor } = await client.store.list({ ...q, limit: 200 });
      expect(nextCursor).toBeNull();
      return rows;
    };
    const minor = (value: unknown) => (value as { amount: number }).amount;

    const total = { net: 0, tax: 0, total: 0 };
    const sign = new Map<string, number>();
    for (const row of await all({ typeId: TYPES.invoice })) {
      const of = byKey('invoice', row, [...HEADER, 'legal_entity']);
      if (of.status === 'draft' || of.legal_entity !== seller) continue;
      const by = of.kind === 'credit_note' ? -1 : 1;
      sign.set(row.id, by);
      total.net += by * minor(of.net_total);
      total.tax += by * minor(of.tax_total);
      total.total += by * minor(of.total);
    }
    expect(sign.size).toBe(13);

    const sums = new Map<string, [number, number]>();
    for (const row of await all({ typeId: TYPES.tax })) {
      const of = byKey('tax', row, [
        'invoice',
        'tax_code',
        'taxable',
        'tax',
        'jurisdiction_level',
        'jurisdiction_region',
        'jurisdiction_name',
      ]);
      const by = sign.get(of.invoice as string);
      if (by === undefined) continue;
      const where = [of.jurisdiction_level, of.jurisdiction_region, of.jurisdiction_name];
      const key = [...where.map((part) => part ?? '-'), of.tax_code].join(' ');
      const [taxable, tax] = sums.get(key) ?? [0, 0];
      sums.set(key, [taxable + by * minor(of.taxable), tax + by * minor(of.tax)]);
    }
    // By hand, the credited invoice left out: its rows and those of its credit notes are 0 together.
    expect(Object.fromEntries(sums)).toEqual({
      'state CA California US_ST': [1999 + 3998, 120 + 240],
      'county CA Bayside County US_ST': [1999 + 3998, 25 + 50],
      'city CA Bayside US_ST': [1999 + 3998, 10 + 20],
      'state NY New York US_ST': [13_999 + 1999 + 12_000, 560 + 80 + 480],
      'county NY Hudson Fake County US_ST': [13_999 + 1999 + 12_000, 630 + 90 + 540],
      'city NY Fake Metro US_ST': [13_999 + 1999 + 12_000, 52 + 7 + 45],
      'state CA California US_EX': [13_999, 0],
      '- - - US_NT': [3998 + 1999 + 12_000 + 12_000, 0],
    });
    expect(total).toEqual({ net: 77_991, tax: 2949, total: 80_940 });
    const add = (rows: [string, [number, number]][], at: 0 | 1) =>
      rows.reduce((sum, [, figures]) => sum + figures[at], 0);
    const rows = [...sums];
    expect(add(rows, 1)).toBe(total.tax);
    // Each line has one row of a state, or one without a jurisdiction.
    expect(
      add(
        rows.filter(([key]) => /^(state|-) /.test(key)),
        0,
      ),
    ).toBe(total.net);
  }, 60_000);

  it('every posted document was balanced (KI2), and has one event per version', async () => {
    const stored = await sql<{ id: string }>(
      ws.tenantId,
      `select id from tenant.rt_invoice where status <> 'draft'`,
    );
    expect(balanced).toHaveLength(15);
    expect([...balanced].sort()).toEqual(stored.map(({ id }) => id).sort());
    for (const id of balanced) await expectEventPerVersion(ws.tenantId, id);
    expect(await numbers()).toEqual(Array.from({ length: 13 }, (_, i) => number(i + 1)));
    // The invoice against its own credit notes, jurisdiction by jurisdiction.
    const left = await sql<{ rows: number; taxable: string; tax: string }>(
      ws.tenantId,
      `select count(*)::int as rows, sum(t.taxable * s.by)::text as taxable, sum(t.tax * s.by)::text as tax
         from tenant.rt_invoice_tax t
         join (select id, case when kind = 'invoice' then 1 else -1 end as by
                 from tenant.rt_invoice where id = $1::uuid or credits_id = $1::uuid) s
           on s.id = t.invoice_id
        where t.deleted_at is null
        group by t.jurisdiction_level, t.jurisdiction_region, t.jurisdiction_name, t.tax_code
        order by t.jurisdiction_level, t.tax_code`,
      [(sales.ca as Draft).id],
    );
    expect(left).toHaveLength(4);
    expect(left.map(({ taxable, tax }) => [taxable, tax])).toEqual(Array(4).fill(['0', '0']));
    expect(left.reduce((sum, { rows }) => sum + rows, 0)).toBe(7 + 3 + 7);
  }, 60_000);

  it('the audit log says who did what, and only what asked and posted nothing is counted', async () => {
    const rows = await sql<{ action: string; user: string | null; object: string; by: string }>(
      ws.tenantId,
      `select action, actor_user_id::text as user, object_id as object, request_id as by
         from (select * from tenant.audit_log union all select * from tenant.audit_log_v2) a
        where (action like 'invoicing.%' or action like 'finance.%' or action like 'money.%'
               or (action = 'roles.assign' and actor_user_id is not null))
          and action <> 'invoicing.recalc'`,
    );
    const nameOf = (userId: string | null) =>
      userId === null
        ? 'job'
        : (Object.entries(people).find(([, member]) => member.userId === userId)?.[0] ?? userId);
    const done: Record<string, number> = {};
    for (const { action, user } of rows) {
      const key = `${nameOf(user)} ${action}`;
      done[key] = (done[key] ?? 0) + 1;
    }
    // Nothing of what was refused stands here.
    expect(done).toEqual({
      'admin money.entity.create': 2,
      'admin money.pack.applied': 2,
      'admin finance.tax.registration.create': 2,
      'admin finance.taxProvider.set': 1,
      'admin roles.assign': 3,
      'sales invoicing.document.tax_quote': 2,
      'finance invoicing.document.post': 15,
      'finance invoicing.document.credit': 3,
      'finance invoicing.payment.record': 2,
      'finance invoicing.document.tax_wait': 2,
      'second invoicing.document.tax_wait': 1,
      'job invoicing.document.tax_wait_end': 2,
      'job invoicing.document.tax_transaction': 9,
    });
    const posts = rows.filter(({ action }) => action === 'invoicing.document.post');
    expect(posts.map(({ object }) => object).sort()).toEqual([...balanced].sort());
    // The one the job posted is its requester's, and says that the job did it.
    expect(
      posts.filter(({ by }) => by.startsWith(INVOICING_TAX_RETRY_JOB)).map(({ object }) => object),
    ).toEqual([(sales.waited as Draft).id]);

    // The address that cannot be placed and the other total: asked, and nothing was posted. Not the
    // postings that posted, waited or were tried again, nor the refusals that asked nobody. A question
    // takes a place in the one counter and gets it back in the other: what is left counts.
    const counters = await withConn(
      'admin',
      'platform',
      async (c) =>
        (await c.query(
          `select identifier, value from auth.verification
            where identifier like $1 or identifier like $2`,
          [`%tax-post-asked-of:${ws.tenantId}:%`, `%tax-post-given-back-of:${ws.tenantId}:%`],
        )) as { identifier: string; value: string }[],
    );
    const left: Record<string, number> = {};
    for (const { identifier, value } of counters) {
      const [, counter, userId] =
        /tax-post-(asked|given-back)-of:[^:]+:([^:]+):/.exec(identifier) ?? [];
      const name = nameOf(userId ?? identifier);
      left[name] = (left[name] ?? 0) + (counter === 'asked' ? 1 : -1) * Number(value);
    }
    expect(Object.entries(left).filter(([, questions]) => questions !== 0)).toEqual([
      ['finance', 2],
    ]);
  }, 60_000);
});
