// Helpers of the tests that tax a US company's invoice through the provider (T15US06): a workspace
// with one US entity (the `us` pack, two registrations, an account) and the fake provider over a
// folder of its own, which counts its calls. The caller puts back what it replaced: `close()`.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { type CountryPack, createRegistry, PACKS } from '@erp/country-packs';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { RoleDef } from '@erp/permissions';
import type { ValuesPatch } from '@erp/records';
import { expect } from 'vitest';
import type {
  TaxCalcAnswer,
  TaxCalcRequest,
  TaxProvider,
} from '../../../src/adapters/tax-provider.ts';
import { setTaxProviderForTests } from '../../../src/adapters/tax-provider-choice.ts';
import { type FakeTaxProvider, fakeTaxProvider } from '../../../src/adapters/tax-provider-fake.ts';
import { createRegistration } from '../../../src/finance/registrations.ts';
import { setProviderAccount } from '../../../src/finance/tax-provider-accounts.ts';
import type { InvoiceInput } from '../../../src/invoicing/compute.ts';
import { type InvoicingContext, requireInvoicingTypes } from '../../../src/invoicing/context.ts';
import { InvoicingNotFound } from '../../../src/invoicing/errors.ts';
import { type LoadedInvoice, loadInvoiceContext } from '../../../src/invoicing/load.ts';
import { type PostDeps, type PostInput, postInvoice } from '../../../src/invoicing/post.ts';
import { rowsOf } from '../../../src/invoicing/rows.ts';
import {
  askTaxProvider,
  type ComputedProviderInvoice,
  type ProviderTaxResult,
} from '../../../src/invoicing/tax-provider-engine.ts';
import { assertProviderBalance, type ProviderRow } from '../../../src/invoicing/us-tax/amounts.ts';
import { applyPack } from '../../../src/packs/index.ts';
import { usePackRegistryForTests } from '../../../src/packs/registry.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { objectOf } from '../../procedures/support.ts';
import {
  type DocumentMaker,
  documentMaker,
  type InvoicingWorkspace,
  ISSUED,
  invoicingWorkspace,
  memberOf,
  refusal,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  templateRole,
} from '../support.ts';

export const USD = (amount: number) => ({ amount, currency: 'USD' });
export const ACCOUNT = 'acct_engineTest0001';
/** Noon of the day the invoices of `documentMaker` are issued, for the fake and the engine. */
export const NOON = new Date(`${ISSUED}T12:00:00Z`);

/** What the fake takes for now; a test that moves it puts `NOON` back. */
export const clock = { now: NOON };

/** An address the fake knows: 6 + 1.25 + 0.5, 4 + 4.5 + 0.375 and 5 + 4.9999 + 0.25 per cent. */
export const ADDRESS = {
  CA: { address_line1: '1 Pier', city: 'Bayside', region: 'CA', postal_code: '94110' },
  NY: { address_line1: '2 Broad St', city: 'Metro', region: 'NY', postal_code: '10001' },
  TX: { address_line1: '3 Hill Rd', city: 'Capitol', region: 'TX', postal_code: '78701' },
  /** A state where the company holds no registration. */
  WA: { address_line1: '4 Pine St', city: 'Rainport', region: 'WA', postal_code: '98101' },
  /** A state without sales tax. */
  OR: { address_line1: '5 Oak St', city: 'Salem', region: 'OR', postal_code: '97301' },
} as const;

/** The provider of a test: the fake, or what `answer` puts in its place, counted. */
export interface CountedProvider extends TaxProvider {
  fake: FakeTaxProvider;
  calls: { account: string; request: TaxCalcRequest; open: number }[];
  answer: ((real: () => Promise<TaxCalcAnswer>) => Promise<TaxCalcAnswer>) | null;
}

export interface UsWorkspace {
  w: InvoicingWorkspace;
  admin: InvoicingContext;
  to: DocumentMaker;
  /** The US entity. */
  seller: string;
  provider: CountedProvider;
  /** The folder of the fake, with one per account (head of `tax-provider-fake.ts`). */
  store: string;
  /** A US entity more: the pack applied, registered in these states, with `account` unless null. */
  american: (states: readonly string[], account?: string | null) => Promise<string>;
  /** A member whose reads are counted: `provider.calls` says how many were open at a call. */
  member: (role: RoleDef) => Promise<InvoicingContext>;
  /** A draft of `seller` for a customer with these values; lines are 100.00 USD unless they say so. */
  draft: (
    customer: ValuesPatch,
    lines?: ValuesPatch[],
    header?: ValuesPatch,
  ) => Promise<{ id: string; lines: string[]; customer: string }>;
  product: (taxClass: string | null, values?: ValuesPatch) => Promise<string>;
  /** Makes this workspace's provider the one of the module again. */
  use: () => void;
  close: () => Promise<void>;
}

