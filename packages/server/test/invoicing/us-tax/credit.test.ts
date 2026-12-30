// Credit notes of US invoices (T15US09, Q15.135): the tax the invoice was posted with comes back per
// line and jurisdiction, never more than was charged, and the last credit takes the rest exactly, in
// both currencies. Nobody asks the provider. Every posting goes through `postUs`, which holds what is
// stored to the balance per line and jurisdiction; `posted` holds it to the preview and the job too.
import { type CountryPack, createRegistry, PACKS } from '@erp/country-packs';
import { FIXTURE_PACKS } from '@erp/country-packs/testing';
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { ValuesPatch } from '@erp/records';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import type { TaxBreakdownEntry, TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { listRegistrations, updateRegistration } from '../../../src/finance/registrations.ts';
import { providerAccount, setProviderAccount } from '../../../src/finance/tax-provider-accounts.ts';
import { type CalculatedInvoice, calculateInvoice } from '../../../src/invoicing/calculate.ts';
import {
  columns,
  type InvoicingContext,
  requireInvoicingTypes,
} from '../../../src/invoicing/context.ts';
import { creditInvoice } from '../../../src/invoicing/credit.ts';
import { recordPayment } from '../../../src/invoicing/payments.ts';
import { readTaxDocument } from '../../../src/invoicing/post.ts';
import { recalcInvoices } from '../../../src/invoicing/recalc.ts';
import { applyPack, usePackRegistryForTests } from '../../../src/packs/index.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import {
  adminWithout,
  documentMaker,
  errorOf,
  expectEventPerVersion,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  post,
  refusal,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
  whileHeld,
} from '../support.ts';
import {
  ADDRESS,
  expectStoredBalance,
  NOON,
  postUs,
  templateBefore1540,
  USD,
  type UsWorkspace,
  usWorkspace,
} from './support.ts';

let us: UsWorkspace;
let tenantId = '';

beforeAll(async () => {
  us = await usWorkspace();
  tenantId = us.w.ws.tenantId;
}, 120_000);
afterEach(() => {
  usePackRegistryForTests(null);
  us.provider.answer = null;
  us.provider.calls.length = 0;
  us.use();
});
afterAll(async () => {
  await us.close();
});

const issue = (path: string, code: string) => [{ path, code }];
const invoice = (id: string) => storedInvoice(tenantId, id);
const linesOf = (id: string) => storedRows(tenantId, 'rt_invoice_line', id);
const taxesOf = (id: string) => storedRows(tenantId, 'rt_invoice_tax', id);
const down = async (): Promise<TaxCalcAnswer> => ({
  ok: false,
  kind: 'unavailable',
  detail: 'http_503',
});

type Entry = Pick<TaxBreakdownEntry, 'level' | 'name' | 'rate' | 'tax'>;
/** An answer whose lines have these entries, line by line in the order they were asked for. */
const answering =
  (byLine: Entry[][]) =>
  async (real: () => Promise<TaxCalcAnswer>): Promise<TaxCalcAnswer> => {
    const answer = structuredClone(await real());
    if (!answer.ok) return answer;
    for (const [i, line] of answer.lines.entries()) {
      const [state] = line.breakdown as [TaxBreakdownEntry];
      line.breakdown = (byLine[i] ?? []).map((entry) => ({ ...state, ...entry }));
      line.tax = line.breakdown.reduce((sum, { tax }) => sum + tax, 0);
    }
    answer.totalTax = answer.lines.reduce((sum, { tax }) => sum + tax, 0);
    return answer;
  };

/** A posted US invoice; the calls it took are forgotten. */
async function sale(
  lines: ValuesPatch[] = [{}],
  {
    customer = ADDRESS.CA as ValuesPatch,
    header = {} as ValuesPatch,
    exchangeRate = undefined as string | undefined,
  } = {},
): Promise<{ id: string; lines: string[]; customer: string }> {
  const made = await us.draft(customer, lines, header);
  const { refused } = await postUs(us.admin, { id: made.id, exchangeRate });
  expect(refused).toBeNull();
  us.provider.answer = null;
  us.provider.calls.length = 0;
  return made;
}
const credit = async (id: string, client: InvoicingContext = us.admin) =>
  (await creditInvoice(client, { id, commandId: newId() }, NOON)).id;
/** A draft credit note of `id` whose lines are as `keep` says: null takes the line away. */
async function part(id: string, keep: (ValuesPatch | null)[]): Promise<string> {
  const note = await credit(id);
  const lines = await linesOf(note);
  expect(lines).toHaveLength(keep.length);
  for (const [i, values] of keep.entries()) {
    const line = (lines[i] as Stored).id;
    if (values === null) await us.to.remove('line', line);
    else if (Object.keys(values).length > 0) await us.to.change('line', line, values);
  }
  return note;
}

