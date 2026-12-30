// The provider engine (T15US06, Q15.132): `askTaxProvider` and `computeProviderInvoice` on real
// records of a CRM workspace with a US company, the fake provider behind a counter. Then what the
// preview and the job, which never ask the provider, make of a US draft beside a posting, which does.
import { type ConfigObject, effectiveConfig } from '@erp/config';
import { loadConfigInput, toSchemaView } from '@erp/config/server';
import type { JsonObject } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRecordStore, type ValuesPatch } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { inTenant } from '../../../../db/test/contract/support.ts';
import { documentWrite, must } from '../../../../db/test/documents/support.ts';
import type { TaxCalcAnswer } from '../../../src/adapters/tax-provider.ts';
import { calculateInvoice } from '../../../src/invoicing/calculate.ts';
import type { InvoiceInput, InvoiceLine } from '../../../src/invoicing/compute.ts';
import { type InvoicingContext, requireInvoicingTypes } from '../../../src/invoicing/context.ts';
import { registerInvoicingJobs } from '../../../src/invoicing/jobs.ts';
import { loadInvoiceContext } from '../../../src/invoicing/load.ts';
import { readDocument } from '../../../src/invoicing/rows.ts';
import { taxEngineFor } from '../../../src/invoicing/tax-engine.ts';
import {
  computeProviderInvoice,
  type ProviderTaxAnswer,
  type ProviderTaxResult,
} from '../../../src/invoicing/tax-provider-engine.ts';
import { usePackRegistryForTests } from '../../../src/packs/registry.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { objectOf } from '../../procedures/support.ts';
import {
  adminWithout,
  checked,
  memberOf,
  SEK,
  storedInvoice,
  storedRows,
  TYPES,
  type TypeName,
  templateRole,
  vies,
} from '../support.ts';
import {
  ACCOUNT,
  ADDRESS,
  askAt,
  expectProviderBalance,
  loadedFor,
  NOON,
  postUs,
  USD,
  type UsWorkspace,
  useExemptClass,
  usWorkspace,
} from './support.ts';

const VAT = 'DE136695976';
let us: UsWorkspace;
/** One whose jobs only the test of the job runs: no other test leaves it events to work through. */
let quiet: UsWorkspace;

beforeAll(async () => {
  quiet = await usWorkspace();
  us = await usWorkspace();
}, 120_000);
afterEach(() => {
  us.use();
  us.provider.answer = null;
  us.provider.calls.length = 0;
  usePackRegistryForTests(null);
  vi.restoreAllMocks();
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await quiet.close();
  await us.close();
});

const inputOf = async (id: string, ctx: InvoicingContext = us.admin): Promise<InvoiceInput> =>
  (await loadedFor(ctx, id)).input;
const ask = async (id: string, mode: 'draft' | 'quote' | 'post' = 'post', ctx = us.admin) =>
  askAt(ctx, await inputOf(id, ctx), mode);
const issue = (path: string, code: string) => ({ ok: false, issues: [{ path, code }] });
const answerOf = (result: ProviderTaxResult): ProviderTaxAnswer => {
  if (!result.ok || result.pending) throw new Error(`no answer: ${JSON.stringify(result)}`);
  return result.answer;
};
/** Asks for a posting, computes with the answer and holds the figures to the balance. */
async function taxed(id: string, more: Partial<InvoiceInput> = {}) {
  const input = { ...(await inputOf(id)), ...more };
  const answer = answerOf(await askAt(us.admin, input));
  const asked = us.provider.calls.length;
  const computed = computeProviderInvoice(input, answer);
  expect(us.provider.calls).toHaveLength(asked);
  expect(computed.issues).toEqual([]);
  expect(computed.taxPending).toBe(false);
  expectProviderBalance(computed);
  return { input, answer, computed };
}
type Computed = Awaited<ReturnType<typeof taxed>>['computed'];
const lineTexts = ({ lines }: Computed) =>
  lines.map((l) => `${l.taxCode} ${l.category} ${l.rate} ${l.net} ${l.tax} ${l.reason}`);
const rowTexts = ({ breakdown }: Computed) =>
  breakdown.map((r) => `${r.taxCode} ${r.level} ${r.region} ${r.name} ${r.rate} ${r.tax}`);

