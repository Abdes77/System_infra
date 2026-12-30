// Whose country taxes a service (step T15IS16b; Q15.60, Q15.64): the product says it, a line may say
// otherwise, and the draft, the job, the posting and the credit note go by one place. On the shipped
// CRM template and the shipped Swedish pack.
//
// AMOUNTS BY HAND, for the tax point 15 June 2026. A Swedish seller; the lines are goods of 300.00,
// an online service of 100.00 and consulting of 200.00 SEK. The rates are the standard rates of the
// packs: Sweden 25 % (`se/tax.json`, S25; mervärdesskattelagen (2023:200) chapter 9) and Germany
// 19 % (`eu/tax.json`, OSS_DE_STD; § 12 (1) UStG). The place of the services is that of articles 45
// (the seller's) and 58 (electronic services to a consumer: the customer's) of Directive 2006/112/EC,
// of a service to a business article 44 with the reverse charge of article 196.
import type { ConfigObject } from '@erp/config';
import { commitChange, type JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type ValuesPatch } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRegistration } from '../../src/finance/registrations.ts';
import { calculateInvoice } from '../../src/invoicing/calculate.ts';
import { type InvoicingContext, requireInvoicingTypes } from '../../src/invoicing/context.ts';
import { creditInvoice } from '../../src/invoicing/credit.ts';
import { INVOICING_RECALC_JOB, registerInvoicingJobs } from '../../src/invoicing/jobs.ts';
import { loadInvoiceContext } from '../../src/invoicing/load.ts';
import { placeCommand } from '../../src/invoicing/place.ts';
import { keepPlaces, preparePosting, writePosting } from '../../src/invoicing/post.ts';
import { recalcInvoices } from '../../src/invoicing/recalc.ts';
import { testApp } from '../../src/testing.ts';
import { answer, objectOf } from '../procedures/support.ts';
import {
  adminWithout,
  checked,
  type DocumentMaker,
  documentMaker,
  errorOf,
  expectBalanced,
  expectEventPerVersion,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  post,
  postByCall,
  refusal,
  SEK,
  sql,
  storedRows,
  TYPES,
  templateRole,
} from './support.ts';

const GERMAN = 'DE123456788';
const CONSUMER = { buyer_name: 'Erika Mustermann', buyer_country: 'DE' };
const BUSINESS = { buyer_name: 'Hafen GmbH', buyer_country: 'DE', buyer_vat_number: GERMAN };
const AT_HOME = { buyer_name: 'Kim Berg', buyer_country: 'SE' };
const issue = (path: string, code: string) => [{ path, code }];

interface World {
  w: InvoicingWorkspace;
  admin: InvoicingContext;
  to: DocumentMaker;
  /** A Swedish company with a one-stop shop registration, and one without. */
  oss: string;
  plain: string;
  product: { goods: string; online: string; consulting: string };
}
async function worldOf(extra: ConfigObject[] = []): Promise<World> {
  const w = await invoicingWorkspace(extra);
  const admin = await memberOf(w, templateRole('admin'));
  const to = documentMaker(w, admin);
  const oss = await to.sweden();
  const plain = await to.sweden();
  await createRegistration(w.ctx, {
    legalEntityId: oss,
    country: 'SE',
    scheme: 'oss',
    validFrom: '2026-01-01',
  });
  for (const seller of [oss, plain]) await checked(w, seller, GERMAN);
  return {
    w,
    admin,
    to,
    oss,
    plain,
    product: {
      goods: await to.product({ name: 'Mug', kind: 'goods' }),
      online: await to.product({ name: 'App', kind: 'service', service_place: 'customer' }),
      consulting: await to.product({ name: 'Advice', kind: 'service' }),
    },
  };
}

let world: World;
let tenantId = '';
beforeAll(async () => {
  world = await worldOf();
  tenantId = world.w.ws.tenantId;
}, 120_000);
beforeEach(() => {
  resetJobs();
  registerInvoicingJobs({ adapter: null });
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
});