/** The shipped packs and `xa`, where the pack `id` has these taxes and nothing that names its old ones. */
function usePacks(id: 'us' | 'xa', tax: CountryPack['tax']): void {
  const packs = structuredClone([...PACKS, FIXTURE_PACKS.xa]) as CountryPack[];
  const pack = packs.find((p) => p.id === id);
  if (pack === undefined || tax === undefined) throw new Error('no such pack');
  pack.tax = structuredClone(tax) as NonNullable<CountryPack['tax']>;
  delete pack.chart;
  delete pack.reports;
  usePackRegistryForTests(createRegistry(packs));
}

/** The job on the document `id` as it stands. */
async function job(id: string): Promise<void> {
  const { db } = us.w.ws;
  const { version } = await invoice(id);
  const event = {
    id: newId(),
    topic: 'record.updated',
    payload: { typeId: TYPES.invoice, id, version } as JsonObject,
    createdAt: NOON,
  };
  await recalcInvoices(
    {
      job: 'invoicing.recalc',
      tenantId,
      attempt: 1,
      lastAttempt: false,
      signal: new AbortController().signal,
      db,
      actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
      event,
      idempotencyKey: `invoicing.recalc:${event.id}`,
      commit: (change) => commitChange(db, change),
    },
    { adapter: null, now: () => NOON },
  );
}
const calculated = (id: string, client = us.admin): Promise<CalculatedInvoice> =>
  calculateInvoice(client, id, { adapter: null, now: () => NOON });

const texts = (rows: unknown[][]) => rows.map((row) => row.join(' ')).sort();
/** What is stored of a document, as the preview says it. */
async function figures(id: string) {
  const header = await invoice(id);
  return {
    totals: [header.net_total, header.tax_total, header.total],
    lines: (await linesOf(id)).map((l) => [l.net_amount, l.tax_category, l.tax_rate]),
    rows: texts((await taxesOf(id)).map((t) => [t.tax_code, t.rate, t.taxable, t.tax])),
  };
}
/** Posts a credit note once the preview and the job said the same; nobody is asked. */
async function posted(id: string): Promise<Stored> {
  const said = await calculated(id);
  expect(said).toMatchObject({ issues: [], taxPending: false });
  await job(id);
  const kept = await figures(id);
  expect(kept).toEqual({
    totals: [said.netTotal, said.taxTotal, said.total],
    lines: said.lines.map((l) => [l.net, l.category, Number(l.rate)]),
    rows: texts(said.breakdown.map((t) => [t.taxCode, Number(t.rate), t.taxable, t.tax])),
  });
  const rows = (await taxesOf(id)).map((t) => t.id).sort();
  const { refused, header } = await postUs(us.admin, { id });
  expect(refused).toBeNull();
  expect(await figures(id)).toEqual(kept);
  // The rows of the draft, never others beside them.
  expect((await taxesOf(id)).map((t) => t.id).sort()).toEqual(rows);
  expect(us.provider.calls).toEqual([]);
  return header;
}
/** The document refused, with nothing of it, of its invoice and of the numbers changed. */
async function refusedPost(id: string, source: string, client = us.admin): Promise<unknown> {
  const all = async () => [
    await Promise.all([invoice(id), linesOf(id), taxesOf(id), invoice(source)]),
    await sql(
      tenantId,
      `select (select coalesce(sum(next_value), 0) from tenant.record_counter_scopes)::text as n,
              (select count(*) from tenant.command_log)::int as c`,
    ),
  ];
  const before = await all();
  const { refused } = await postUs(client, { id });
  expect(refused).not.toBeNull();
  expect(await all()).toEqual(before);
  expect(us.provider.calls).toEqual([]);
  return refused;
}

const SUMS = ['net_total', 'tax_total', 'total', 'net_total_base', 'tax_total_base', 'total_base'];
const sum = (rows: Stored[], column: string) =>
  rows.reduce((so, row) => so + Number(row[column]), 0);
const jurisdiction = (row: Stored) =>
  [
    row.jurisdiction_level,
    row.jurisdiction_region,
    row.jurisdiction_name,
    row.jurisdiction_code,
    row.tax_code,
    row.category,
    row.rate,
  ].join('|');

/** What the notes took of the invoice: by line and by row, and never more than was charged. */
async function taken(id: string, notes: string[]) {
  const lines = (await Promise.all(notes.map(linesOf))).flat();
  const rows = (await Promise.all(notes.map(taxesOf))).flat();
  const creditsOf = new Map(lines.map((line) => [line.id, line.credits_line_id]));
  const columnsOf = ['taxable', 'tax', 'taxable_base', 'tax_base'];
  const left: unknown[] = [];
  for (const line of await linesOf(id)) {
    const own = lines.filter((l) => l.credits_line_id === line.id);
    for (const column of ['net_amount', 'net_base']) {
      left.push(Number(line[column]) - sum(own, column));
    }
  }
  for (const row of await taxesOf(id)) {
    const own = rows.filter(
      (r) =>
        creditsOf.get(r.line_id as string) === row.line_id && jurisdiction(r) === jurisdiction(row),
    );
    for (const column of columnsOf) {
      const rest = Number(row[column]) - sum(own, column);
      expect(rest, `${jurisdiction(row)} ${column}`).toBeGreaterThanOrEqual(0);
      left.push(rest);
    }
  }
  return left as number[];
}
/** The credit notes together are the invoice: by header, line and jurisdiction, in both currencies. */
async function expectSettled(id: string, notes: string[]): Promise<void> {
  const headers = await Promise.all(notes.map(invoice));
  const source = await invoice(id);
  expect(SUMS.map((c) => sum(headers, c))).toEqual(SUMS.map((c) => source[c]));
  const left = await taken(id, notes);
  expect(left.length).toBeGreaterThan(0);
  expect(new Set(left)).toEqual(new Set([0]));
  expect(source).toMatchObject({
    status: 'reversed',
    credited_amount: source.total,
    open_amount: 0,
    payment_state: 'paid',
  });
}