describe('the tax of a US invoice', () => {
  it('in California and New York: a row per jurisdiction, the provider`s figures, its three facts', async () => {
    const california = await us.draft(ADDRESS.CA);
    const { answer, computed } = await taxed(california.id);
    expect(lineTexts(computed)).toEqual(['US_ST S 7.75 10000 775 us_destination']);
    expect(rowTexts(computed)).toEqual([
      'US_ST state CA California 6 600',
      'US_ST county CA Bayside County 1.25 125',
      'US_ST city CA Bayside 0.5 50',
    ]);
    expect(computed).toMatchObject({
      currency: 'USD',
      taxPoint: '2026-06-15',
      netTotal: 10_000,
      taxTotal: 775,
      total: 10_775,
      base: { net: 10_000, tax: 775, total: 10_775 },
    });
    expect(answer).toMatchObject({
      accountRef: ACCOUNT,
      calculationId: expect.stringMatching(/^taxcalc_fake_/),
      expiresAt: '2026-09-13T12:00:00.000Z',
    });
    const [call] = us.provider.calls;
    expect(call?.account).toBe(ACCOUNT);
    expect(call?.request).toEqual({
      currency: 'USD',
      taxDate: '2026-06-15',
      customer: {
        line1: '1 Pier',
        city: 'Bayside',
        region: 'CA',
        postalCode: '94110',
        country: 'US',
        exempt: false,
      },
      lines: [
        { reference: california.lines[0], amount: 10_000, quantity: '1', taxCode: 'txcd_20030000' },
      ],
    });

    const york = await taxed((await us.draft(ADDRESS.NY)).id);
    expect(lineTexts(york.computed)).toEqual(['US_ST S 8.875 10000 888 us_destination']);
  });

  it('in Texas with a registration there', async () => {
    const legal_entity = await us.american(['TX']);
    const { computed } = await taxed((await us.draft(ADDRESS.TX, [{}], { legal_entity })).id);
    expect(lineTexts(computed)).toEqual(['US_ST S 10.2499 10000 1025 us_destination']);
  });

  it('of an exempt class and to an exempt buyer: E, no tax, the words of the pack', async () => {
    useExemptClass();
    const product = await us.product('digital-goods');
    const byClass = await taxed(
      (await us.draft(ADDRESS.CA, [{ product, supply: 'goods' }, { position: 2 }])).id,
    );
    expect(lineTexts(byClass.computed)).toEqual([
      'US_EX E 0 10000 0 product_exempt',
      'US_ST S 7.75 10000 775 us_destination',
    ]);
    expect(byClass.computed.breakdown[0]).toMatchObject({
      exemptionCode: 'US-EXEMPT',
      exemptionText: { en: 'Exempt from sales tax' },
    });
    const byBuyer = await taxed((await us.draft({ ...ADDRESS.CA, tax_exempt: true })).id);
    expect(us.provider.calls.at(-1)?.request.customer.exempt).toBe(true);
    expect(lineTexts(byBuyer.computed)).toEqual(['US_EX E 0 10000 0 customer_exempt']);
  });

  it('without a call or an account where none is due: abroad, no sales tax, no registration', async () => {
    const legal_entity = await us.american(['CA'], null);
    for (const [customer, reason] of [
      [{ country: 'CA', city: 'Toronto' }, 'us_export'],
      [ADDRESS.OR, 'us_no_sales_tax'],
      [ADDRESS.WA, 'us_not_registered'],
    ] as [ValuesPatch, string][]) {
      const { id } = await us.draft(customer, [{}], { legal_entity });
      const { answer, computed } = await taxed(id);
      expect(lineTexts(computed)).toEqual([`US_NT O 0 10000 0 ${reason}`]);
      expect(answer).toMatchObject({ calculationId: null, accountRef: null, expiresAt: null });
      // A draft gets the same answer: nobody has to be asked.
      expect(await ask(id, 'draft')).toMatchObject({ ok: true, answer });
    }
    expect(us.provider.calls).toEqual([]);
  });

  it('software to Germany: refused without a VAT number or with a wrong one, else an export', async () => {
    const product = await us.product('software-as-a-service');
    const at = { country: 'DE', city: 'Berlin' };
    const refusedFor = async (customer: ValuesPatch) => {
      const { id, lines } = await us.draft(customer, [{ product }]);
      expect(await ask(id)).toEqual(issue(`lines.${lines[0]}`, 'regime_not_supported'));
    };
    await refusedFor(at);
    await refusedFor({ ...at, vat_number: 'no number' });
    // Not checked is no answer; a stored one decides. VIES is never asked.
    const { id, lines } = await us.draft({ ...at, vat_number: VAT }, [{ product }]);
    expect(lineTexts((await taxed(id)).computed)).toEqual(['US_NT O 0 10000 0 us_export']);
    await checked(us.w, us.seller, VAT, 'invalid');
    const adapter = vies();
    expect(
      (await calculateInvoice(us.admin, id, { adapter, now: () => new Date() })).issues,
    ).toEqual([{ path: `lines.${lines[0]}`, code: 'regime_not_supported' }]);
    expect(adapter.calls).toEqual([]);
  });

  it('mixed lines: one call with every line for it, the others beside', async () => {
    useExemptClass();
    const goods = await us.product('general-goods', { kind: 'goods' });
    const digital = await us.product('digital-goods');
    const { id, lines } = await us.draft(ADDRESS.CA, [
      { product: goods, supply: 'goods', quantity: 2.5 },
      { product: digital, supply: 'goods' },
      { unit_price: USD(333), discount_percent: 10 },
    ]);
    const { computed } = await taxed(id);
    expect(us.provider.calls).toHaveLength(1);
    expect(us.provider.calls[0]?.request.lines).toEqual([
      { reference: lines[0], amount: 25_000, quantity: '2.5', taxCode: 'txcd_99999999' },
      { reference: lines[1], amount: 10_000, quantity: '1', taxCode: 'txcd_90000001' },
      { reference: lines[2], amount: 300, quantity: '1', taxCode: 'txcd_20030000' },
    ]);
    expect(computed.lines.map((l) => l.tax)).toEqual([1_938, 0, 24]);
    expect(computed).toMatchObject({ netTotal: 35_300, taxTotal: 1_962, total: 37_262 });
  });

  it('in another currency: asked in that of the invoice, the base from the rate', async () => {
    const { id } = await us.draft(
      ADDRESS.CA,
      [{ unit_price: { amount: 10_001, currency: 'EUR' } }],
      {
        currency: 'EUR',
      },
    );
    const { input, answer, computed } = await taxed(id, { exchangeRate: '1.1' });
    expect(us.provider.calls[0]?.request.currency).toBe('EUR');
    expect(computed).toMatchObject({ currency: 'EUR', netTotal: 10_001, taxTotal: 775 });
    // 600, 125 and 50 cents each converted by itself.
    expect(computed.breakdown.map((r) => r.taxBase)).toEqual([660, 138, 55]);
    expect(computed.base).toEqual({ net: 11_001, tax: 853, total: 11_854 });
    // Without a rate there is no base amount, and none is made up.
    const { exchangeRate: _rate, ...bare } = input;
    const unrated = computeProviderInvoice(bare, answer);
    expect(unrated).toMatchObject({ total: 10_776, base: null, issues: [] });
    expect(unrated.lines[0]?.netBase).toBeNull();
    expect(unrated.breakdown.some((r) => 'taxBase' in r || 'taxableBase' in r)).toBe(false);
  });
});