/** Runs the jobs of a workspace to their end; answers how often the job of the figures ran. */
async function settle(of = tenantId): Promise<number> {
  const ran = await runJobsUntilIdle({ tenantIds: [of] });
  expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
  return ran.length;
}
const calculate = (id: string, as = world.admin) => calculateInvoice(as, id, { adapter: null });
/** `<code> <net> <warnings>` of each line, then `<category> <rate> <taxable> <tax>` of each row. */
async function figures(id: string, as = world.admin) {
  const { lines, breakdown, total, issues } = await calculate(id, as);
  expect(issues).toEqual([]);
  return {
    lines: lines.map((l) => [l.taxCode, l.net, ...(l.warnings ?? [])].join(' ')),
    rows: breakdown.map((r) => [r.category, r.rate, r.taxable, r.tax].join(' ')).sort(),
    total,
  };
}
const linesOf = (id: string, of = tenantId) => storedRows(of, 'rt_invoice_line', id);
/** `<place> <code>` of each stored line, and the tax rows. */
const stored = async (id: string) => ({
  lines: (await linesOf(id)).map((l) => `${l.service_place} ${l.posted_tax_code}`),
  rows: (await storedRows(tenantId, 'rt_invoice_tax', id))
    .map((r) => [r.category, r.rate, r.taxable, r.tax].join(' '))
    .sort(),
});
const placesOf = async (id: string, of = tenantId) =>
  (await linesOf(id, of)).map((l) => l.service_place);
/** The three lines of the head comment. */
const three = ({ product } = world): ValuesPatch[] => [
  { product: product.goods, supply: 'goods', unit_price: SEK(30_000) },
  { product: product.online, unit_price: SEK(10_000) },
  { product: product.consulting, unit_price: SEK(20_000) },
];
/** An invoice of the company with the one-stop shop to a German consumer. */
const abroad = (lines: ValuesPatch[], { to, oss } = world) =>
  to.draft({ legal_entity: oss, ...CONSUMER }, lines);
const service = (values: ValuesPatch = {}) => ({ unit_price: SEK(10_000), ...values });
const GERMAN_TAX = { rows: ['S 19 10000 1900'], total: 11_900 };
const SWEDISH_TAX = { rows: ['S 25 10000 2500'], total: 12_500 };

describe('the tax of goods, an online service and consulting on one invoice', () => {
  const OTHER_RATES = 'rate_class_from_other_country';
  it.each([
    {
      name: 'a German consumer, the seller in the one-stop shop',
      seller: 'oss',
      buyer: CONSUMER,
      // 19 % of 300.00 + 100.00 = 76.00; 25 % of 200.00 = 50.00.
      lines: [`OSS_DE_STD 30000 ${OTHER_RATES}`, `OSS_DE_STD 10000 ${OTHER_RATES}`, 'S25 20000'],
      rows: ['S 19 40000 7600', 'S 25 20000 5000'],
      total: 72_600,
      codes: ['supplier OSS_DE_STD', 'customer OSS_DE_STD', 'supplier S25'],
    },
    {
      name: 'a German consumer, the seller not in the one-stop shop',
      seller: 'plain',
      buyer: CONSUMER,
      // 25 % of 600.00 = 150.00, and a word about the service that belongs to Germany.
      lines: ['S25 30000', 'S25 10000 no_oss_registration', 'S25 20000'],
      rows: ['S 25 60000 15000'],
      total: 75_000,
      codes: ['supplier S25', 'customer S25', 'supplier S25'],
    },
    {
      name: 'a German business with a checked VAT number',
      seller: 'oss',
      buyer: BUSINESS,
      lines: ['K 30000', 'AE 10000', 'AE 20000'],
      rows: ['AE 0 30000 0', 'K 0 30000 0'],
      total: 60_000,
      codes: ['supplier K', 'customer AE', 'supplier AE'],
    },
    {
      name: 'a Swedish consumer',
      seller: 'oss',
      buyer: AT_HOME,
      lines: ['S25 30000', 'S25 10000', 'S25 20000'],
      rows: ['S 25 60000 15000'],
      total: 75_000,
      codes: ['supplier S25', 'customer S25', 'supplier S25'],
    },
  ] as const)('$name: draft, posting and credit note agree', async (want) => {
    const { to, admin } = world;
    const seller = world[want.seller];
    const { id } = await to.draft({ legal_entity: seller, ...want.buyer }, three());
    const { rows, total } = want;
    expect(await figures(id)).toEqual({ lines: want.lines, rows, total });
    const { row, refused } = await post(admin, { id, expectedTotal: SEK(total) });
    expect(refused).toBeNull();
    expect(row?.values[fieldId('invoice', 'total')]).toEqual(SEK(total));
    expect(await stored(id)).toEqual({ lines: want.codes, rows });

    const { id: note } = await creditInvoice(admin, { id, commandId: newId() });
    const credited = await figures(note);
    expect([credited.rows, credited.total]).toEqual([rows, total]);
    // A credit note repeats the tax: there is nothing left to confirm.
    expect(credited.lines.join()).not.toMatch(/_registration|_country/);
    expect((await post(admin, { id: note })).refused).toBeNull();
    expect(await stored(note)).toEqual({ lines: want.codes, rows });
  });

  it.each([
    { name: 'a German consumer with OSS', seller: 'oss', buyer: CONSUMER, row: 'S 19 30000 5700' },
    { name: 'the same without', seller: 'plain', buyer: CONSUMER, row: 'S 25 30000 7500' },
    { name: 'a German business', seller: 'oss', buyer: BUSINESS, row: 'K 0 30000 0' },
    { name: 'a Swedish consumer', seller: 'oss', buyer: AT_HOME, row: 'S 25 30000 7500' },
  ] as const)('goods are taxed as goods, whatever place is said: $name', async (want) => {
    const { to } = world;
    const mug = await to.product({ kind: 'goods', service_place: 'customer' });
    const goods = { supply: 'goods', unit_price: SEK(30_000) };
    const header = { legal_entity: world[want.seller], ...want.buyer };
    for (const line of [
      goods,
      { ...goods, service_place: 'customer' },
      { ...goods, product: mug },
    ]) {
      const { rows, lines } = await figures((await to.draft(header, [line])).id);
      expect(rows).toEqual([want.row]);
      expect(lines[0]).not.toContain('no_oss_registration');
    }
  });
});