// ---------- the amounts ----------

describe('a credit note of a US invoice', () => {
  it('in full takes back every row as it was charged, and reverses the invoice', async () => {
    const { id, lines } = await sale([{}, { unit_price: USD(2_499), quantity: 3 }]);
    const note = await credit(id);
    expect((await linesOf(note)).map((l) => l.credits_line_id)).toEqual(lines);
    const header = await posted(note);
    const source = await invoice(id);
    expect(header).toMatchObject({
      kind: 'credit_note',
      status: 'posted',
      total: source.total,
      open_amount: 0,
      payment_state: 'paid',
      buyer_region: 'CA',
      // Those of the transaction are the invoice's.
      tax_calculation_ref: null,
      tax_account_ref: null,
    });
    const words = (row: Stored) =>
      [jurisdiction(row), row.taxability_reason, row.exemption_code, row.taxable, row.tax].join();
    expect((await taxesOf(note)).map(words).sort()).toEqual((await taxesOf(id)).map(words).sort());
    expect((await linesOf(note)).map((l) => l.posted_tax_code)).toEqual(['US_ST', 'US_ST']);
    await expectSettled(id, [note]);
    await expectEventPerVersion(tenantId, note);
    expect(refusal(await errorOf(() => credit(id)))).toEqual(issue('id', 'fully_credited'));
    // What the job that tells the provider reads (T15US10).
    const read = await readTaxDocument(
      { db: us.w.ws.db, actor: us.admin.actor, schema: us.admin.schema },
      note,
    );
    expect(read?.lines.map((l) => [l.creditsLineId, l.net])).toEqual([
      [lines[0], 10_000],
      [lines[1], 7_497],
    ]);
  });

  it('in three parts: the figures of each by hand, in a foreign currency', async () => {
    // Net 1.00 EUR at 1.1: state 6.5 rounded to 7, county 3; base 110, 8 (7.7) and 3 (3.3).
    us.provider.answer = answering([
      [
        { level: 'state', name: 'California', rate: '6.5', tax: 7 },
        { level: 'county', name: 'Bayside County', rate: '3', tax: 3 },
      ],
    ]);
    const line = { quantity: 10, unit_price: { amount: 10, currency: 'EUR' } };
    const { id } = await sale([line], { header: { currency: 'EUR' }, exchangeRate: '1.1' });
    expect(await invoice(id)).toMatchObject({
      total: 110,
      net_total_base: 110,
      tax_total_base: 11,
    });
    const notes: string[] = [];
    const rows: unknown[] = [];
    for (const quantity of [3, 3, 4]) {
      const note = await part(id, [{ quantity }]);
      expect(await posted(note)).toMatchObject({ exchange_rate: 1.1 });
      notes.push(note);
      const own = (await taxesOf(note)).sort((a, b) => Number(b.rate) - Number(a.rate));
      rows.push(own.map((r) => [r.taxable, r.tax, r.taxable_base, r.tax_base]));
    }
    // Tax of 3 of 10 is 3 of 10: state 2.1 and county 0.9, so 2 and 1; twice. The last takes 3 and 1.
    // Base: 30 is 33, 2 is 2, 1 is 1; the last takes 110 - 66, 8 - 4 and 3 - 2.
    expect(rows).toEqual([
      [
        [30, 2, 33, 2],
        [30, 1, 33, 1],
      ],
      [
        [30, 2, 33, 2],
        [30, 1, 33, 1],
      ],
      [
        [40, 3, 44, 4],
        [40, 1, 44, 1],
      ],
    ]);
    await expectSettled(id, notes);
  });

  it('of lines at two rates, with two rows of one rate and two districts of one name', async () => {
    us.provider.answer = answering([
      [
        { level: 'state', name: 'California', rate: '5', tax: 167 },
        { level: 'county', name: 'Bayside County', rate: '5', tax: 167 },
        { level: 'district', name: 'Transit', rate: '1', tax: 33 },
        { level: 'district', name: 'Transit', rate: '2', tax: 67 },
      ],
      [{ level: 'state', name: 'California', rate: '4.0625', tax: 271 }],
    ]);
    const { id, lines } = await sale([
      { quantity: 7, unit_price: USD(476) },
      { quantity: 9, unit_price: USD(741) },
    ]);
    expect((await linesOf(id)).map((l) => l.tax_rate)).toEqual([13, 4.0625]);
    const notes: string[] = [];
    for (const keep of [
      [{ quantity: 1 }, { quantity: 4 }],
      [{ quantity: 2 }, null],
      [null, { quantity: 2 }],
      [{ quantity: 4 }, { quantity: 3 }],
    ]) {
      const note = await part(id, keep);
      await posted(note);
      notes.push(note);
      await taken(id, notes);
    }
    await expectSettled(id, notes);
    // Each district got its own back.
    const own = (await Promise.all(notes.map(taxesOf))).flat();
    const transit = (rate: number) =>
      sum(
        own.filter((r) => r.jurisdiction_name === 'Transit' && r.rate === rate),
        'tax',
      );
    expect([transit(1), transit(2), lines.length]).toEqual([33, 67, 2]);
  });

  it.each([
    ['1', 'USD', [1, 1, 1, 1, 1, 1]],
    ['0.013', 'EUR', [1, 2, 3]],
    ['17.77777', 'EUR', [5, 1]],
    ['0.0001', 'EUR', [2, 2, 2]],
  ] as const)(
    'cent by cent at the rate %s: never more than was charged, and to the last cent',
    async (exchangeRate, currency, quantities) => {
      const { id } = await sale(
        [
          { quantity: 6, unit_price: { amount: 333, currency } },
          { quantity: 6, unit_price: { amount: 1, currency } },
        ],
        currency === 'USD' ? {} : { header: { currency }, exchangeRate },
      );
      const notes: string[] = [];
      for (const quantity of quantities) {
        const note = await part(id, [{ quantity }, { quantity }]);
        await posted(note);
        notes.push(note);
        await taken(id, notes);
      }
      await expectSettled(id, notes);
    },
    60_000,
  );

  it.each([
    [1, 'USD', undefined],
    [2, 'EUR', '1.0837'],
    [3, 'JPY', '0.0067'],
    [4, 'EUR', '0.4999'],
  ] as const)(
    'by many awkward parts (seed %i, %s at %s): decimals, a discount, several rates, then the rest',
    async (seed, currency, exchangeRate) => {
      // The same numbers in every run (mulberry32).
      let state = seed;
      const random = (from: number, to: number): number => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return from + (((t ^ (t >>> 14)) >>> 0) % (to - from + 1));
      };
      const LEVELS = ['state', 'county', 'city', 'district', 'district'] as const;
      us.provider.answer = async (real) => {
        const asked = us.provider.calls.at(-1)?.request.lines ?? [];
        return answering(
          asked.map(({ amount }) =>
            LEVELS.slice(0, random(1, 5)).map((level) => {
              const rate = random(1, 90_000);
              return {
                level,
                name: level === 'district' ? 'Transit' : `The ${level}`,
                rate: String(rate / 10_000),
                tax: Math.round((amount * rate) / 1_000_000),
              };
            }),
          ),
        )(real);
      };
      const { id, lines } = await sale(
        [
          { quantity: 7.125, unit_price: { amount: random(100, 999), currency } },
          {
            quantity: 3,
            unit_price: { amount: random(100, 9_999), currency },
            discount_percent: 12.5,
          },
          { quantity: 0.333, unit_price: { amount: random(1_000, 9_999), currency } },
        ],
        exchangeRate === undefined ? {} : { header: { currency }, exchangeRate },
      );
      const notes: string[] = [];
      const leftOf = async () => {
        const gone = (await Promise.all(notes.map(linesOf))).flat();
        return (await linesOf(id)).map(
          (line) =>
            Number(line.net_amount) -
            sum(
              gone.filter((l) => l.credits_line_id === line.id),
              'net_amount',
            ),
        );
      };
      for (let round = 0; round < 6; round += 1) {
        const left = await leftOf();
        const keep = left.map((rest, i): ValuesPatch | null =>
          rest < 3 || (i !== round % 3 && random(0, 2) === 0)
            ? null
            : {
                quantity: random(1, 400) / 1_000,
                unit_price: { amount: random(1, rest), currency },
                discount_percent: random(0, 1) * 33.3,
              },
        );
        if (keep.every((line) => line === null)) continue;
        const note = await part(id, keep);
        // Of less than half a cent there is nothing to credit.
        if ((await calculated(note)).total === null) continue;
        await posted(note);
        notes.push(note);
        await taken(id, notes);
      }
      const rest = await leftOf();
      const over = await part(
        id,
        rest.map((amount) => ({
          quantity: 1,
          unit_price: { amount: amount + 1, currency },
          discount_percent: null,
        })),
      );
      expect(await refusedPost(over, id)).toEqual(
        (await linesOf(over)).map((l) => ({
          path: `lines.${l.id}`,
          code: 'credit_exceeds_line',
        })),
      );
      const last = await part(
        id,
        rest.map((amount) => ({
          quantity: 1,
          unit_price: { amount, currency },
          discount_percent: null,
        })),
      );
      await posted(last);
      notes.push(last);
      expect(notes.length).toBeGreaterThan(4);
      expect(lines).toHaveLength(3);
      await expectSettled(id, notes);
    },
    60_000,
  );

  it('with a price, a quantity or a discount lowered credits that much, and no more than is left', async () => {
    const { id } = await sale([{}, { quantity: 4 }, { quantity: 2 }]);
    const note = await part(id, [
      { unit_price: USD(4_000) },
      { quantity: 1 },
      { discount_percent: 50 },
    ]);
    expect(await posted(note)).toMatchObject({ net_total: 24_000, tax_total: 1_860 });
    expect(await invoice(id)).toMatchObject({ status: 'posted', credited_amount: 25_860 });

    const more = await part(id, [{ unit_price: USD(6_001) }, { quantity: 3 }, { quantity: -1 }]);
    const [first, , third] = (await linesOf(more)).map((l) => l.id);
    const over = [
      { path: `lines.${first}`, code: 'credit_exceeds_line' },
      { path: `lines.${third}`, code: 'credit_exceeds_line' },
    ];
    expect(await calculated(more)).toMatchObject({
      total: null,
      taxPending: false,
      breakdown: [],
      issues: over,
      lines: [{ net: null }, { net: 30_000 }, { net: null }],
    });
    expect(await refusedPost(more, id)).toEqual(over);
    await job(more);
    expect(await invoice(more)).toMatchObject({ total: null });
    expect(await taxesOf(more)).toEqual([]);
  });

  it('with a line of its own, no line, or an amount of 0 is refused', async () => {
    const { id } = await sale();
    const note = await credit(id);
    const [line] = await linesOf(note);
    const added = await us.to.line(note, { unit_price: USD(100), position: 2 });
    expect(await refusedPost(note, id)).toEqual(issue(`lines.${added}`, 'credit_line_unknown'));
    await us.to.remove('line', added);
    await us.to.change('line', line?.id as string, { unit_price: USD(0) });
    expect(await refusedPost(note, id)).toEqual(issue('total', 'credit_not_positive'));
    await us.to.change('line', line?.id as string, { quantity: 0 });
    expect(await refusedPost(note, id)).toEqual(issue(`lines.${line?.id}`, 'quantity_zero'));
    await us.to.remove('line', line?.id as string);
    expect(await refusedPost(note, id)).toEqual(issue('lines', 'no_lines'));
  });

  it('of an invoice with a free line, in full; and of one of 0, but never without a line', async () => {
    const { id } = await sale([{}, { unit_price: USD(0) }]);
    const note = await credit(id);
    await posted(note);
    await expectSettled(id, [note]);

    const free = await sale([{ unit_price: USD(0) }]);
    const empty = await part(free.id, [null]);
    expect(await refusedPost(empty, free.id)).toEqual(issue('lines', 'no_lines'));
    const whole = await credit(free.id);
    await posted(whole);
    await expectSettled(free.id, [whole]);
  });

  it('of an invoice without tax takes back its one row, with the same reason', async () => {
    const { id } = await sale([{}, { quantity: 2 }], { customer: ADDRESS.OR });
    expect(await invoice(id)).toMatchObject({ tax_calculation_ref: null });
    const first = await part(id, [{ unit_price: USD(1) }, null]);
    await posted(first);
    expect(await taxesOf(first)).toMatchObject([
      {
        tax_code: 'US_NT',
        category: 'O',
        taxable: 1,
        tax: 0,
        taxability_reason: 'us_no_sales_tax',
      },
    ]);
    const rest = await part(id, [{ unit_price: USD(9_999) }, {}]);
    await posted(rest);
    await expectSettled(id, [first, rest]);
  });
});

