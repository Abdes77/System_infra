// The whole of invoicing as one walk (step T15IS16; docs/design/part-15.md 4.6; Q15.60 to Q15.74):
// from a workspace as provisioned to a paid, a credited and a refunded invoice, on the shipped CRM
// template and the shipped Swedish pack. Everything is asked through the procedures a client calls
// and done by them or by the jobs they start; the database is read by nobody but the helper that
// checks the base amounts of each posting. Single rules are in the other files of this folder.
//
// The amounts are worked out by hand, in minor units, from the rates the packs give for 15 June
// 2026: Sweden 25 % (`S25`) and 12 % (`S12`), Germany 19 % (`OSS_DE_STD`). A tax row is its lines'
// nets times the rate, halves away from zero.
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ensureDefaultEntity } from '@erp/records/entities';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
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
import { fieldId, postByCall, TYPES, type TypeName, valuesOf } from './support.ts';

interface Row {
  id: string;
  version: number;
  values: Record<string, unknown>;
}
interface Figures {
  currency: string;
  lines: { id: string; net: number | null; taxCode: string | null; reason: string | null }[];
  breakdown: {
    category: string;
    rate: string;
    taxCode: string | null;
    taxable: number;
    tax: number;
    exemptionText: string | null;
  }[];
  netTotal: number | null;
  taxTotal: number | null;
  total: number | null;
  issues: Issue[];
}
interface Issue {
  path: string;
  code: string;
}
interface Entity {
  id: string;
  version: number;
}
interface Counters {
  counters: { fieldId: string; scope: string; nextValue: number }[];
}
interface Payment {
  id: string;
  voidedAt: string | null;
  createdBy: string | null;
}
type Values = Record<string, unknown>;

const DAY = '2026-06-15';
const LOCKED_THROUGH = '2026-06-30';
/** The fixture of VIES calls a number valid that ends in an even digit. */
const GERMAN = 'DE123456788';
const FEATURES = {
  'invoicing.core': true,
  'finance.tax': true,
  'finance.periods': true,
  'money.entities': true,
  'money.packs': true,
  'money.currencies': true,
  'audit.log': true,
};
const seedActor = { userId: null, staffId: null, requestId: 'test.invoicing.integration' };
const SEK = (amount: number) => ({ amount, currency: 'SEK' });
const EUR = (amount: number) => ({ amount, currency: 'EUR' });
const issue = (path: string, code: string): Issue[] => [{ path, code }];