describe('the place of a line', () => {
  // The jobs the drafts above left waiting are not timed with a test.
  beforeAll(async () => {
    registerInvoicingJobs({ adapter: null });
    await settle();
  }, 60_000);

  it('is that of its product as it is now, until somebody says one on the line', async () => {
    const { to, product } = world;
    const { id, lines } = await abroad([service({ product: product.online })]);
    const line = lines[0] as string;
    expect(await figures(id)).toMatchObject(GERMAN_TAX);
    // Another product, then none, each with the job in between and without.
    for (const [now, tax, place] of [
      [product.consulting, SWEDISH_TAX, 'supplier'],
      [product.online, GERMAN_TAX, 'customer'],
      [null, SWEDISH_TAX, 'supplier'],
      [product.online, GERMAN_TAX, 'customer'],
    ] as const) {
      await to.change('line', line, { product: now });
      expect(await figures(id)).toMatchObject(tax);
      await settle();
      expect(await figures(id)).toMatchObject(tax);
      expect(await placesOf(id)).toEqual([place]);
    }
    // Now a person says it, against the product.
    await to.change('line', line, { service_place: 'supplier' });
    expect(await figures(id)).toMatchObject(SWEDISH_TAX);
    await settle();
    expect(await placesOf(id)).toEqual(['supplier']);
    await to.change('line', line, { product: product.consulting });
    await to.change('line', line, { service_place: 'customer' });
    await settle();
    expect(await figures(id)).toMatchObject(GERMAN_TAX);
    expect(await placesOf(id)).toEqual(['customer']);
  });

  it('said when the line is made wins over the product, and needs no product', async () => {
    const { product } = world;
    for (const over of [{ product: product.consulting }, {}]) {
      const { id } = await abroad([service({ ...over, service_place: 'customer' })]);
      await settle();
      expect(await figures(id)).toMatchObject(GERMAN_TAX);
      expect(await placesOf(id)).toEqual(['customer']);
    }
  });

  it('`supplier` sent when the line is made is no word: every line starts with it', async () => {
    const { product } = world;
    const line = service({ product: product.online, service_place: 'supplier' });
    const { id } = await abroad([line]);
    expect(await figures(id)).toMatchObject(GERMAN_TAX);
  });

  it('said by an API key or a workflow counts as said by a person', async () => {
    const { w, admin, product } = world;
    for (const commandId of [undefined, newId()]) {
      const { id, lines } = await abroad([service({ product: product.online })]);
      await settle();
      const store = createRecordStore({
        db: w.ws.db,
        schema: admin.schema,
        policy: systemPolicy(),
        actor: { userId: null, staffId: null, requestId: `apikey:${newId()}:test` },
      });
      const line = lines[0] as string;
      const row = await store.get(TYPES.line, line);
      await store.update(TYPES.line, line, {
        expectedVersion: row?.version as number,
        values: { [fieldId('line', 'service_place')]: 'supplier' },
        ...(commandId === undefined ? {} : { commandId }),
      });
      await settle();
      expect(await placesOf(id)).toEqual(['supplier']);
      expect(await figures(id)).toMatchObject(SWEDISH_TAX);
    }
  });

  // The command id of the system's write is no secret: it is worked out from the line and its version.
  it('saved under the command id of the system is still a save of its sender', async () => {
    const { w, admin, product } = world;
    const key = createRecordStore({
      db: w.ws.db,
      schema: admin.schema,
      policy: systemPolicy(),
      actor: { userId: null, staffId: null, requestId: `apikey:${newId()}:test` },
    });
    for (const [store, place, rows] of [
      // A member: their word on the line stands, and the figures follow the new price.
      [admin.store, 'supplier', ['S 25 20000 5000']],
      // No person (an API key): nothing tells it from the system, so the line follows its product
      // again; the price it changed with the place is worked out all the same.
      [key, 'customer', ['S 19 20000 3800']],
    ] as const) {
      const { id, lines } = await abroad([service({ product: product.online })]);
      await settle();
      const line = lines[0] as string;
      const version = (await store.get(TYPES.line, line))?.version as number;
      await store.update(TYPES.line, line, {
        expectedVersion: version,
        values: {
          [fieldId('line', 'service_place')]: 'supplier',
          [fieldId('line', 'unit_price')]: SEK(20_000),
        },
        commandId: placeCommand('job', line, version),
      });
      await settle();
      expect((await linesOf(id))[0]).toMatchObject({ service_place: place, net_amount: 20_000 });
      expect((await storedRows(tenantId, 'rt_invoice_tax', id)).map((r) => r.taxable)).toEqual([
        20_000,
      ]);
      expect((await figures(id)).rows).toEqual(rows);
    }
  });

  it('is written by the job in the name of the system, once, with its history', async () => {
    const { product } = world;
    const { id, lines } = await abroad([service({ product: product.online })]);
    await settle();
    const history = await sql<{ version: number; place: unknown; person: string | null }>(
      tenantId,
      `select version, changes -> $2 as place, actor_user_id as person
         from tenant.record_versions where record_id = $1::uuid and changes ? $2 order by version`,
      [lines[0], fieldId('line', 'service_place')],
    );
    expect(history.map((v) => [v.version, v.place, v.person === null])).toEqual([
      [1, [null, 'supplier'], false],
      [2, ['supplier', 'customer'], true],
    ]);
    expect((await linesOf(id))[0]).toMatchObject({ tax_rate: 19, net_amount: 10_000, version: 3 });
    await expectEventPerVersion(tenantId, id);
    // Nothing is left to do: a change of the header writes no line again.
    await world.to.change('invoice', id, { note: 'Hello' });
    await settle();
    expect((await linesOf(id))[0]?.version).toBe(3);
  });

  it('writes no place on a line of goods', async () => {
    const mug = await world.to.product({ kind: 'goods', service_place: 'customer' });
    const { id } = await abroad([{ product: mug, supply: 'goods' }]);
    await settle();
    expect(await placesOf(id)).toEqual(['supplier']);
  });

  it('of a product that is gone stays the one the line holds', async () => {
    const { to } = world;
    const app = await to.product({ kind: 'service', tax_code: 'S25', service_place: 'customer' });
    const { id } = await abroad([service({ product: app, tax_code: 'S25' })]);
    await settle();
    await to.remove('product', app);
    expect(await figures(id)).toMatchObject(GERMAN_TAX);
  });
});