describe('a credit note to a buyer who was exempt', () => {
  it('repeats the exemption in its words, though the buyer is not exempt any more', async () => {
    const exempt = { ...ADDRESS.CA, tax_exempt: true };
    const { id, customer } = await sale([{ quantity: 3 }], { customer: exempt });
    await us.to.change('company', customer, { tax_exempt: false });
    const first = await part(id, [{ quantity: 1 }]);
    await posted(first);
    const last = await part(id, [{ quantity: 2 }]);
    await posted(last);
    const words = ['tax_code', 'taxability_reason', 'exemption_code', 'exemption_text', 'tax'];
    const said = async (of: string) => (await taxesOf(of)).map((row) => words.map((w) => row[w]));
    const source = await said(id);
    expect(source).toEqual([['US_EX', 'customer_exempt', 'US-EXEMPT', 'Exempt from sales tax', 0]]);
    expect([await said(first), await said(last)]).toEqual([source, source]);
    await expectSettled(id, [first, last]);
  });
});

// ---------- several at once ----------

describe('two credit notes at once', () => {
  it('never take back more than was charged: one is refused', async () => {
    for (let round = 0; round < 4; round += 1) {
      const { id } = await sale([{ quantity: 3 }]);
      const notes = [await part(id, [{ quantity: 2 }]), await part(id, [{ quantity: 2 }])];
      const both = await Promise.all(notes.map((note) => postUs(us.admin, { id: note })));
      const refusals = both.flatMap(({ refused }) => (refused === null ? [] : [refused]));
      expect(refusals).toEqual([[expect.objectContaining({ code: 'credit_exceeds_line' })]]);
      expect(await invoice(id)).toMatchObject({ status: 'posted', credited_amount: 21_550 });
      const won = notes[both.findIndex(({ refused }) => refused === null)] as string;
      const last = await part(id, [{ quantity: 1 }]);
      await posted(last);
      await expectSettled(id, [won, last]);
    }
    expect(us.provider.calls).toEqual([]);
  }, 60_000);

  it('that both fit are both posted: the second is worked out again under the lock', async () => {
    for (let round = 0; round < 6; round += 1) {
      const { id } = await sale([{ quantity: 3, unit_price: USD(333) }]);
      const notes = [await part(id, [{ quantity: 1 }]), await part(id, [{ quantity: 2 }])];
      const both = await Promise.all(notes.map((note) => postUs(us.admin, { id: note })));
      expect(both.map(({ refused }) => refused)).toEqual([null, null]);
      await expectSettled(id, notes);
    }
  }, 60_000);

  it('locks the document with the lower id first', async () => {
    const { id } = await sale();
    const note = await credit(id);
    const [lower, higher] = [id, note].sort() as [string, string];
    const lock = 'select id from tenant.rt_invoice where id = $1::uuid for update';
    const { waiting, free } = await whileHeld(tenantId, lock, [lower], async (held) => {
      const waiting = postUs(us.admin, { id: note });
      await held.waiter();
      return { waiting, free: await errorOf(() => sql(tenantId, `${lock} nowait`, [higher])) };
    });
    expect((await waiting).refused).toBeNull();
    expect(free).toBe('no error was thrown');
  });
});