describe('the ship-to', () => {
  it('of the invoice is one group: a state and a city without a postal code are not completed', async () => {
    const own = { buyer_region: 'NY', buyer_city: 'Metro' };
    const { id } = await us.draft(ADDRESS.CA, [{}], own);
    const { issues } = (await ask(id)) as { issues: { path: string; code: string }[] };
    expect(issues).toHaveLength(2);
    expect(issues).toEqual(
      expect.arrayContaining([
        { path: 'buyer_postal_code', code: 'required' },
        { path: 'buyer_line1', code: 'required' },
      ]),
    );
    expect(us.provider.calls).toEqual([]);
    const whole = { ...own, buyer_postal_code: '10001', buyer_line1: '9 Own St' };
    const { computed } = await taxed((await us.draft(ADDRESS.CA, [{}], whole)).id);
    expect(computed.lines[0]?.rate).toBe('8.875');
  });

  it('without a customer is the invoice`s own', async () => {
    const header = {
      legal_entity: us.seller,
      buyer_name: 'Pat Person',
      buyer_line1: '1 Pier',
      buyer_city: 'Bayside',
      buyer_region: 'CA',
      buyer_postal_code: '94110',
    };
    const { id } = await us.to.draft(header, [{ unit_price: USD(10_000) }]);
    expect((await taxed(id)).computed.total).toBe(10_775);
  });
});