describe('a posting', () => {
  it('holds each line to the place it was taxed by, whatever the product says later', async () => {
    const { to, admin } = world;
    const app = await to.product({ kind: 'service', service_place: 'customer' });
    const { id } = await abroad([service({ product: app })]);
    await settle();
    expect(await placesOf(id)).toEqual(['customer']);
    // The product changes between the draft and the posting, and no job runs: both go by it as it is.
    await to.change('product', app, { service_place: 'supplier' });
    expect(await figures(id)).toMatchObject(SWEDISH_TAX);
    const old = await post(admin, { id, expectedTotal: SEK(11_900) });
    expect(old.refused).toEqual({ conflict: 'stale_version' });
    expect((await post(admin, { id, expectedTotal: SEK(12_500) })).refused).toBeNull();
    expect(await stored(id)).toEqual({ lines: ['supplier S25'], rows: ['S 25 10000 2500'] });
    await expectBalanced(tenantId, id);
    await expectEventPerVersion(tenantId, id);

    // And again before the credit note, which goes by its invoice alone.
    await to.change('product', app, { service_place: 'customer' });
    const { id: note } = await creditInvoice(admin, { id, commandId: newId() });
    await settle();
    expect(await placesOf(note)).toEqual(['supplier']);
    expect(await figures(note)).toMatchObject(SWEDISH_TAX);
    expect((await post(admin, { id: note })).refused).toBeNull();
    expect(await stored(note)).toEqual({ lines: ['supplier S25'], rows: ['S 25 10000 2500'] });
    expect(await placesOf(id)).toEqual(['supplier']);
  });

  it('refused after it wrote the place leaves a draft whose stored figures follow', async () => {
    const { to, admin } = world;
    const app = await to.product({ kind: 'service' });
    const { id } = await abroad([service({ product: app })]);
    await settle();
    expect((await linesOf(id))[0]).toMatchObject({ service_place: 'supplier', tax_rate: 25 });
    await to.change('product', app, { service_place: 'customer' });
    // Everything a posting does before its change, which may still be refused.
    const { version } = (await admin.store.get(TYPES.invoice, id)) as { version: number };
    const input = { id, expectedVersion: version, commandId: newId() };
    const types = requireInvoicingTypes(admin.schema);
    await preparePosting(admin, types, input, null, { adapter: null });
    await settle();
    expect((await linesOf(id))[0]).toMatchObject({ service_place: 'customer', tax_rate: 19 });
    // Written by the system, so the line still follows its product.
    await to.change('product', app, { service_place: 'supplier' });
    expect(await figures(id)).toMatchObject(SWEDISH_TAX);
  });

  it('goes by no line on which somebody said a place after it was read', async () => {
    const { to, admin, product } = world;
    const { id, lines } = await abroad([service({ product: product.online })]);
    await settle();
    const read = async () => {
      const header = await admin.store.get(TYPES.invoice, id);
      const line = await admin.store.get(TYPES.line, lines[0] as string);
      if (!header || !line) throw new Error('the draft is gone');
      return { header, lines: [line] };
    };
    const types = requireInvoicingTypes(admin.schema);
    const given = { ...(await read()), schema: admin.schema, types, vat: 'draft' as const };
    const loaded = await loadInvoiceContext(
      admin,
      { ...given, reader: admin, placeReader: admin },
      { adapter: null },
    );
    expect(loaded.inputFor(await read())?.lines[0]?.place).toBe('customer');
    await to.change('line', lines[0] as string, { service_place: 'supplier' });
    expect(loaded.inputFor(await read())).toBeNull();
  });

  it('is refused when somebody says another place while it reads', async () => {
    const { to, admin, product } = world;
    const { id, lines } = await abroad([service({ product: product.online })]);
    await settle();
    const { version } = (await admin.store.get(TYPES.invoice, id)) as { version: number };
    const input = { id, expectedVersion: version, commandId: newId() };
    const types = requireInvoicingTypes(admin.schema);
    const prepared = await preparePosting(admin, types, input, null, { adapter: null });
    await to.change('line', lines[0] as string, { service_place: 'supplier' });
    const late = () => writePosting(admin, types, input, prepared, new Date());
    expect(refusal(await errorOf(late))).toEqual({ conflict: 'stale_version' });
  });

  it('keeps no place when one line is not the one it was read as, or the draft is none', async () => {
    const { to, admin, product } = world;
    const { id, lines } = await abroad([
      service({ product: product.online }),
      service({ product: product.online }),
    ]);
    const types = requireInvoicingTypes(admin.schema);
    const as = { schema: admin.schema, policy: systemPolicy(), actor: admin.actor };
    const taken = lines.map((line) => ({
      id: line,
      version: 1,
      held: 'supplier',
      place: 'customer',
    }));
    const keep = (rows = taken, of = id) =>
      errorOf(() => keepPlaces(admin.db, as, types, of, rows, 'posting'));
    await to.change('line', lines[1] as string, { quantity: 2 });
    expect(refusal(await keep())).toEqual({ conflict: 'stale_version' });
    // A line of another draft, and one that is gone.
    const other = await abroad([service({ product: product.online })]);
    const [far] = other.lines as [string];
    const foreign = { id: far, version: 1, held: 'supplier', place: 'customer' };
    expect(refusal(await keep([...taken.slice(0, 1), foreign]))).toEqual({
      conflict: 'stale_version',
    });
    expect(await placesOf(id)).toEqual(['supplier', 'supplier']);
    await settle();
    expect((await post(admin, { id })).refused).toBeNull();
    const now = (await linesOf(id)).map((l) => ({
      id: l.id,
      version: l.version,
      held: 'supplier',
      place: 'supplier',
    }));
    expect(refusal(await keep(now))).toEqual({ conflict: 'stale_version' });
    expect(await placesOf(id)).toEqual(['customer', 'customer']);
  });

  it('names what a person should confirm, by line, and is not stopped by it', async () => {
    const { w, plain, to, product } = world;
    const { session } = w.ws.members.admin;
    const client = testApp().as(session, w.ws.host);
    const { id, lines } = await to.draft({ legal_entity: plain, ...CONSUMER }, [
      service({ product: product.consulting }),
      service({ product: product.online }),
    ]);
    const warning = { path: `lines.${lines[1]}`, code: 'no_oss_registration' };
    const shown = await answer<{ total: number; lines: { id: string; warnings?: string[] }[] }>(
      client.call('invoicing.documents.calculate', { id }),
    );
    expect(shown.data.lines.map((l) => [l.id, l.warnings])).toEqual([
      [lines[0], undefined],
      [lines[1], ['no_oss_registration']],
    ]);
    const { version } = (await world.admin.store.get(TYPES.invoice, id)) as { version: number };
    const input = { id, expectedVersion: version, commandId: newId() };
    const caller = { call: (path: string, sent: unknown) => client.call(path, sent) };
    const posted = await postByCall(tenantId, caller, input);
    expect(posted).toMatchObject({ status: 200, data: { id, warnings: [warning] } });
    // They are kept nowhere: the same command again answers the record alone.
    const again = await postByCall(tenantId, caller, input);
    expect(again.status).toBe(200);
    expect(again.data).not.toHaveProperty('warnings');
  });
});