/** The calls of one member, from a browser of their own: no two share a client or its caches. */
function clientOf(ws: Workspace, member: Member) {
  const client = testApp().as(member.session, ws.host);
  const call = <T>(path: string, input?: unknown) => answer<T>(client.call(path, input));
  /** The answer of a call that must be a 200. */
  async function ok<T>(path: string, input?: unknown): Promise<T> {
    const res = await call<T>(path, input);
    expect(res.status, `${member.role} ${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  }
  /** The refusal of a call: its code, and its issues or its reason. */
  async function no(path: string, input?: unknown): Promise<unknown[]> {
    return refusalOf(await call(path, input));
  }
  const get = (type: TypeName, id: string) => ok<Row>('records.get', { typeId: TYPES[type], id });
  const calculate = (id: string) => ok<Figures>('invoicing.documents.calculate', { id });
  const post = (id: string, input: Values) =>
    postByCall(ws.tenantId, { call }, { id, commandId: newId(), ...input });
  return {
    call,
    ok,
    no,
    get,
    calculate,
    make: async (type: TypeName, values: Values) =>
      (
        await ok<Row>('records.create', {
          typeId: TYPES[type],
          values: valuesOf(type, values as never),
        })
      ).id,
    change: async (type: TypeName, id: string, values: Values) =>
      ok<Row>('records.update', {
        typeId: TYPES[type],
        id,
        expectedVersion: (await get(type, id)).version,
        values: valuesOf(type, values as never),
      }),
    remove: async (type: TypeName, id: string) =>
      ok('records.remove', {
        typeId: TYPES[type],
        id,
        expectedVersion: (await get(type, id)).version,
      }),
    /** The rows of a line type of the invoice, as the member may see them. */
    rows: async (type: 'line' | 'tax', id: string) =>
      (
        await ok<{ rows: Row[] }>('records.list', {
          typeId: TYPES[type],
          filter: {
            v: 1,
            root: { op: 'eq', left: { field: fieldId(type, 'invoice') }, right: { value: id } },
          },
        })
      ).rows,
    /** Posts as a screen does: with the version and the total that were just read. */
    async post(id: string): Promise<Row> {
      const { currency, total, issues } = await calculate(id);
      expect(issues).toEqual([]);
      const { version } = await get('invoice', id);
      const res = await post(id, {
        expectedVersion: version,
        expectedTotal: { amount: total, currency },
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Row;
    },
    /** What a posting that is refused answers. */
    async noPost(id: string, over: Values = {}): Promise<unknown[]> {
      const { version } = await get('invoice', id);
      return refusalOf(await post(id, { expectedVersion: version, ...over }));
    },
  };
}
type Client = ReturnType<typeof clientOf>;

function refusalOf({ status, data }: { status: number; data: unknown }): unknown[] {
  const { code, data: more } = data as {
    code: string;
    data?: { issues?: Issue[]; reason?: string };
  };
  const issues = more?.issues?.map(({ path, code: why }) => ({ path, code: why }));
  return [status, code, ...(issues ? [issues] : []), ...(more?.reason ? [more.reason] : [])];
}
const invalid = (path: string, code: string) => [422, 'VALIDATION', issue(path, code)];
const STALE = [409, 'CONFLICT', 'stale_version'];
const NOT_FOUND = [404, 'NOT_FOUND'];
const FORBIDDEN = [403, 'FORBIDDEN'];

/** The values of a record by the keys of the template, those named only. */
const picked = (type: TypeName, row: Row, keys: string[]) =>
  Object.fromEntries(keys.map((key) => [key, row.values[fieldId(type, key)] ?? null]));
const numberOf = (row: Row) => row.values[fieldId('invoice', 'number')] as string;
/** `<category> <rate> <taxable> <tax>` of each row, sorted. */
const taxOf = ({ breakdown }: Figures) =>
  breakdown.map((r) => `${r.category} ${r.rate} ${r.taxable} ${r.tax}`).sort();
const totalsOf = ({ netTotal, taxTotal, total }: Figures) => [netTotal, taxTotal, total];

/** What a run may end with: `skipped` is a job whose feature is off, `again` one that goes on. */
const WELL = ['done', 'skipped', 'again'];
/** Runs the jobs of the workspace, those of every part; none may fail, and invoicing's are done. */
async function settle({ tenantId }: Workspace): Promise<void> {
  const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
  expect(ran.filter(({ outcome }) => !WELL.includes(outcome))).toEqual([]);
  const own = ran.filter(({ job }) => job.startsWith('invoicing.'));
  expect(own.length).toBeGreaterThan(0);
  expect(own.filter(({ outcome }) => outcome !== 'done')).toEqual([]);
}

let a: Workspace;
let b: Workspace;
let first = '';
let firstOfB = '';

/** A workspace as provisioning makes it: the CRM template and a company without a country. */
async function provisioned(): Promise<{ ws: Workspace; company: string }> {
  const ws = await crmWorkspace();
  const { id } = await ensureDefaultEntity(ws.db, seedActor, { name: 'Nordic AB' });
  await overrideFeatures(ws.tenantId, FEATURES);
  return { ws, company: id };
}

beforeAll(async () => {
  [{ ws: a, company: first }, { ws: b, company: firstOfB }] = await Promise.all([
    provisioned(),
    provisioned(),
  ]);
}, 180_000);
beforeEach(() => {
  // As an operator sets it: nobody asks the real VIES, whatever the shell has set.
  vi.stubEnv('VIES_SOURCE', 'fixture');
  resetJobs();
  registerServerJobs();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  resetJobs();
  await closeJobsHarness();
});

/** Moves the provisioned company, which has no country, to Sweden. */
async function toSweden(admin: Client, id: string): Promise<void> {
  const { entities } = await admin.ok<{ entities: Entity[] }>('money.entities.list');
  await admin.ok('money.entities.update', {
    id,
    expectedVersion: entities.find((e) => e.id === id)?.version,
    patch: {
      country: 'SE',
      baseCurrency: 'SEK',
      vatNumber: 'SE556012579001',
      legalName: 'Nordic Aktiebolag',
    },
  });
}

describe('invoicing, from an empty workspace to a paid and a credited invoice', () => {
  it('walks through every stage with what a client can call', async () => {
    let admin = clientOf(a, a.members.admin);
    const entity = (over: Values) =>
      admin.ok<Entity>('money.entities.create', { baseCurrency: 'SEK', ...over });

    // ---------- 1. Before anything is set up ----------
    expect(await admin.no('money.numbering.list')).toEqual(NOT_FOUND);
    await overrideFeatures(a.tenantId, { 'money.numbering': true });
    admin = clientOf(a, a.members.admin);
    await admin.ok('money.numbering.list');

    const early = await admin.make('invoice', { issue_date: DAY, buyer_name: 'Kim Berg' });
    await admin.make('line', {
      invoice: early,
      description: 'Screws',
      quantity: 1,
      unit_price: SEK(100),
    });
    const calculation = (id: string) => admin.no('invoicing.documents.calculate', { id });
    expect(await calculation(early)).toEqual(invalid('legalEntityId', 'entity_country_missing'));
    await toSweden(admin, first);
    expect(await calculation(early)).toEqual(invalid('legalEntityId', 'pack_not_applied'));
    expect(await admin.noPost(early)).toEqual(invalid('legalEntityId', 'pack_not_applied'));
    const { id: french } = await entity({ code: 'FR1', name: 'Sud SARL', country: 'FR' });
    await admin.change('invoice', early, { legal_entity: french });
    expect(await calculation(early)).toEqual(invalid('legalEntityId', 'no_country_pack'));
    // The job leaves such a draft without figures and ends well.
    await settle(a);
    expect(picked('invoice', await admin.get('invoice', early), ['total', 'number'])).toEqual({
      total: null,
      number: null,
    });

    // ---------- 2. An admin sets the company up and hands the roles out ----------
    await admin.ok('money.packs.apply', { legalEntityId: first });
    await admin.ok('finance.tax.settings.set', {
      legalEntityId: first,
      expectedVersion: 1,
      offeredCodes: ['S25', 'S12'],
      defaultSalesCode: 'S25',
    });
    await admin.ok('invoicing.settings.set', {
      legalEntityId: first,
      patch: {
        ocr: true,
        paymentTermsDays: 14,
        accounts: [{ kind: 'bankgiro', account: '5050-1055' }],
      },
    });
    const roles = (member: Member, roleId: string) =>
      admin.ok('members.setRoles', { userId: member.userId, roleIds: [roleId] });
    await roles(a.mover, objectOf('role', 'finance').id);
    await roles(a.members.limited, ROLE_IDS.sales);
    const finance = clientOf(a, a.mover);
    const sales = clientOf(a, a.members.limited);

    // ---------- 3. A draft at home, its figures, its posting ----------
    const swedish = await sales.make('company', { name: 'Hamnhandel AB', country: 'SE' });
    const goods = { name: 'Screws', unit_price: SEK(3335), tax_code: 'S25', kind: 'goods' };
    // Who sells reads the products and makes none.
    expect(
      await sales.no('records.create', {
        typeId: TYPES.product,
        values: valuesOf('product', goods),
      }),
    ).toEqual(FORBIDDEN);
    const screws = await finance.make('product', goods);
    const meal = await finance.make('product', {
      name: 'Lunch',
      unit_price: SEK(4109),
      tax_code: 'S12',
      kind: 'goods',
    });
    const work = await finance.make('product', {
      name: 'Assembly',
      unit_price: SEK(95_000),
      kind: 'service',
    });
    const draft = async (who: Client, header: Values, lines: Values[]) => {
      const id = await who.make('invoice', { issue_date: DAY, ...header });
      const made: string[] = [];
      for (const [i, line] of lines.entries()) {
        made.push(
          await who.make('line', { invoice: id, position: i + 1, description: 'Line', ...line }),
        );
      }
      return { id, lines: made };
    };
    const home = await draft(sales, { customer: swedish }, [
      { product: screws, supply: 'goods', quantity: 3, unit_price: SEK(3335) },
      { product: meal, supply: 'goods', quantity: 2.5, unit_price: SEK(4109) },
      { product: work, quantity: 1.5, unit_price: SEK(95_000), discount_percent: 10 },
    ]);
    // 3 x 33.35 = 100.05; 2.5 x 41.09 = 102.725; 1.5 x 950.00 less 10 % = 1,282.50.
    // 25 % of 1,382.55 = 345.6375; 12 % of 102.73 = 12.3276.
    const shown = await sales.calculate(home.id);
    expect(shown.issues).toEqual([]);
    expect(shown.lines.map((l) => [l.net, l.taxCode])).toEqual([
      [10_005, 'S25'],
      [10_273, 'S12'],
      [128_250, 'S25'],
    ]);
    expect(taxOf(shown)).toEqual(['S 12 10273 1233', 'S 25 138255 34564']);
    expect(totalsOf(shown)).toEqual([148_528, 35_797, 184_325]);
    await settle(a);
    const AMOUNTS = ['net_total', 'tax_total', 'total'];
    const stored = await finance.get('invoice', home.id);
    expect(picked('invoice', stored, AMOUNTS)).toEqual({
      net_total: SEK(148_528),
      tax_total: SEK(35_797),
      total: SEK(184_325),
    });
    const taxRows = async (who: Client, id: string) =>
      (await who.rows('tax', id))
        .map((row) => picked('tax', row, ['category', 'rate', 'taxable', 'tax']))
        .map(({ category, rate, taxable, tax }) =>
          [category, rate, ...[taxable, tax].map((m) => (m as { amount: number }).amount)].join(
            ' ',
          ),
        )
        .sort();
    expect(await taxRows(finance, home.id)).toEqual(taxOf(shown));

    expect(await sales.noPost(home.id)).toEqual(FORBIDDEN);
    // Finance has the figures on screen when sales orders one piece more. The job has not run, so
    // the version still fits; the total tells that it is another invoice by now.
    await sales.change('line', home.lines[0] as string, { quantity: 4 });
    expect((await finance.get('invoice', home.id)).version).toBe(stored.version);
    expect(await finance.noPost(home.id, { expectedTotal: SEK(184_325) })).toEqual(STALE);
    // 4 x 33.35 = 133.40; 25 % of 1,415.90 = 353.975.
    expect(totalsOf(await finance.calculate(home.id))).toEqual([151_863, 36_631, 188_494]);
    const posted = await finance.post(home.id);
    // The digits of the number and the check digit of the Luhn sum: 1 x 2, 6 x 2 = 12 = 1 + 2, 2,
    // 2 x 2 (every second digit from the right doubled) make 9, so 1 fills up to 10.
    const HEADER = ['status', 'number', 'payment_reference', 'payment_account', 'due_date'];
    expect(picked('invoice', posted, HEADER)).toEqual({
      status: 'posted',
      number: 'INV-2026-000001',
      payment_reference: '20260000011',
      payment_account: 'bankgiro:50501055',
      due_date: '2026-06-29',
    });
    expect(
      picked('invoice', posted, [...AMOUNTS, 'total_base', 'open_amount', 'payment_state']),
    ).toEqual({
      net_total: SEK(151_863),
      tax_total: SEK(36_631),
      total: SEK(188_494),
      total_base: SEK(188_494),
      open_amount: SEK(188_494),
      payment_state: 'open',
    });
    expect(picked('invoice', posted, ['buyer_name', 'seller_name', 'exchange_rate'])).toEqual({
      buyer_name: 'Hamnhandel AB',
      seller_name: 'Nordic Aktiebolag',
      exchange_rate: 1,
    });
    // Another member, another browser: the same document, and nobody changes it any more.
    const other = clientOf(a, a.members.sales);
    expect((await other.get('invoice', home.id)).values).toEqual(posted.values);
    expect(totalsOf(await other.calculate(home.id))).toEqual([151_863, 36_631, 188_494]);
    expect(
      await finance.no('records.update', {
        typeId: TYPES.line,
        id: home.lines[0],
        expectedVersion: (await finance.get('line', home.lines[0] as string)).version,
        values: valuesOf('line', { quantity: 1 }),
      }),
    ).toEqual(invalid(fieldId('line', 'quantity'), 'document_posted'));
    // A viewer reads the document and sees no amount of it.
    const viewer = clientOf(a, a.members.viewer);
    const seen = await viewer.get('invoice', home.id);
    expect(picked('invoice', seen, ['number', 'total'])).toEqual({
      number: 'INV-2026-000001',
      total: null,
    });
    expect(await viewer.no('invoicing.documents.calculate', { id: home.id })).toEqual(FORBIDDEN);

    // ---------- 4. Buyers in Germany ----------
    const hafen = await sales.make('company', {
      name: 'Hafen Handel GmbH',
      country: 'DE',
      vat_number: GERMAN,
    });
    const toFirm = await draft(sales, { customer: hafen }, [
      { product: screws, supply: 'goods', quantity: 2, unit_price: SEK(3335) },
      { product: work, quantity: 1, unit_price: SEK(95_000) },
    ]);
    // A draft goes by the stored checks; until one is there it names the question.
    expect((await sales.calculate(toFirm.id)).issues).toEqual(
      toFirm.lines.map((id) => ({ path: `lines.${id}`, code: 'vat_number_unchecked' })),
    );
    await sales.ok('finance.vat.check', { vatNumber: GERMAN, legalEntityId: first });
    const checked = await sales.calculate(toFirm.id);
    expect(checked.lines.map((l) => l.reason)).toEqual(['intra_eu_goods', 'reverse_charge']);
    expect(taxOf(checked)).toEqual(['AE 0 95000 0', 'K 0 6670 0']);
    expect(numberOf(await finance.post(toFirm.id))).toBe('INV-2026-000002');
    const exempt = (await finance.rows('tax', toFirm.id)).map((row) =>
      picked('tax', row, ['category', 'exemption_code', 'exemption_text']),
    );
    expect(exempt).toHaveLength(2);
    expect(exempt).toEqual(
      expect.arrayContaining([
        {
          category: 'AE',
          exemption_code: 'VATEX-EU-AE',
          exemption_text: 'Reverse charge',
        },
        {
          category: 'K',
          exemption_code: 'VATEX-EU-IC',
          exemption_text: 'Intra-Community supply of goods, Article 138 of the VAT Directive',
        },
      ]),
    );

    const parcel = await draft(sales, { buyer_name: 'Erika Mustermann', buyer_country: 'DE' }, [
      { product: screws, supply: 'goods', quantity: 3, unit_price: SEK(3335) },
    ]);
    // 25 % of 100.05 = 25.0125, and with the one-stop shop 19 % = 19.0095.
    expect(taxOf(await sales.calculate(parcel.id))).toEqual(['S 25 10005 2501']);
    await admin.ok('finance.tax.registrations.create', {
      legalEntityId: first,
      country: 'SE',
      scheme: 'oss',
      validFrom: '2026-01-01',
    });
    const shipped = await sales.calculate(parcel.id);
    expect(shipped.lines.map((l) => [l.taxCode, l.reason])).toEqual([['OSS_DE_STD', 'oss']]);
    expect(taxOf(shipped)).toEqual(['S 19 10005 1901']);
    expect(numberOf(await finance.post(parcel.id))).toBe('INV-2026-000003');

    await settle(a);

    // ---------- 5. Euros: payments, credit notes, a refund, a void ----------
    const PAID = ['paid_amount', 'credited_amount', 'open_amount', 'payment_state', 'status'];
    const state = async (id: string) => {
      const values = picked('invoice', await finance.get('invoice', id), PAID);
      return Object.values(values).map((v) => (v as { amount?: number }).amount ?? v);
    };
    const euro = await draft(sales, { customer: swedish, currency: 'EUR' }, [
      { product: screws, supply: 'goods', quantity: 4, unit_price: EUR(1234) },
      { product: meal, supply: 'goods', quantity: 7, unit_price: EUR(333) },
    ]);
    // 49.36 and 23.31; 25 % = 12.34, 12 % = 2.7972.
    expect(taxOf(await sales.calculate(euro.id))).toEqual(['S 12 2331 280', 'S 25 4936 1234']);
    expect(await finance.noPost(euro.id)).toEqual(invalid('exchangeRate', 'no_rate'));
    await admin.ok('money.rates.set', { base: 'EUR', quote: 'SEK', day: DAY, rate: '11.2485' });
    const inEuro = await finance.post(euro.id);
    // Each row at 11.2485: 55,522.596; 13,880.649; 26,220.2535; 3,149.58.
    const BASE = ['number', 'exchange_rate', 'total', 'net_total_base', 'tax_total_base'];
    expect(picked('invoice', inEuro, [...BASE, 'total_base'])).toEqual({
      number: 'INV-2026-000004',
      exchange_rate: 11.2485,
      total: EUR(8781),
      net_total_base: SEK(55_523 + 26_220),
      tax_total_base: SEK(13_881 + 3150),
      total_base: SEK(98_774),
    });

    const pay = (amount: number, over: Values = {}) => ({
      documentId: euro.id,
      paidOn: '2026-07-01',
      amount: EUR(amount),
      method: 'bank',
      commandId: newId(),
      ...over,
    });
    const record = (input: Values) => finance.ok<Payment>('invoicing.payments.record', input);
    expect(await sales.no('invoicing.payments.record', pay(3000))).toEqual(FORBIDDEN);
    const part = pay(3000);
    const paidPart = await record(part);
    // Sent again after a lost answer it is the same payment.
    expect((await record(part)).id).toBe(paidPart.id);
    expect(await state(euro.id)).toEqual([3000, 0, 5781, 'partial', 'posted']);

    /** The draft of a credit note with these quantities, line by line; 0 takes the line out. */
    const credit = async (id: string, quantities: number[]) => {
      const made = await finance.ok<{ id: string }>('invoicing.documents.credit', {
        id,
        commandId: newId(),
      });
      await finance.change('invoice', made.id, { issue_date: DAY });
      const place = (row: Row) => row.values[fieldId('line', 'position')] as number;
      const lines = (await finance.rows('line', made.id)).sort((x, y) => place(x) - place(y));
      expect(lines).toHaveLength(quantities.length);
      for (const [i, quantity] of quantities.entries()) {
        const line = (lines[i] as Row).id;
        if (quantity === 0) await finance.remove('line', line);
        else await finance.change('line', line, { quantity });
      }
      return made.id;
    };
    const some = await credit(euro.id, [1, 2]);
    // 25 % of 12.34 = 3.085; 12 % of 6.66 = 0.7992.
    const firstNote = await finance.calculate(some);
    expect(taxOf(firstNote)).toEqual(['S 12 666 80', 'S 25 1234 309']);
    const note = await finance.post(some);
    // At the rate of the invoice: 13,880.649; 3,475.7865; 7,491.501; 899.88.
    expect(picked('invoice', note, ['kind', 'number', 'credits', 'total', 'total_base'])).toEqual({
      kind: 'credit_note',
      number: 'INV-2026-000005',
      credits: euro.id,
      total: EUR(2289),
      total_base: SEK(13_881 + 3476 + 7492 + 900),
    });
    expect(await state(euro.id)).toEqual([3000, 2289, 3492, 'partial', 'posted']);
    await settle(a);
    // The jobs change nothing of a posted document.
    expect((await finance.get('invoice', some)).values).toEqual(note.values);
    expect(await finance.no('invoicing.payments.record', pay(3493))).toEqual(
      invalid('amount', 'overpayment'),
    );
    await record(pay(3492));
    expect(await state(euro.id)).toEqual([6492, 2289, 0, 'paid', 'posted']);

    // The rest: 25 % of 37.02 is 9.255, but only 12.34 - 3.09 is left of that tax.
    const rest = await credit(euro.id, [3, 5]);
    expect(taxOf(await finance.calculate(rest))).toEqual(['S 12 1665 200', 'S 25 3702 925']);
    const lastNote = await finance.post(rest);
    expect(picked('invoice', lastNote, ['number', 'total', 'total_base'])).toEqual({
      number: 'INV-2026-000006',
      total: EUR(6492),
      total_base: SEK(98_774 - 25_749),
    });
    expect(await state(euro.id)).toEqual([6492, 8781, -6492, 'paid', 'reversed']);
    expect(
      await finance.no('invoicing.documents.credit', { id: euro.id, commandId: newId() }),
    ).toEqual(invalid('id', 'fully_credited'));

    expect(await finance.no('invoicing.payments.record', pay(-6493))).toEqual(
      invalid('amount', 'refund_exceeds'),
    );
    const wrong = await record(pay(-6492, { method: 'cash' }));
    expect(await state(euro.id)).toEqual([0, 8781, 0, 'paid', 'reversed']);
    // What the money was paid back for cannot go while it is paid back.
    expect(
      await finance.no('invoicing.payments.void', { id: paidPart.id, reason: 'Twice' }),
    ).toEqual(invalid('id', 'refund_exceeds'));
    await finance.ok('invoicing.payments.void', { id: wrong.id, reason: 'It went by bank' });
    expect(await state(euro.id)).toEqual([6492, 8781, -6492, 'paid', 'reversed']);
    await record(pay(-6492));
    expect(await state(euro.id)).toEqual([0, 8781, 0, 'paid', 'reversed']);
    const { payments } = await finance.ok<{ payments: Payment[] }>('invoicing.payments.list', {
      documentId: euro.id,
    });
    expect(payments).toHaveLength(4);
    expect(payments.filter((p) => p.voidedAt !== null).map((p) => p.id)).toEqual([wrong.id]);

    await settle(a);

    // ---------- 6. A closed month, and the series without a gap ----------
    const late = await draft(sales, { customer: swedish, issue_date: '2026-06-20' }, [
      { product: screws, supply: 'goods', quantity: 1, unit_price: SEK(3335) },
    ]);
    const lateNote = await credit(home.id, [1, 0, 0]);
    const inJune = pay(1000, { documentId: home.id, paidOn: '2026-06-28', amount: SEK(1000) });
    const june = await record({ ...inJune, commandId: newId() });
    const lock = await admin.ok<{ version: number }>('finance.periods.lock', {
      legalEntityId: first,
      area: 'sales',
      through: LOCKED_THROUGH,
    });
    expect(await finance.noPost(late.id)).toEqual(invalid('issue_date', 'period_locked'));
    expect(await finance.noPost(lateNote)).toEqual(invalid('issue_date', 'period_locked'));
    expect(await finance.no('invoicing.payments.record', inJune)).toEqual(
      invalid('paidOn', 'period_locked'),
    );
    expect(await finance.no('invoicing.payments.void', { id: june.id, reason: 'Twice' })).toEqual(
      invalid('id', 'period_locked'),
    );
    // Who may post may not open a month again.
    const reopen = {
      legalEntityId: first,
      area: 'sales',
      through: '2026-05-31',
      reason: 'A forgotten invoice',
      expectedVersion: lock.version,
    };
    expect(await finance.no('finance.periods.reopen', reopen)).toEqual(FORBIDDEN);
    await admin.ok('finance.periods.reopen', reopen);
    const series = [numberOf(await finance.post(late.id)), numberOf(await finance.post(lateNote))];
    expect(series).toEqual(['INV-2026-000007', 'INV-2026-000008']);
    await record(inJune);
    await finance.ok('invoicing.payments.void', { id: june.id, reason: 'Twice' });
    // 1,884.94 less 33.35 and 25 % of it (8.3375), less the 10.00 that count.
    expect(await state(home.id)).toEqual([
      1000,
      3335 + 834,
      188_494 - 4169 - 1000,
      'partial',
      'posted',
    ]);

    await settle(a);
    const { rows } = await finance.ok<{ rows: Row[] }>('records.list', {
      typeId: TYPES.invoice,
      limit: 200,
    });
    const numbers = rows.flatMap((row) => numberOf(row) ?? []);
    expect(numbers.sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `INV-2026-${String(i + 1).padStart(6, '0')}`),
    );
    // The one left is the draft of the company in France.
    expect(rows.filter((row) => numberOf(row) === undefined).map((row) => row.id)).toEqual([early]);
    const counterOf = async (scope: string) =>
      (await admin.ok<Counters>('money.numbering.list', { typeId: TYPES.invoice })).counters.find(
        (c) => c.scope === scope,
      )?.nextValue ?? null;
    const scope = `FY2026|${first}`;
    expect(await counterOf(scope)).toBe(9);
    const skip = { fieldId: fieldId('invoice', 'number'), scope, next: 12 };
    expect(await admin.no('money.numbering.setNext', skip)).toEqual(invalid('next', 'gap_free'));
    expect(await counterOf(scope)).toBe(9);

    // ---------- 7. A second workspace, and the audit log ----------
    const beside = clientOf(b, b.members.admin);
    await toSweden(beside, firstOfB);
    await beside.ok('money.packs.apply', { legalEntityId: firstOfB });
    for (const type of ['invoice', 'line', 'tax', 'product'] as const) {
      const list = await beside.ok<{ rows: Row[] }>('records.list', { typeId: TYPES[type] });
      expect(list.rows, type).toEqual([]);
    }
    // A record that is not theirs is no record, as one that never was.
    expect(await beside.get('invoice', home.id)).toBeNull();
    const foreign: [string, Values][] = [
      ['invoicing.documents.calculate', { id: home.id }],
      ['invoicing.documents.credit', { id: home.id, commandId: newId() }],
      ['invoicing.payments.list', { documentId: euro.id }],
      ['invoicing.payments.record', pay(1)],
      ['invoicing.payments.void', { id: paidPart.id, reason: 'Mine' }],
      ['invoicing.settings.get', { legalEntityId: first }],
      ['invoicing.settings.set', { legalEntityId: first, patch: { ocr: false } }],
    ];
    for (const [path, input] of foreign)
      expect(await beside.no(path, input), path).toEqual(NOT_FOUND);
    const notTheirs = { commandId: newId(), id: late.id, expectedVersion: 1 };
    expect(refusalOf(await postByCall(b.tenantId, beside, notTheirs))).toEqual(NOT_FOUND);
    // Its own series starts at one, whatever the first workspace has posted.
    const own = await draft(beside, { buyer_name: 'Kim Berg' }, [
      { quantity: 1, unit_price: SEK(10_000) },
    ]);
    expect(numberOf(await beside.post(own.id))).toBe('INV-2026-000001');
    expect(await counterOf(scope)).toBe(9);

    const log = async (action: string) =>
      (
        await admin.ok<{ items: { actorUserId: string | null; objectId: string }[] }>(
          'audit.list',
          { action, limit: 100 },
        )
      ).items.map((item) => [item.actorUserId, item.objectId]);
    const by = a.mover.userId;
    expect(await log('invoicing.document.post')).toEqual(
      [lateNote, late.id, rest, some, euro.id, parcel.id, toFirm.id, home.id].map((id) => [by, id]),
    );
    expect(await log('invoicing.document.credit')).toEqual(
      [home.id, euro.id, euro.id].map((id) => [by, id]),
    );
    expect(await log('invoicing.payment.record')).toEqual(
      [home.id, home.id, euro.id, euro.id, euro.id, euro.id].map((id) => [by, id]),
    );
    expect(await log('invoicing.payment.void')).toEqual([
      [by, home.id],
      [by, euro.id],
    ]);
    expect(await log('invoicing.settings.set')).toEqual([[a.members.admin.userId, first]]);
    // The figures of a draft are the job's, not a person's.
    expect(new Set((await log('invoicing.recalc')).map(([who]) => who))).toEqual(new Set([null]));
    expect((await log('record.create')).filter(([, id]) => id === home.id)).toEqual([
      [a.members.limited.userId, home.id],
    ]);

    // ---------- 8. A fiscal year that starts in July ----------
    const { id: july } = await entity({
      code: 'SE2',
      name: 'Sommar AB',
      country: 'SE',
      fiscalYearStartMonth: 7,
    });
    await admin.ok('money.packs.apply', { legalEntityId: july });
    const onDay = async (issueDate: string) => {
      const one = await draft(
        finance,
        { legal_entity: july, buyer_name: 'Kim Berg', issue_date: issueDate },
        [{ quantity: 1, unit_price: SEK(10_000) }],
      );
      return numberOf(await finance.post(one.id));
    };
    // The year is named by the calendar year it ends in.
    expect(await onDay('2026-06-30')).toBe('INV-2026-000001');
    expect(await onDay('2026-07-01')).toBe('INV-2027-000001');
    expect(await onDay('2026-06-29')).toBe('INV-2026-000002');
    expect(await onDay('2026-12-01')).toBe('INV-2027-000002');
    expect(await counterOf(`FY2026|${july}`)).toBe(3);
    expect(await counterOf(`FY2027|${july}`)).toBe(3);
    expect(await counterOf(scope)).toBe(9);
  }, 120_000);
});