describe('what stands against the question', () => {
  it('the feature off, no account, a credit note: said at once, nobody asked', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const tenantId = us.w.ws.tenantId;
    await overrideFeatures(tenantId, { 'finance.tax_provider': false });
    try {
      for (const mode of ['draft', 'quote', 'post'] as const) {
        expect(await ask(id, mode)).toEqual(issue('legalEntityId', 'tax_provider_off'));
      }
      const input = { ...(await inputOf(id)), kind: 'credit_note' as const };
      expect(await askAt(us.admin, input)).toEqual(issue('credits', 'credit_not_ready'));
      expect(computeProviderInvoice(input, null)).toMatchObject({
        total: null,
        taxPending: false,
        issues: [{ path: 'credits', code: 'credit_not_ready' }],
      });
    } finally {
      await overrideFeatures(tenantId, { 'finance.tax_provider': true });
    }
    const legal_entity = await us.american(['CA'], null);
    const bare = await us.draft(ADDRESS.CA, [{}], { legal_entity });
    for (const mode of ['quote', 'post'] as const) {
      expect(await ask(bare.id, mode)).toEqual(issue('legalEntityId', 'provider_account_missing'));
    }
    expect(await ask(bare.id, 'draft')).toEqual({ ok: true, pending: true });
    expect(us.provider.calls).toEqual([]);
  });

  it('the lines, with the codes of every invoice, all at once in the order of the document', async () => {
    const goods = await us.product(null, { kind: 'goods' });
    const { id, lines } = await us.draft({ ...ADDRESS.CA, region: 'XX' }, [
      { quantity: 0 },
      { unit_price: SEK(100) },
      { product: goods, supply: 'services' },
      {},
    ]);
    expect(await ask(id)).toEqual({
      ok: false,
      issues: [
        { path: 'buyer_region', code: 'unknown_region' },
        { path: `lines.${lines[0]}`, code: 'quantity_zero' },
        { path: `lines.${lines[1]}`, code: 'currency_mix' },
        { path: `lines.${lines[2]}`, code: 'supply_mismatch' },
      ],
    });
    const none = await us.draft(ADDRESS.CA, []);
    expect(await ask(none.id)).toEqual(issue('lines', 'no_lines'));
    const negative = await us.draft(ADDRESS.CA, [{ unit_price: USD(-1) }]);
    expect(await ask(negative.id)).toEqual(issue(`lines.${negative.lines[0]}`, 'negative_line'));
    const credit = await us.draft(ADDRESS.OR, [{ unit_price: USD(-1) }]);
    for (const mode of ['draft', 'post'] as const) {
      expect(await ask(credit.id, mode)).toEqual(issue('total', 'total_negative'));
    }
    expect(us.provider.calls).toEqual([]);
  });

  it('a country that is none: refused as on every invoice, never an export without tax', async () => {
    const product = await us.product('software-as-a-service');
    for (const country of ['UK', 'EL', 'XX']) {
      const refused = issue('buyer_country', 'invalid_country');
      const theirs = await us.draft({ country }, [{}, { product }]);
      const own = await us.draft(ADDRESS.CA, [{}], { buyer_country: country });
      for (const { id } of [theirs, own]) {
        for (const mode of ['draft', 'quote', 'post'] as const) {
          expect(await ask(id, mode)).toEqual(refused);
        }
      }
      expect(await calculateInvoice(us.admin, theirs.id, { now: () => NOON })).toMatchObject({
        taxTotal: null,
        total: null,
        issues: refused.issues,
      });
    }
    expect(us.provider.calls).toEqual([]);
  });

  it('Puerto Rico as the country: refused with what to enter, never an export without tax', async () => {
    const legal_entity = await us.american(['PR']);
    const refused = issue('buyer_country', 'puerto_rico_is_state');
    const theirs = await us.draft({ ...ADDRESS.CA, country: 'PR', region: 'PR' }, [{}], {
      legal_entity,
    });
    const own = await us.draft(ADDRESS.CA, [{}], { legal_entity, buyer_country: 'PR' });
    for (const { id } of [theirs, own]) {
      for (const mode of ['draft', 'quote', 'post'] as const) {
        expect(await ask(id, mode)).toEqual(refused);
      }
    }
    expect(await calculateInvoice(us.admin, theirs.id, { now: () => NOON })).toMatchObject({
      taxTotal: null,
      total: null,
      issues: refused.issues,
    });
    // As it asks for it: a line for the provider.
    const right = await us.draft({ ...ADDRESS.CA, region: 'PR' }, [{}], { legal_entity });
    expect(await ask(right.id, 'draft')).toEqual({ ok: true, pending: true });
    expect(us.provider.calls).toEqual([]);
  });

  it('101 lines for the provider, more than 1,000 of any kind, and a sum no amount holds', async () => {
    const input = await inputOf((await us.draft(ADDRESS.CA)).id);
    const [line] = input.lines as [InvoiceLine];
    const many = (n: number, over: Partial<InvoiceLine> = {}) =>
      Array.from({ length: n }, (_, i) => ({ ...line, id: newId(), position: i, ...over }));
    const of = (lines: InvoiceLine[], more: Partial<InvoiceInput> = {}) =>
      askAt(us.admin, { ...input, ...more, lines });
    expect(await of(many(101))).toEqual(issue('lines', 'too_many_taxed_lines'));
    expect(await of(many(1_001))).toEqual(issue('lines', 'too_many_lines'));
    const large = many(2, { unitPrice: Number.MAX_SAFE_INTEGER });
    expect(await of(large)).toEqual(issue('total', 'out_of_range'));
    expect(us.provider.calls).toEqual([]);
    expect(await of(many(100))).toMatchObject({ ok: true });
    expect(us.provider.calls).toHaveLength(1);
  });

  it('a line whose product`s tax code is hidden needs none', async () => {
    const product = await us.product(null, { tax_code: 'US_ST' });
    const { id } = await us.draft(ADDRESS.CA, [{ product }]);
    const blind = await us.member(adminWithout({ product: ['tax_code'] }));
    expect(await ask(id, 'post', blind)).toMatchObject({ ok: true });
  });
});