describe('what a role may not see', () => {
  it('no warning tells of a line whose place is hidden, and calculate gives no figures', async () => {
    const { w, plain, to, product } = world;
    const blind = await memberOf(w, adminWithout({ line: ['service_place'] }));
    const made = () =>
      to.draft({ legal_entity: plain, ...CONSUMER }, [service({ product: product.online })]);
    const { id } = await made();
    expect(refusal(await errorOf(() => calculate(id, blind)))).toBe('FORBIDDEN');
    const { row, refused } = await post(blind, { id });
    expect(refused).toBeNull();
    expect(row).not.toHaveProperty('warnings');
    // Nor one from whom the tax of the line is hidden: the warning would tell of its rate.
    for (const hidden of ['tax_category', 'tax_rate', 'posted_tax_code']) {
      const half = await memberOf(w, adminWithout({ line: [hidden] }));
      const answered = await post(half, { id: (await made()).id });
      expect(answered.refused, hidden).toBeNull();
      expect(answered.row, hidden).not.toHaveProperty('warnings');
    }
    // The control: a poster who sees all of it is told.
    const seen = await post(world.admin, { id: (await made()).id });
    expect(seen.row).toHaveProperty('warnings');
  });

  it('a place hidden on the product still decides: the line shows it to everybody', async () => {
    const { w, product } = world;
    const blind = await memberOf(w, adminWithout({ product: ['service_place'] }));
    const { id } = await abroad([service({ product: product.online })]);
    expect(await figures(id, blind)).toMatchObject(GERMAN_TAX);
    expect((await post(blind, { id })).refused).toBeNull();
    expect(await stored(id)).toMatchObject({ lines: ['customer OSS_DE_STD'] });
  });
});