describe('a credit note with a lower id than its invoice', () => {
  /** A credit note that was made before the invoice it credits: only a test can make one. */
  async function earlierNote(): Promise<{ id: string; note: string }> {
    const first = await sale();
    const note = await credit(first.id);
    const second = await us.draft(ADDRESS.CA, [{}], { customer: first.customer });
    expect((await postUs(us.admin, { id: second.id })).refused).toBeNull();
    us.provider.calls.length = 0;
    await sql(
      tenantId,
      `with allowed as (select set_config('erp.document_write', 'on', true)),
            line as (update tenant.rt_invoice_line set credits_line_id = $3::uuid
                       from allowed where invoice_id = $1::uuid)
       update tenant.rt_invoice set credits_id = $2::uuid from allowed where id = $1::uuid`,
      [note, second.id, second.lines[0]],
      true,
    );
    expect(note < second.id).toBe(true);
    return { id: second.id, note };
  }

  it('is locked before it: who takes both in the order of their ids never meets a deadlock', async () => {
    const { id, note } = await earlierNote();
    const lock = 'select id from tenant.rt_invoice where id = $1::uuid for update';
    const waiting = await inTenant('admin', 'tenant', tenantId, async (c) => {
      await c.query(lock, [note]);
      const [own] = (await c.query('select pg_backend_pid() as pid')) as { pid: number }[];
      const posting = postUs(us.admin, { id: note });
      await expect
        .poll(
          async () =>
            (
              await c.query(
                'select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid))',
                [own?.pid],
              )
            ).length,
          { timeout: 10_000 },
        )
        .toBe(1);
      // Held by the posting already, this would be the deadlock.
      await c.query(lock, [id]);
      return { posting };
    });
    expect((await waiting.posting).refused).toBeNull();
    await expectSettled(id, [note]);
  });
});