describe('a failure of the provider', () => {
  it('an address it cannot place, a state it does not collect in, a day too far off', async () => {
    const lost = await us.draft({ ...ADDRESS.CA, postal_code: '00000' });
    expect(await ask(lost.id)).toEqual(issue('buyer_postal_code', 'invalid_address'));
    const legal_entity = await us.american(['CA', 'NY'], 'acct_fakeWestCoast01');
    const york = await us.draft(ADDRESS.NY, [{}], { legal_entity });
    expect(await ask(york.id)).toEqual(issue(`lines.${york.lines[0]}`, 'provider_not_registered'));
    const old = await us.draft(ADDRESS.CA, [{}], { issue_date: '2026-05-01' });
    expect(await ask(old.id)).toEqual(issue('issue_date', 'tax_date_out_of_range'));
    // The real provider has no word for it: the day is looked at.
    us.provider.answer = async () => ({ ok: false, kind: 'rejected', detail: 'http_400' });
    expect(await ask(old.id)).toEqual(issue('issue_date', 'tax_date_out_of_range'));
    const near = await us.draft(ADDRESS.CA);
    expect(await ask(near.id)).toEqual(issue('lines', 'provider_rejected'));
  });

  it('away is a wait, and none of its words reach the caller or a log', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((name) =>
      vi.spyOn(console, name),
    );
    const { id } = await us.draft(ADDRESS.CA);
    const secret = 'someone at 1 Pier said no';
    for (const kind of ['unavailable', 'invalid_address', 'not_registered', 'rejected'] as const) {
      us.provider.answer = async () => ({ ok: false, kind, detail: secret });
      const result = await ask(id);
      expect(result.ok).toBe(false);
      expect('waiting' in result && result.waiting === true).toBe(kind === 'unavailable');
      expect(JSON.stringify(result)).not.toContain('Pier');
    }
    us.provider.answer = null;
    us.provider.fake.switches.unavailable_n = 1;
    const away = { ok: false, waiting: true, detail: 'provider_unavailable' };
    expect(await ask(id, 'quote')).toEqual(away);
    expect(await ask(id, 'quote')).toMatchObject({ ok: true });
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it('an answer that does not add up is refused, never patched and never thrown', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    type Good = Extract<TaxCalcAnswer, { ok: true }>;
    const changed = async (change: (answer: Good) => void) => {
      us.provider.answer = async (real) => {
        const answer = structuredClone(await real());
        if (answer.ok) change(answer);
        return answer;
      };
      return ask(id);
    };
    const mismatch = issue('lines', 'answer_mismatch');
    const entry = (answer: Good) => {
      const [first] = answer.lines[0]?.breakdown ?? [];
      if (first === undefined) throw new Error('the answer has an entry');
      return first;
    };
    expect(
      await changed((a) => {
        a.totalTax += 1;
      }),
    ).toEqual(mismatch);
    expect(
      await changed((a) => {
        a.lines = [];
        a.totalTax = 0;
      }),
    ).toEqual(mismatch);
    // More taxed than the line is worth: found by the balance.
    expect(
      await changed((a) => {
        entry(a).taxable = 10_001;
      }),
    ).toEqual(mismatch);
    // A flat amount: a tax without a rate.
    expect(
      await changed((a) => {
        entry(a).rate = '0';
      }),
    ).toEqual(mismatch);
  });
});