describe('a workspace with changes of its own', () => {
  const template = (type: 'line' | 'product', body: JsonObject): ConfigObject => {
    const field = objectOf('field', 'service_place', TYPES[type]);
    const { defaultValue: _none, ...was } = field.body as JsonObject;
    const base = { layer: world.w.ws.pin.templateId, rev: field.rev };
    return { ...field, base, body: { ...was, ...body } } as unknown as ConfigObject;
  };

  it('is refused in words for a place that is neither, on a service only', async () => {
    const options = ['supplier', 'customer', 'elsewhere'].map((id) => ({ id, label: { en: id } }));
    const own = await worldOf([template('product', { options })]);
    const odd = await own.to.product({ kind: 'service', service_place: 'elsewhere' });
    const mug = await own.to.product({ kind: 'goods', service_place: 'elsewhere' });
    const { id, lines } = await abroad([service({ product: odd })], own);
    const refused = issue(`lines.${lines[0]}`, 'service_place_invalid');
    expect((await calculate(id, own.admin)).issues).toEqual(refused);
    expect((await post(own.admin, { id })).refused).toEqual(refused);
    // The person says it on the line, and the line goes by that.
    await own.to.change('line', lines[0] as string, { service_place: 'customer' });
    expect(await figures(id, own.admin)).toMatchObject(GERMAN_TAX);
    const goods = { product: mug, supply: 'goods' };
    expect(await figures((await abroad([goods], own)).id, own.admin)).toMatchObject(GERMAN_TAX);
  }, 60_000);

  it('tells no warning of a line whose tax its own field does not take', async () => {
    const field = objectOf('field', 'posted_tax_code', TYPES.line);
    const base = { layer: world.w.ws.pin.templateId, rev: field.rev };
    // The workspace holds the code in a field of email addresses: no tax code is one.
    const own = await worldOf([
      { id: field.id, kind: 'field', key: field.key, rev: field.rev, base, removed: true },
      {
        id: newId(),
        kind: 'field',
        key: 'x_code',
        rev: 1,
        body: { ...field.body, type: 'email' },
      },
    ] as unknown as ConfigObject[]);
    const { id } = await abroad(three(own), own);
    const { lines, breakdown, total, issues } = await calculate(id, own.admin);
    expect(issues).toEqual(issue('posted_tax_code', 'invalid_format'));
    expect([breakdown, total]).toEqual([[], null]);
    expect(lines).toHaveLength(3);
    for (const line of lines) {
      expect(line).toMatchObject({ taxCode: null, category: null, rate: null, reason: null });
      expect(line).not.toHaveProperty('warnings');
    }
    // The control: with the field as it is shipped the same lines have two.
    const shipped = await calculate((await abroad(three())).id);
    expect(shipped.lines.filter((line) => line.warnings !== undefined)).toHaveLength(2);
  }, 60_000);

  it('cannot put a formula in its place, so its value is always one that is stored', async () => {
    for (const type of ['line', 'product'] as const) {
      const made = () =>
        invoicingWorkspace([template(type, { computed: { formula: '"customer"' } })]);
      expect(refusal(await errorOf(made)), type).toEqual(
        issue(`objects.${fieldId(type, 'service_place')}`, 'invalid_setting'),
      );
    }
  });

  it('says so when a rule of its own refuses the line with the place', async () => {
    const line = objectOf('record_type', 'invoice_line');
    const rule = {
      id: newId(),
      check: 'service_place <> "customer"',
      message: { en: 'We sell nothing abroad' },
    };
    const base = { layer: world.w.ws.pin.templateId, rev: line.rev };
    const strict = { ...line, base, body: { ...line.body, rules: [rule] } };
    const own = await worldOf([strict as unknown as ConfigObject]);
    const { id, lines } = await abroad([service({ product: own.product.online })], own);
    // The figures are right all the same; the posted line could not say why.
    expect(await settle(own.w.ws.tenantId)).toBeGreaterThan(0);
    expect((await linesOf(id, own.w.ws.tenantId))[0]).toMatchObject({
      service_place: 'supplier',
      tax_rate: 19,
    });
    expect((await post(own.admin, { id })).refused).toEqual(
      issue(`lines.${lines[0]}`, 'service_place_not_kept'),
    );
  }, 60_000);
});