describe('a credit note beside a payment of its invoice', () => {
  it('both count, in whatever order they come', async () => {
    for (let round = 0; round < 4; round += 1) {
      const { id } = await sale([{ quantity: 2 }]);
      const note = await part(id, [{ quantity: 1 }]);
      const pay = () =>
        recordPayment(
          us.admin,
          {
            documentId: id,
            paidOn: ISSUED,
            amount: USD(10_000),
            method: 'bank',
            commandId: newId(),
          },
          NOON,
        );
      const [{ refused }] = await Promise.all([postUs(us.admin, { id: note }), pay()]);
      expect(refused).toBeNull();
      expect(await invoice(id)).toMatchObject({
        status: 'posted',
        total: 21_550,
        credited_amount: 10_775,
        paid_amount: 10_000,
        open_amount: 775,
        payment_state: 'partial',
      });
      await posted(await part(id, [{ quantity: 1 }]));
      // Everything is credited, and what was paid is owed back.
      expect(await invoice(id)).toMatchObject({
        status: 'reversed',
        credited_amount: 21_550,
        open_amount: -10_000,
      });
    }
  }, 60_000);
});

// ---------- what is not looked at ----------

describe('a credit note goes by what is stored', () => {
  it('while the provider is down, and after the feature was switched off', async () => {
    const { id } = await sale([{ quantity: 2 }]);
    us.provider.answer = down;
    const first = await part(id, [{ quantity: 1 }]);
    await posted(first);
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      const last = await part(id, [{ quantity: 1 }]);
      await posted(last);
      await expectSettled(id, [first, last]);
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
  });

  it('after the account changed, the registration ended and the products got other taxes', async () => {
    const legal_entity = await us.american(['CA']);
    const product = await us.product(null);
    const { id } = await sale([{ product }], { header: { legal_entity } });
    const account = await providerAccount(us.w.ws.db, legal_entity);
    await setProviderAccount(us.w.ctx, {
      legalEntityId: legal_entity,
      accountRef: 'acct_anotherOne0002',
      expectedVersion: account?.version ?? 0,
    });
    const [registration] = await listRegistrations(us.w.ws.db, legal_entity);
    if (registration === undefined) throw new Error('the company is registered');
    await updateRegistration(us.w.ctx, {
      id: registration.id,
      validTo: '2026-01-31',
      expectedVersion: registration.version,
    });
    await us.to.change('product', product, { kind: 'service' });
    const note = await credit(id);
    expect(await posted(note)).toMatchObject({ tax_total: 775, tax_account_ref: null });
    await expectSettled(id, [note]);
  });

  it('after the pack of the company changed its engine and its codes', async () => {
    const { id } = await sale([{}, {}]);
    const first = await part(id, [{}, null]);
    await posted(first);
    usePacks('us', FIXTURE_PACKS.xa.tax);
    expect(await calculated(await credit(id))).toMatchObject({
      issues: [{ code: 'credit_exceeds_line' }],
    });
    const last = await part(id, [null, {}]);
    await posted(last);
    await expectSettled(id, [first, last]);
  });

  it('an invoice taxed by our own rules is credited by them after its company got a provider', async () => {
    usePacks('xa', FIXTURE_PACKS.xa.tax);
    const { id: legal_entity } = await us.w.addEntity({ country: 'XA', baseCurrency: 'SEK' });
    await applyPack(us.w.ctx, { legalEntityId: legal_entity });
    const { id } = await us.to.draft({ legal_entity, buyer_name: 'Kim Berg' }, [{ quantity: 2 }]);
    expect((await post(us.admin, { id })).refused).toBeNull();
    usePacks('xa', PACKS.find((pack) => pack.id === 'us')?.tax);

    const first = await part(id, [{ quantity: 1 }]);
    const said = await calculated(first);
    expect(said).toMatchObject({ total: 12_000, taxTotal: 2_000, issues: [] });
    expect(said.taxPending).toBeUndefined();
    await job(first);
    expect(await taxesOf(first)).toMatchObject([{ rate: 20, tax: 2_000, line_id: null }]);
    expect((await post(us.admin, { id: first })).refused).toBeNull();
    const last = await part(id, [{ quantity: 1 }]);
    expect((await post(us.admin, { id: last })).refused).toBeNull();
    expect(await invoice(id)).toMatchObject({ status: 'reversed', credited_amount: 24_000 });
    expect(us.provider.calls).toEqual([]);
  });

  it('an invoice posted before a line named the one it credits: a posted EU one, and its credit', async () => {
    const own = await invoicingWorkspace(templateBefore1540(us.w.ws.pin.templateId));
    const admin = await memberOf(own, templateRole('admin'));
    const { invoice: type, line } = requireInvoicingTypes(admin.schema);
    expect([columns(type).buyer_region, columns(line).credits_line_id]).toEqual([
      undefined,
      undefined,
    ]);
    const to = documentMaker(own, admin);
    const { id } = await to.draft({ legal_entity: await to.sweden(), buyer_name: 'Kim Berg' });
    expect((await post(admin, { id })).refused).toBeNull();
    const note = await credit(id, admin);
    expect(await calculated(note, admin)).toMatchObject({ total: 12_500, issues: [] });
    expect((await post(admin, { id: note })).refused).toBeNull();
    expect(await storedInvoice(own.ws.tenantId, note)).toMatchObject({
      status: 'posted',
      total: 12_500,
      buyer_name: 'Kim Berg',
      buyer_region: null,
    });
    expect(await storedRows(own.ws.tenantId, 'rt_invoice_line', note)).toMatchObject([
      { credits_line_id: null },
    ]);
    expect(await storedInvoice(own.ws.tenantId, id)).toMatchObject({ status: 'reversed' });
  }, 120_000);

  it('a Swedish line names the one it credits too, and copies no ship-to', async () => {
    const header = { legal_entity: await us.to.sweden(), buyer_name: 'Kim', buyer_region: 'Skåne' };
    const { id, lines } = await us.to.draft(header);
    expect((await post(us.admin, { id })).refused).toBeNull();
    // Who may not see the ship-to makes such a note as before.
    const blind = await us.member(adminWithout({ invoice: ['buyer_region'] }));
    const note = await credit(id, blind);
    expect(await linesOf(note)).toMatchObject([{ credits_line_id: lines[0] }]);
    expect((await post(blind, { id: note })).refused).toBeNull();
    expect(await invoice(note)).toMatchObject({ status: 'posted', buyer_region: null });
  });

  it('a workspace that took the fields of a provider`s tax away again is told so', async () => {
    const { id } = await sale();
    const note = await credit(id);
    const schema = structuredClone(us.admin.schema) as InvoicingContext['schema'];
    const gone = schema.types
      .find((type) => type.id === TYPES.tax)
      ?.fields.find((f) => f.column === 'line_id');
    if (gone === undefined) throw new Error('the tax rows have a line');
    delete (gone as { column?: string }).column;
    expect(await calculated(note, { ...us.admin, schema })).toMatchObject({
      total: null,
      issues: issue('legalEntityId', 'invoicing_not_upgraded'),
    });
  });
});