describe('what is hidden from the caller', () => {
  const software = { country: 'DE', city: 'Berlin' };
  /** The type and the field, and what a filled one holds; the rest is a sound invoice. */
  const FIELDS: [TypeName, string, unknown][] = [
    ['company', 'tax_exempt', true],
    ['company', 'country', 'US'],
    ['company', 'address_line1', '1 Pier'],
    ['company', 'city', 'Bayside'],
    ['company', 'region', 'CA'],
    ['company', 'postal_code', '94110'],
    ['product', 'tax_class', 'software-as-a-service'],
    ['invoice', 'buyer_country', 'US'],
    ['invoice', 'buyer_line1', '1 Pier'],
    ['invoice', 'buyer_city', 'Bayside'],
    ['invoice', 'buyer_region', 'CA'],
    ['invoice', 'buyer_postal_code', '94110'],
    ['company', 'vat_number', VAT],
    ['invoice', 'buyer_vat_number', VAT],
  ];

  it.each(FIELDS)(
    '%s.%s: one answer, filled or empty, for a posting and a quote',
    async (type, key, value) => {
      const member = await us.member(adminWithout({ [type]: [key] }));
      const abroad = key.includes('vat_number');
      for (const held of [value, null]) {
        const own = (of: TypeName) => (of === type ? { [key]: held } : {}) as ValuesPatch;
        const product = await us.product(abroad ? 'software-as-a-service' : null, own('product'));
        // The second line has an issue of its own, which must not stand beside.
        const { id } = await us.draft(
          { ...(abroad ? software : ADDRESS.CA), ...own('company') },
          [{ product }, { quantity: 0 }],
          own('invoice'),
        );
        for (const mode of ['post', 'quote'] as const) {
          expect(await ask(id, mode, member)).toEqual(issue('id', 'tax_facts_hidden'));
        }
        expect(await ask(id, 'draft', member)).toEqual({ ok: true, pending: true });
        // The same when the document was read as the system, as a posting reads it.
        const types = requireInvoicingTypes(member.schema);
        const as = { schema: member.schema, policy: systemPolicy(), actor: member.actor };
        const read = await readDocument(us.w.ws.db, types, as, id);
        if (read === null) throw new Error('the invoice is there');
        const { header, lines } = read;
        const given = { header, lines, schema: member.schema, types, reader: member };
        const { input } = await loadInvoiceContext(member, { ...given, vat: 'draft' });
        expect(await askAt(member, input)).toEqual(issue('id', 'tax_facts_hidden'));
      }
      expect(us.provider.calls).toEqual([]);
    },
  );

  it('is no matter where it decides nothing: a VAT number at home, an address the invoice says itself', async () => {
    const noVat = await us.member(adminWithout({ company: ['vat_number'] }));
    const { id } = await us.draft({ ...ADDRESS.CA, vat_number: VAT });
    expect(await ask(id, 'post', noVat)).toMatchObject({ ok: true });
    const noCity = await us.member(adminWithout({ company: ['city'] }));
    const own = await us.draft(ADDRESS.CA, [{}], {
      buyer_line1: '2 Broad St',
      buyer_city: 'Metro',
      buyer_region: 'NY',
      buyer_postal_code: '10001',
    });
    expect(await ask(own.id, 'post', noCity)).toMatchObject({ ok: true });
  });

  it('a customer or a product that is gone is asked for like a hidden one', async () => {
    const product = await us.product(null);
    const one = await us.draft(ADDRESS.CA, [{ product }]);
    await us.to.remove('product', product);
    expect(await ask(one.id)).toEqual(issue('id', 'tax_facts_hidden'));
    const two = await us.draft(ADDRESS.CA);
    await us.to.remove('company', two.customer);
    expect(await ask(two.id)).toEqual(issue('id', 'tax_facts_hidden'));
  });

  it('a draft shows no figure and no reason, only that the tax is pending', async () => {
    const member = await us.member(adminWithout({ company: ['region'] }));
    for (const region of ['CA', 'OR', 'XX', null]) {
      const { id } = await us.draft({ ...ADDRESS.CA, region });
      const figures = await calculateInvoice(member, id, { now: () => NOON });
      expect(figures).toMatchObject({
        netTotal: 10_000,
        taxTotal: null,
        total: null,
        taxPending: true,
        breakdown: [],
        issues: [],
      });
      expect(figures.lines[0]).toMatchObject({ net: 10_000, category: null, rate: null });
    }
  });
});

describe('the one call', () => {
  it('is made with no read open, and never for a draft', async () => {
    const member = await us.member(templateRole('admin'));
    const { id } = await us.draft(ADDRESS.CA);
    expect(await ask(id, 'draft', member)).toEqual({ ok: true, pending: true });
    expect(us.provider.calls).toEqual([]);
    expect(await ask(id, 'post', member)).toMatchObject({ ok: true });
    expect(us.provider.calls.map((call) => call.open)).toEqual([0]);
    // The control: inside a read of this member the count is 1.
    const input = await inputOf(id, member);
    await member.db.read(() => askAt(member, input));
    expect(us.provider.calls.map((call) => call.open)).toEqual([0, 1]);
  });

  it('answers for the lines, the buyer and the day it was made for, and for no other', async () => {
    const { input, answer } = await taxed((await us.draft(ADDRESS.CA, [{}, {}])).id);
    const [first, second] = input.lines as [InvoiceLine, InvoiceLine];
    const facts = input.provider as NonNullable<InvoiceInput['provider']>;
    const others: Partial<InvoiceInput>[] = [
      { lines: [first] },
      { lines: [first, second, { ...second, id: newId() }] },
      { lines: [first, { ...second, quantity: 2 }] },
      { lines: [first, { ...second, unitPrice: 10_001 }] },
      { lines: [first, { ...second, supply: 'goods' }] },
      { header: { ...input.header, deliveryDate: '2026-06-16' } },
      { provider: { ...facts, taxExempt: true } },
      { provider: { ...facts, shipTo: { ...facts.shipTo, region: 'NY' } } },
    ];
    us.provider.calls.length = 0;
    for (const other of others) {
      expect(computeProviderInvoice({ ...input, ...other }, answer)).toMatchObject({
        issues: [{ path: 'lines', code: 'answer_mismatch' }],
        taxTotal: null,
        total: null,
        breakdown: [],
        taxPending: false,
      });
    }
    // Without an answer there is a net and no tax, not one of 0.
    expect(computeProviderInvoice(input, null)).toMatchObject({
      netTotal: 20_000,
      taxTotal: null,
      total: null,
      taxPending: true,
      issues: [],
    });
    expect(us.provider.calls).toEqual([]);
  });

  it('rows of another ship-to or tax class are not those that were loaded', async () => {
    const [plain, digital] = [await us.product(null), await us.product('digital-goods')];
    const lines = [{ product: plain }, { product: digital }];
    const { id, lines: ids } = await us.draft(ADDRESS.CA, lines);
    const { inputFor } = await loadedFor(us.admin, id);
    const types = requireInvoicingTypes(us.admin.schema);
    const as = { schema: us.admin.schema, policy: systemPolicy(), actor: us.admin.actor };
    const again = async () => {
      const read = await readDocument(us.w.ws.db, types, as, id);
      if (read === null) throw new Error('the invoice is there');
      return inputFor(read);
    };
    expect(await again()).not.toBeNull();
    await us.to.change('line', ids[0] as string, { product: digital });
    expect(await again()).toBeNull();
    await us.to.change('line', ids[0] as string, { product: plain });
    expect(await again()).not.toBeNull();
    await us.to.change('invoice', id, { buyer_region: 'NY' });
    expect(await again()).toBeNull();
  });
});