describe('two runs of the job on one draft, each line a change of its own', () => {
  // A rule on the line type: the places are then saved one by one by the store, which asks it.
  it('get in no wrong place: each line is written once, and the figures follow', async () => {
    const line = objectOf('record_type', 'invoice_line');
    const rule = {
      id: newId(),
      check: 'LEN(description) < 5000',
      message: { en: 'Too long' },
    };
    const base = { layer: world.w.ws.pin.templateId, rev: line.rev };
    const ruled = { ...line, base, body: { ...line.body, rules: [rule] } };
    const own = await worldOf([ruled as unknown as ConfigObject]);
    const of = own.w.ws.tenantId;
    const LINES = 40;
    const { id } = await abroad(
      Array.from({ length: LINES }, () => service({ product: own.product.online })),
      own,
    );
    const run = (): Promise<void> => {
      const payload = { typeId: TYPES.invoice, id };
      const event = {
        id: newId(),
        topic: `job.${INVOICING_RECALC_JOB}`,
        payload,
        createdAt: new Date(),
      };
      const ctx: JobContext = {
        job: INVOICING_RECALC_JOB,
        tenantId: of,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db: own.w.ws.db,
        actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
        event,
        idempotencyKey: `${INVOICING_RECALC_JOB}:${event.id}`,
        commit: (change) => commitChange(own.w.ws.db, change),
      };
      return recalcInvoices(ctx, { adapter: null });
    };
    const ends = await Promise.allSettled([run(), run(), run()]);
    // A run that lost too often gives up in words the queue tries again on; nothing else goes wrong.
    for (const end of ends) {
      if (end.status === 'rejected') expect(String(end.reason)).toMatch(/kept changing/);
    }
    // What the queue does next: the runs that are left, one after another.
    await settle(of);
    const stored = await linesOf(id, of);
    expect(stored.map((l) => `${l.service_place} ${l.tax_rate} ${l.net_amount}`)).toEqual(
      Array(LINES).fill('customer 19 10000'),
    );
    // 19 % of 40 x 100.00 = 760.00.
    expect(
      (await storedRows(of, 'rt_invoice_tax', id)).map((r) => [r.rate, r.taxable, r.tax].join(' ')),
    ).toEqual(['19 400000 76000']);
    const kept = await sql<{ lines: number; writes: number }>(
      of,
      `select count(distinct v.record_id)::int as lines, count(*)::int as writes
         from tenant.record_versions v join tenant.rt_invoice_line l on l.id = v.record_id
        where l.invoice_id = $1::uuid and v.changes -> $2 = '["supplier", "customer"]'::jsonb`,
      [id, fieldId('line', 'service_place')],
    );
    expect(kept).toEqual([{ lines: LINES, writes: LINES }]);
    expect((await post(own.admin, { id, expectedTotal: SEK(476_000) })).refused).toBeNull();
  }, 120_000);
});