// ---------- the buyer ----------

describe('the ship-to of a credit note', () => {
  it('is the one of the invoice, though the customer moved to another state', async () => {
    const { id, customer } = await sale();
    await us.to.change('company', customer, ADDRESS.NY);
    const note = await credit(id);
    const CA = {
      buyer_country: 'US',
      buyer_line1: '1 Pier',
      buyer_city: 'Bayside',
      buyer_region: 'CA',
      buyer_postal_code: '94110',
    };
    expect(await invoice(note)).toMatchObject(CA);
    // Emptied by hand it is the invoice's again; a street may be corrected.
    await us.to.change('invoice', note, { buyer_region: null, buyer_line1: '1 Pier Rd' });
    expect(await posted(note)).toMatchObject({ ...CA, buyer_line1: '1 Pier Rd', tax_total: 775 });
  });

  it('may not be another state, also where the invoice names none', async () => {
    const { id } = await sale();
    const note = await credit(id);
    await us.to.change('invoice', note, { buyer_region: 'NY' });
    const moved = issue('buyer_region', 'credit_mismatch');
    const said = await calculated(note);
    expect(said).toMatchObject({ issues: moved, total: null, lines: [{ net: 10_000 }] });
    expect(await refusedPost(note, id)).toEqual(moved);
  });

  it('stays empty where the invoice says nothing', async () => {
    const own = {
      buyer_line1: '1 Pier',
      buyer_city: 'Bayside',
      buyer_region: 'CA',
      buyer_postal_code: '94110',
    };
    // Its country is empty, as the invoice was posted; the customer has one.
    const { id } = await sale([{}], { customer: ADDRESS.NY, header: own });
    expect(await invoice(id)).toMatchObject({ ...own, buyer_country: null });
    const note = await credit(id);
    expect(await invoice(note)).toMatchObject({ ...own, buyer_country: null });
    expect(await posted(note)).toMatchObject({ ...own, buyer_country: null });
    const abroad = await sale([{}], { customer: { country: 'BR' } });
    const other = await credit(abroad.id);
    expect(await posted(other)).toMatchObject({ buyer_country: 'BR', buyer_region: null });
    const typed = await sale([{}], { customer: { country: 'BR' } });
    const third = await credit(typed.id);
    await us.to.change('invoice', third, { buyer_region: 'CA' });
    expect(await refusedPost(third, typed.id)).toEqual(issue('buyer_region', 'credit_mismatch'));
  });
});