describe('who asks the provider', () => {
  it('the engine itself only says that it was not asked', async () => {
    const input = await inputOf((await us.draft(ADDRESS.CA)).id);
    expect(input.engine).toBe(taxEngineFor(input.taxContext.pack));
    const nothing = {} as Parameters<typeof input.engine.compute>[1];
    expect(await input.engine.compute(input.taxContext, nothing, { quote: true })).toEqual({
      ok: false,
      waiting: true,
      detail: 'ask_first',
    });
  });

  // Until T15US07 it was refused with `tax_engine_missing`.
  it('a posting does, once', async () => {
    const { id } = await us.draft(ADDRESS.CA);
    const { refused, header } = await postUs(us.admin, { id });
    expect(refused).toBeNull();
    expect(header).toMatchObject({ status: 'posted', total: 10_775 });
    expect(us.provider.calls).toHaveLength(1);
  });

  it('the job ends well and stores the line nets, no tax and no total', async () => {
    quiet.use();
    const adapter = vies();
    resetJobs();
    registerInvoicingJobs({ adapter });
    const tenantId = quiet.w.ws.tenantId;
    const { id } = await quiet.draft(ADDRESS.CA, [{}, { quantity: 2 }]);
    const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
    expect(ran.filter((run) => run.outcome !== 'done')).toEqual([]);
    const lines = await storedRows(tenantId, 'rt_invoice_line', id);
    expect(lines.map((l) => [l.net_amount, l.tax_category, l.tax_rate])).toEqual([
      [10_000, null, null],
      [20_000, null, null],
    ]);
    expect(await storedRows(tenantId, 'rt_invoice_tax', id)).toEqual([]);
    expect(await storedInvoice(tenantId, id)).toMatchObject({
      net_total: 30_000,
      tax_total: null,
      total: null,
      tax_state: 'none',
    });
    expect([quiet.provider.calls, adapter.calls]).toEqual([[], []]);
  });

  it('a draft credit note that names no invoice is refused with that alone', async () => {
    const { id, lines } = await us.draft(ADDRESS.CA);
    await inTenant(
      'admin',
      'tenant',
      us.w.ws.tenantId,
      async (c) => {
        await documentWrite(c, true);
        await must(c, 'update tenant.rt_invoice set version = version where id = $1::uuid', [id]);
        await must(c, `update tenant.rt_invoice set kind = 'credit_note' where id = $1::uuid`, [
          id,
        ]);
      },
      true,
    );
    expect(await calculateInvoice(us.admin, id, { now: () => NOON })).toMatchObject({
      lines: [{ id: lines[0], net: 10_000, category: null, rate: null }],
      breakdown: [],
      netTotal: null,
      taxTotal: null,
      total: null,
      issues: [{ path: 'credits', code: 'required' }],
    });
    expect(us.provider.calls).toEqual([]);
  });

  it('the preview says what is missing, or the figures nobody has to be asked for', async () => {
    const { id, lines } = await us.draft({ ...ADDRESS.CA, postal_code: null }, [
      {},
      { quantity: 0 },
    ]);
    const figures = await calculateInvoice(us.admin, id, { now: () => NOON });
    expect(figures).toMatchObject({ netTotal: null, taxTotal: null, total: null });
    expect(figures).toMatchObject({ taxPending: true, breakdown: [], jurisdictions: [] });
    expect(figures.issues).toEqual([
      { path: 'buyer_postal_code', code: 'required' },
      { path: `lines.${lines[1]}`, code: 'quantity_zero' },
    ]);
    expect(figures.lines.map((l) => [l.net, l.issue])).toEqual([
      [10_000, undefined],
      [null, 'quantity_zero'],
    ]);
    const free = await us.draft(ADDRESS.OR);
    expect(await calculateInvoice(us.admin, free.id, { now: () => NOON })).toEqual({
      currency: 'USD',
      taxPoint: '2026-06-15',
      lines: [
        {
          id: free.lines[0],
          net: 10_000,
          category: 'O',
          rate: '0',
          taxCode: 'US_NT',
          reason: 'us_no_sales_tax',
        },
      ],
      breakdown: [
        {
          category: 'O',
          rate: '0',
          taxCode: 'US_NT',
          taxable: 10_000,
          tax: 0,
          exemptionCode: null,
          exemptionText: null,
        },
      ],
      netTotal: 10_000,
      taxTotal: 0,
      total: 10_000,
      taxPending: false,
      jurisdictions: [
        {
          level: null,
          region: null,
          name: null,
          code: null,
          taxCode: 'US_NT',
          category: 'O',
          rate: '0',
          taxable: 10_000,
          tax: 0,
        },
      ],
      issues: [],
    });
    expect(us.provider.calls).toEqual([]);
  });
});