// Last: its lines leave more events than the jobs of a test above may take with them.
describe('a long invoice', () => {
  it('writes the places of 1,000 lines in one change, within the time a change has', async () => {
    const { to, admin } = world;
    const app = await to.product({ kind: 'service' });
    const { id } = await abroad([service({ product: app })]);
    // Written beside the store, so that no event waits for the job: the posting finds them first.
    await sql(
      tenantId,
      `insert into tenant.rt_invoice_line
         (tenant_id, id, type_id, invoice_id, position, product_id, description, quantity,
          unit_price, unit_price_currency)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, n, $4::uuid, 'Line', 1, 10000, 'SEK'
         from generate_series(2, 1000) n`,
      [tenantId, TYPES.line, id, app],
      true,
    );
    await to.change('product', app, { service_place: 'customer' });
    vi.stubEnv('TENANT_TX_LIMIT_MS', '5000');
    let posted: Awaited<ReturnType<typeof post>>;
    try {
      posted = await post(admin, { id, expectedTotal: SEK(11_900_000) });
    } finally {
      vi.unstubAllEnvs();
    }
    expect(posted.refused).toBeNull();
    // The API's own limit of a change, here for the whole call.
    expect(posted.ms).toBeLessThan(5_000);
    expect(await stored(id)).toEqual({
      lines: Array(1_000).fill('customer OSS_DE_STD'),
      rows: ['S 19 10000000 1900000'],
    });
    const kept = await sql<{ lines: number; changes: number }>(
      tenantId,
      `select count(*)::int as lines, count(distinct v.at)::int as changes
         from tenant.record_versions v join tenant.rt_invoice_line l on l.id = v.record_id
        where l.invoice_id = $1::uuid and v.changes -> $2 = '["supplier", "customer"]'::jsonb`,
      [id, fieldId('line', 'service_place')],
    );
    expect(kept).toEqual([{ lines: 1_000, changes: 1 }]);
  }, 60_000);
});