/** The `us` pack in which `digital-goods` is a class the fake exempts; put back with `null`. */
export function useExemptClass(): void {
  const packs = structuredClone(PACKS) as CountryPack[];
  const digital = packs
    .find((pack) => pack.id === 'us')
    ?.tax?.taxClasses?.find((c) => c.id === 'digital-goods');
  if (digital === undefined) throw new Error('the us pack has the class digital-goods');
  digital.providerTaxCode = 'txcd_90000001';
  usePackRegistryForTests(createRegistry(packs));
}

/** `extra`: objects of the tenant's own, published with the workspace. */
export async function usWorkspace(extra: ConfigObject[] = []): Promise<UsWorkspace> {
  const w = await invoicingWorkspace(extra);
  await overrideFeatures(w.ws.tenantId, { 'finance.tax_provider': true });
  let open = 0;
  // The handle itself, not one around it: `commitChange` writes only through one of `getTenantDb`.
  const counted = getTenantDb(w.ws.tenantId);
  const read = counted.read.bind(counted);
  counted.read = (fn) =>
    read(async (tx) => {
      open += 1;
      try {
        return await fn(tx);
      } finally {
        open -= 1;
      }
    });
  const member = (role: RoleDef) => memberOf(w, role, counted);
  const admin = await memberOf(w, templateRole('admin'));
  const to = documentMaker(w, admin);

  const dir = await mkdtemp(join(tmpdir(), 'us-tax-engine-'));
  const fake = fakeTaxProvider({ dir, now: () => clock.now });
  const provider: CountedProvider = {
    provider: 'fake',
    fake,
    calls: [],
    answer: null,
    calculate: async (account, request) => {
      provider.calls.push({ account, request, open });
      const real = () => fake.calculate(account, request);
      return provider.answer === null ? real() : provider.answer(real);
    },
    recordTransaction: (account, r) => fake.recordTransaction(account, r),
    reverseTransaction: (account, r) => fake.reverseTransaction(account, r),
  };
  const use = () => setTaxProviderForTests(provider);
  use();

  const american: UsWorkspace['american'] = async (states, account = ACCOUNT) => {
    const { id } = await w.addEntity({ country: 'US', baseCurrency: 'USD' });
    await applyPack(w.ctx, { legalEntityId: id });
    for (const region of states) {
      await createRegistration(w.ctx, {
        legalEntityId: id,
        country: 'US',
        region,
        scheme: 'us_sales_tax',
        validFrom: '2026-01-01',
      });
    }
    if (account !== null) {
      await setProviderAccount(w.ctx, {
        legalEntityId: id,
        accountRef: account,
        expectedVersion: 0,
      });
    }
    return id;
  };
  const seller = await american(['CA', 'NY']);
  return {
    w,
    admin,
    to,
    seller,
    provider,
    store: dir,
    american,
    member,
    draft: async (values, lines = [{}], header = {}) => {
      const customer = await to.company({ country: 'US', ...values });
      const made = await to.draft(
        { legal_entity: seller, customer, ...header },
        lines.map((line) => ({ unit_price: USD(10_000), ...line })),
      );
      return { ...made, customer };
    },
    product: (taxClass, values = {}) =>
      to.product({ ...(taxClass === null ? {} : { tax_class: taxClass }), ...values }),
    use,
    close: async () => {
      setTaxProviderForTests(null);
      usePackRegistryForTests(null);
      await rm(dir, { recursive: true, force: true });
    },
  };
}

/** What the loader makes of the invoice `id` for a member, everything read through their store. */
export async function loadedFor(ctx: InvoicingContext, id: string): Promise<LoadedInvoice> {
  const types = requireInvoicingTypes(ctx.schema);
  const [header] = await ctx.store.getMany(types.invoice.id, [id]);
  if (header === undefined) throw new InvoicingNotFound();
  const lines = await rowsOf(ctx.store, types.line, id);
  const given = { header, lines, schema: ctx.schema, types, reader: ctx, vat: 'draft' as const };
  return loadInvoiceContext(ctx, given, { now: () => NOON });
}

/** `askTaxProvider` at noon of the day the invoices are issued. */
export const askAt = (
  ctx: InvoicingContext,
  input: InvoiceInput,
  mode: 'draft' | 'quote' | 'post' = 'post',
): Promise<ProviderTaxResult> =>
  askTaxProvider(
    ctx,
    input,
    mode === 'quote' ? { quoteOf: { typeId: TYPES.invoice, id: newId() } } : mode,
    { now: () => NOON },
  );

/** `assertProviderBalance` on a computed invoice, in both currencies. */
export function expectProviderBalance(computed: ComputedProviderInvoice): void {
  const { base, netTotal, taxTotal, total } = computed;
  if (base === null || netTotal === null || taxTotal === null || total === null) {
    throw new Error('the invoice has no totals');
  }
  expect(() =>
    assertProviderBalance(
      {
        lines: computed.lines.map((line) => ({
          lineId: line.id,
          net: line.net as number,
          tax: line.tax as number,
          netBase: line.netBase as number,
        })),
        rows: computed.breakdown.map((row) => ({
          ...row,
          taxableBase: row.taxableBase as number,
          taxBase: row.taxBase as number,
        })),
        totals: {
          net: netTotal,
          tax: taxTotal,
          total,
          netBase: base.net,
          taxBase: base.tax,
          totalBase: base.total,
        },
      },
      'invoice',
    ),
  ).not.toThrow();
}