describe('a tenant on the template before 1540', () => {
  it('is told to upgrade for a US draft; its EU invoice is computed as before', async () => {
    const config = effectiveConfig(await loadConfigInput(us.w.ws.tenantId));
    // The objects T15US05 added, by the block of their ids.
    const objects = config.objects.filter((o) => !o.id.startsWith('01a2aeb5-e9'));
    expect(config.objects.length - objects.length).toBe(21);
    const schema = toSchemaView({ ...config, objects });
    const { db, actor, policy } = us.admin;
    const store = createRecordStore({ db, schema, policy, actor });
    const older: InvoicingContext = { ...us.admin, schema, store };
    const { id } = await us.draft({});
    for (const mode of ['draft', 'quote', 'post'] as const) {
      expect(await ask(id, mode, older)).toEqual(issue('legalEntityId', 'invoicing_not_upgraded'));
    }
    const swedish = await us.to.draft({ legal_entity: await us.to.sweden() });
    const figures = await calculateInvoice(older, swedish.id, { adapter: null });
    expect(figures).toMatchObject({ total: 12_500, issues: [] });
    expect(figures).toEqual(await calculateInvoice(us.admin, swedish.id, { adapter: null }));
    expect(figures).not.toHaveProperty('taxPending');
    expect(us.provider.calls).toEqual([]);
  });
});

describe('a formula of the tenant worked out only when shown', () => {
  it('on what the provider`s tax rests on: no figures, the reason, and not for an own address', async () => {
    const shown = (key: string, type: TypeName, formula: string): ConfigObject => {
      const field = objectOf('field', key, TYPES[type]);
      const base = { layer: us.w.ws.pin.templateId, rev: field.rev };
      const body = { ...(field.body as JsonObject), computed: { formula } };
      return { ...field, base, body } as unknown as ConfigObject;
    };
    const always = (value: string) => `IF(YEAR(TODAY()) > 2000, ${value}, ${value})`;
    const own = await usWorkspace([
      shown('region', 'company', always('"CA"')),
      shown('tax_exempt', 'company', 'YEAR(TODAY()) > 2000'),
      // No matter here: a line of the provider needs no tax code.
      shown('tax_code', 'product', always('"US_ST"')),
    ]);
    try {
      const { region: _region, ...address } = ADDRESS.CA;
      const product = await own.product(null);
      const issuesOf = async (id: string, ctx = own.admin) => {
        const { issues, netTotal, lines } = await calculateInvoice(ctx, id, { now: () => NOON });
        return { issues, netTotal, net: lines[0]?.net };
      };
      const exempt = { path: 'customer_id', code: 'value_not_stored' };
      const asks = await own.draft(address, [{ product }]);
      expect(await issuesOf(asks.id)).toEqual({
        issues: [{ path: 'buyer_region', code: 'value_not_stored' }, exempt],
        netTotal: null,
        net: null,
      });
      const says = await own.draft(address, [{ product }], { buyer_region: 'CA' });
      expect((await issuesOf(says.id)).issues).toEqual([exempt]);
      // A caller who may not see them learns nothing of them.
      const blind = await memberOf(own.w, adminWithout({ company: ['region', 'tax_exempt'] }));
      expect(await issuesOf(asks.id, blind)).toEqual({ issues: [], netTotal: 10_000, net: 10_000 });
    } finally {
      await own.close();
    }
  }, 120_000);
});