// ---------- what a caller may see ----------

describe('what the caller may not see', () => {
  it('a hidden state is not copied, and no figure or refusal rests on it', async () => {
    const { id } = await sale([{ quantity: 2 }]);
    const blind = await us.member(adminWithout({ invoice: ['buyer_region'] }));
    expect(refusal(await errorOf(() => credit(id, blind)))).toBe('FORBIDDEN');
    for (const hidden of ['buyer_line1', 'buyer_city', 'buyer_postal_code', 'buyer_country']) {
      const other = await us.member(adminWithout({ invoice: [hidden] }));
      expect(refusal(await errorOf(() => credit(id, other))), hidden).toBe('FORBIDDEN');
    }
    const note = await credit(id);
    expect(refusal(await errorOf(() => calculated(note, blind)))).toBe('FORBIDDEN');
    await us.to.change('invoice', note, { buyer_region: 'NY' });
    expect(await refusedPost(note, id, blind)).toEqual(issue('id', 'hidden_field'));
    await us.to.change('invoice', note, { buyer_region: 'CA' });
    // It stops no sound credit note.
    expect((await postUs(blind, { id: note })).refused).toBeNull();
  });

  it('what is left of a line is not told to whom another credit note or its lines are hidden', async () => {
    const { id } = await sale([{ quantity: 2 }]);
    await posted(await part(id, [{ quantity: 1 }]));
    const over = await credit(id);
    const blind = await us.member(adminWithout({ line: ['credits_line'] }));
    expect(refusal(await errorOf(() => calculated(over, blind)))).toBe('FORBIDDEN');
    expect(await refusedPost(over, id, blind)).toEqual(issue('id', 'hidden_field'));
  });
});

describe('the total the poster was shown', () => {
  it('is held to what is left under the lock', async () => {
    const { id } = await sale();
    const note = await credit(id);
    const { refused } = await postUs(us.admin, { id: note, expectedTotal: USD(10_774) });
    expect(refused).toEqual({ conflict: 'stale_version' });
    const { header } = await postUs(us.admin, { id: note, expectedTotal: USD(10_775) });
    expect(header).toMatchObject({ status: 'posted' });
    await expectStoredBalance(tenantId, note);
  });
});