// ---------- posting ----------

/**
 * Posts an invoice of a US company as `client`, at noon of the day it is issued; `refused` is what
 * `refusal` says, or the answer of a draft that waits, or null. The figures of a posted one must
 * balance per line and jurisdiction: `post` of `../support.ts` adds up per category and rate, which
 * is the form of the other engine.
 */
export async function postUs(
  client: InvoicingContext,
  input: Pick<PostInput, 'id'> & Partial<PostInput>,
  deps: PostDeps = {},
): Promise<{ refused: unknown; header: Stored }> {
  const { tenantId } = client.db;
  const { version } = await storedInvoice(tenantId, input.id);
  const call = { commandId: newId(), expectedVersion: version, ...input };
  const refused = await postInvoice(client, call, { adapter: null, now: () => NOON, ...deps }).then(
    (answer) => ('nextAttemptAt' in answer ? answer : null),
    refusal,
  );
  if (refused === null) await expectStoredBalance(tenantId, input.id);
  return { refused, header: await storedInvoice(tenantId, input.id) };
}

/** `assertProviderBalance` on what is stored of a posted invoice. */
export async function expectStoredBalance(tenantId: string, id: string): Promise<void> {
  const header = await storedInvoice(tenantId, id);
  const lines = await storedRows(tenantId, 'rt_invoice_line', id);
  const taxes = await storedRows(tenantId, 'rt_invoice_tax', id);
  const amount = (row: Stored, column: string): number => {
    expect(row[column], column).toEqual(expect.any(Number));
    return row[column] as number;
  };
  const rows = taxes.map(
    (row) =>
      ({
        key: row.id,
        lineId: row.line_id,
        taxCode: row.tax_code,
        category: row.category,
        rate: String(row.rate),
        taxable: amount(row, 'taxable'),
        tax: amount(row, 'tax'),
        taxableBase: amount(row, 'taxable_base'),
        taxBase: amount(row, 'tax_base'),
        level: row.jurisdiction_level,
        region: row.jurisdiction_region,
        name: row.jurisdiction_name,
        code: row.jurisdiction_code,
        reason: row.taxability_reason,
      }) as ProviderRow,
  );
  expect(() =>
    assertProviderBalance(
      {
        lines: lines.map((line) => ({
          lineId: line.id,
          net: amount(line, 'net_amount'),
          tax: rows.filter((r) => r.lineId === line.id).reduce((sum, r) => sum + r.tax, 0),
          netBase: amount(line, 'net_base'),
          taxCode: line.posted_tax_code as ProviderRow['taxCode'],
        })),
        rows,
        totals: {
          net: amount(header, 'net_total'),
          tax: amount(header, 'tax_total'),
          total: amount(header, 'total'),
          netBase: amount(header, 'net_total_base'),
          taxBase: amount(header, 'tax_total_base'),
          totalBase: amount(header, 'total_base'),
        },
      },
      header.kind === 'credit_note' ? 'credit_note' : 'invoice',
    ),
  ).not.toThrow();
}

// ---------- the template before 1540 ----------

/** The fields T15US05 added, by type. */
const ADDED = {
  company: ['address_line1', 'city', 'region', 'postal_code', 'tax_exempt'],
  product: ['tax_class'],
  invoice: [
    'buyer_line1',
    'buyer_city',
    'buyer_region',
    'buyer_postal_code',
    'tax_state',
    'tax_calculation_ref',
    'tax_account_ref',
    'tax_transaction_ref',
  ],
  line: ['credits_line'],
  tax: [
    'line',
    'jurisdiction_level',
    'jurisdiction_region',
    'jurisdiction_name',
    'jurisdiction_code',
    'taxability_reason',
  ],
} as const;

/** Objects for `invoicingWorkspace` that take the template back to the one before migration 1540. */
export const templateBefore1540 = (templateId: string): ConfigObject[] =>
  (Object.keys(ADDED) as (keyof typeof ADDED)[]).flatMap((type) =>
    ADDED[type].map((key) => {
      const { id, kind, rev } = objectOf('field', key, TYPES[type]);
      const base = { layer: templateId, rev };
      return { id, kind, key, rev, base, removed: true } as unknown as ConfigObject;
    }),
  );

/** The waits of a document as stored, ended ones too, in the order they were made. */
export const waitsOf = (tenantId: string, documentId: string): Promise<Stored[]> =>
  sql<Stored>(
    tenantId,
    'select * from tenant.invoicing_tax_waits where document_id = $1::uuid order by id',
    [documentId],
  );
