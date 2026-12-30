// The engine `provider`: the tax of a US company's invoice comes from its tax provider (T15US06;
// design part 15, R4 and R5; Q15.132). `askTaxProvider` gathers the facts and makes the one call,
// always before a change; `computeProviderInvoice` turns its answer into the document's figures,
// pure, so a posting can run it again under its lock. Neither goes through `computeInvoice`, which
// calls its engine more than once, and inside the change; so the engine defined here only says
// that it was not asked. The rules are those of `./us-tax`. Nothing is written or logged, and no
// text of the provider goes into an answer. `load.ts` loads this file, so it takes only types from there.
import { isDeepStrictEqual } from 'node:util';
import { platformApi } from '@erp/db';
import { lineNet, toDecimalString } from '@erp/tax';
import { taxProviderAdapter } from '../adapters/index.ts';
import type { TaxCalcLine, TaxProviderFailure } from '../adapters/tax-provider.ts';
import { providerAccount } from '../finance/tax-provider-accounts.ts';
import type { VatDeps } from '../finance/vat.ts';
import type { MoneyCallContext } from '../money/entities.ts';
import {
  type ComputedInvoice,
  type ComputedLine,
  type ComputedRow,
  currencyOf,
  type InvoiceInput,
  inOrder,
  isCountry,
  MAX_LINES,
  type ProviderFacts,
  type ReadLine,
  readLine,
  taxPointOf,
} from './compute.ts';
import { buyerVatValid } from './tax-context.ts';
import { defineTaxEngine } from './tax-engine.ts';
import {
  assertProviderBalance,
  balanceProblem,
  documentRate,
  type ProviderDocument,
  providerAmounts,
  sumOf,
} from './us-tax/amounts.ts';
import { applyAnswer, type UsTaxLineResult, type UsTaxRow } from './us-tax/answer.ts';
import { planUsTax, type UsTaxBuyer, type UsTaxLine, type UsTaxPlan } from './us-tax/plan.ts';
import { taxRequestOf } from './us-tax/request.ts';

const FEATURE = 'finance.tax_provider';
/** Where an issue of the company stands, as those of `requirePack`. */
const AT_ENTITY = 'legalEntityId';
/** The provider refuses a tax date more than this many days before or after today. */
const TAX_DATE_WINDOW_DAYS = 31;
const DAY_MS = 86_400_000;

type Issue = ComputedInvoice['issues'][number];

/** What a tax is asked for. Two documents with equal ones have the same tax. */
interface Asked {
  currency: string;
  taxDate: string;
  shipTo: ProviderFacts['shipTo'];
  taxExempt: boolean;
  vatNumber: string | null;
  lines: UsTaxLine[];
}

/** The tax of a document, for `computeProviderInvoice`. It lives in memory only. */
export interface ProviderTaxAnswer {
  asked: Asked;
  plan: UsTaxPlan;
  tax: { totalTax: number; lines: TaxCalcLine[] };
  /** What a posting stores or goes by; null when no line was one for the provider. */
  calculationId: string | null;
  accountRef: string | null;
  expiresAt: string | null;
}

export type ProviderTaxResult =
  /** A draft with lines for the provider, which was not asked. */
  | { ok: true; pending: true }
  | { ok: true; pending?: false; answer: ProviderTaxAnswer }
  | { ok: false; waiting?: false; issues: Issue[] }
  /** The provider cannot answer now; asking again later may help. */
  | { ok: false; waiting: true; detail: string };

export interface ComputedProviderLine extends ComputedLine {
  tax: number | null;
  /** In the company's currency; null while the exchange rate is not known. */
  netBase: number | null;
}

/** One row per line and jurisdiction; the base amounts are absent without an exchange rate. */
export type ComputedProviderRow = ComputedRow & UsTaxRow;

export interface ComputedProviderInvoice extends Omit<ComputedInvoice, 'lines' | 'breakdown'> {
  lines: ComputedProviderLine[];
  breakdown: ComputedProviderRow[];
  /** The totals in the company's currency; null while the exchange rate is not known. */
  base: { net: number; tax: number; total: number } | null;
  /** The tax is not known, and is never 0 for that. */
  taxPending: boolean;
}

// ---------- the lines ----------

interface ReadInvoice {
  /** Every line in the order of the document. */
  all: ReadLine[];
  asked: Asked;
  /** What stands against the document whatever its tax is: those of the header, then the lines. */
  issues: { header: Issue[]; lines: Map<string, string> };
}

function factsOf(input: InvoiceInput): ProviderFacts {
  if (input.provider === undefined) {
    throw new Error('the input was loaded for another tax engine');
  }
  return input.provider;
}

/** The lines as every invoice reads them, except that none needs a tax code here. */
function readInvoice(input: InvoiceInput): ReadInvoice {
  const { shipTo, taxExempt } = factsOf(input);
  const currency = currencyOf(input);
  const header: Issue[] = [];
  // Its tax is what the invoice was posted with, never a new question (T15US09).
  if (input.kind === 'credit_note') header.push({ path: 'credits', code: 'credit_not_ready' });
  const tooMany = input.lines.length > MAX_LINES;
  if (tooMany) header.push({ path: 'lines', code: 'too_many_lines' });
  if (input.lines.length === 0) header.push({ path: 'lines', code: 'no_lines' });
  const given = tooMany ? [] : inOrder(input.lines);
  const unsound = new Map<string, string>();
  const lines: UsTaxLine[] = [];
  const all = given.map((line) => {
    const { product } = line;
    const read = readLine(
      product === null
        ? line
        : { ...line, product: { ...product, hidden: { ...product.hidden, taxCode: false } } },
      currency,
      input.kind,
    );
    if ('issue' in read) unsound.set(read.id, read.issue);
    else {
      const { quantity, supply } = read.line;
      lines.push({
        id: read.id,
        net: lineNet(read.line),
        // `readLine` refused one of more digits.
        quantity: toDecimalString(quantity, 6) ?? '',
        supply,
        taxClass: product?.taxClass ?? null,
      });
    }
    return read;
  });
  return {
    all,
    asked: {
      currency,
      taxDate: taxPointOf(input.header, input.entity.today),
      shipTo,
      taxExempt,
      vatNumber: input.buyer.vatNumber,
      lines,
    },
    issues: { header, lines: unsound },
  };
}

// ---------- the figures ----------

type Amounts = ProviderDocument<UsTaxLineResult & { net: number; netBase: number }>;
type Judged = { amounts: Amounts; based: boolean } | { issue: Issue };
const MISMATCH: Issue = { path: 'lines', code: 'answer_mismatch' };
const TOO_LARGE: Issue = { path: 'total', code: 'out_of_range' };

/** `run`, or null when an amount is too large to be one. */
function inRange<T>(run: () => T): T | null {
  try {
    return run();
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** The answer as amounts of the document, unless it is one of other lines or does not fit them. */
function amountsOf(input: InvoiceInput, asked: Asked, answer: ProviderTaxAnswer): Judged {
  if (!isDeepStrictEqual(asked, answer.asked)) return { issue: MISMATCH };
  const applied = applyAnswer(answer.plan, asked.lines, answer.tax);
  if (!applied.ok) return { issue: MISMATCH };
  const nets = new Map(asked.lines.map(({ id, net }) => [id, net]));
  const from = asked.currency;
  const { baseCurrency } = input.entity;
  const rate = input.exchangeRate ?? (from === baseCurrency ? '1' : null);
  // Without a rate the document still has to add up in its own currency.
  const to = rate === null ? from : baseCurrency;
  // Outside `inRange`: a rate that is none is the caller's mistake, not a large amount.
  const exchangeRate = documentRate(from, to, rate ?? '1');
  const lines = applied.lines.map((line) => ({ ...line, net: nets.get(line.lineId) as number }));
  const amounts = inRange(() =>
    providerAmounts({ lines, rows: applied.rows, from, to, exchangeRate }),
  );
  return amounts === null ? { issue: TOO_LARGE } : { amounts, based: rate !== null };
}

/** The issues of the header in front, then those of the lines in the order of the document. */
const listed = (all: readonly ReadLine[], header: Issue[], of: (id: string) => string[]) => [
  ...header,
  ...all.flatMap(({ id }) => of(id).map((code) => ({ path: `lines.${id}`, code }))),
];

/**
 * The figures of an invoice of a provider's company, from rows already read and the answer of
 * `askTaxProvider`; null while there is none, and then there is a net and no tax. An answer that
 * was given for other lines, another buyer or another day is `answer_mismatch`, never asked again.
 * Throws when the document does not add up: `askTaxProvider` gives no such answer.
 */
export function computeProviderInvoice(
  input: InvoiceInput,
  answer: ProviderTaxAnswer | null,
): ComputedProviderInvoice {
  const { all, asked, issues } = readInvoice(input);
  const netOf = new Map(asked.lines.map(({ id, net }) => [id, net]));
  const none = {
    category: null,
    rate: null,
    taxCode: null,
    reason: null,
    tax: null,
    netBase: null,
  };
  const document: ComputedProviderInvoice = {
    currency: asked.currency,
    taxPoint: asked.taxDate,
    lines: all.map(({ id }) => {
      const issue = issues.lines.get(id);
      return { id, net: netOf.get(id) ?? null, ...none, ...(issue === undefined ? {} : { issue }) };
    }),
    breakdown: [],
    netTotal: null,
    taxTotal: null,
    total: null,
    base: null,
    taxPending: false,
    issues: listed(all, issues.header, (id) => {
      const code = issues.lines.get(id);
      return code === undefined ? [] : [code];
    }),
  };
  if (document.issues.length > 0) return document;
  if (answer === null) {
    const netTotal = inRange(() => sumOf([...netOf.values()]));
    return netTotal === null
      ? { ...document, issues: [TOO_LARGE] }
      : { ...document, netTotal, taxPending: true };
  }
  const judged = amountsOf(input, asked, answer);
  if ('issue' in judged) return { ...document, issues: [judged.issue] };
  const { amounts, based } = judged;
  assertProviderBalance(amounts, 'invoice');
  const { totals } = amounts;
  const codes = new Map(input.taxContext.codes.map((code) => [code.code, code]));
  return {
    ...document,
    lines: amounts.lines.map(({ lineId, netBase, ...line }) => ({
      id: lineId,
      ...line,
      netBase: based ? netBase : null,
    })),
    breakdown: amounts.rows.map(({ taxableBase, taxBase, ...row }) => {
      const code = codes.get(row.taxCode);
      return {
        ...row,
        exemptionCode: code?.exemptionCode ?? null,
        exemptionText: code?.exemptionText === undefined ? null : { ...code.exemptionText },
        ...(based ? { taxableBase, taxBase } : {}),
      };
    }),
    netTotal: totals.net,
    taxTotal: totals.tax,
    total: totals.total,
    base: based ? { net: totals.netBase, tax: totals.taxBase, total: totals.totalBase } : null,
    issues: totals.total < 0 ? [{ path: 'total', code: 'total_negative' }] : [],
  };
}

// ---------- the question ----------

const refused = (path: string, code: string): ProviderTaxResult => ({
  ok: false,
  issues: [{ path, code }],
});

/**
 * Whether something the tax rests on is hidden from the caller. A hidden VAT number counts where it
 * decides: digital services to a buyer in the EU. That is asked of the rules with every line of the
 * document, also one with an issue of its own, and without the number: what it holds changes nothing.
 */
function factsHidden(input: InvoiceInput): boolean {
  const { hidden, shipTo } = factsOf(input);
  if (hidden.shipTo || hidden.taxExempt) return true;
  if (input.lines.some((line) => line.product?.hidden.taxClass === true)) return true;
  if (!hidden.vatNumber) return false;
  const plan = planUsTax({
    pack: input.taxContext.pack,
    registrations: [],
    buyer: { ...shipTo, vatNumber: null, vatValid: null, taxExempt: false },
    lines: input.lines.map(({ id, supply, product }) => ({
      id,
      net: 0,
      quantity: '1',
      supply: supply ?? 'services',
      taxClass: product?.taxClass ?? null,
    })),
  });
  return !plan.ok && plan.issues.some(({ code }) => code === 'regime_not_supported');
}

/** The buyer of the plan; a VAT number says something of a buyer abroad only. */
async function buyerOf(
  ctx: MoneyCallContext,
  { shipTo, taxExempt, vatNumber }: Asked,
  legalEntityId: string,
  deps: VatDeps,
): Promise<UsTaxBuyer> {
  const abroad = shipTo.country !== null && shipTo.country !== 'US';
  const checked =
    abroad && vatNumber !== null
      ? await buyerVatValid(ctx, { vatNumber, legalEntityId, ask: 'draft' }, deps)
      : null;
  return { ...shipTo, taxExempt, vatNumber, vatValid: checked?.valid ?? null };
}

/** A failure in this platform's words; what the provider wrote stays here. */
function failureOf(
  { kind, detail }: TaxProviderFailure,
  { asked, plan, now }: { asked: Asked; plan: UsTaxPlan; now: Date },
): ProviderTaxResult {
  switch (kind) {
    case 'unavailable':
      return { ok: false, waiting: true, detail: 'provider_unavailable' };
    case 'invalid_address':
      return refused('buyer_postal_code', 'invalid_address');
    case 'not_registered':
      return refused(`lines.${plan.provider[0]?.lineId}`, 'provider_not_registered');
    case 'rejected': {
      // Stripe names no code for it, so the day itself is looked at too.
      const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
      const days = Math.abs(Date.parse(`${asked.taxDate}T00:00:00Z`) - today) / DAY_MS;
      return detail.startsWith('tax_date_window') || days > TAX_DATE_WINDOW_DAYS
        ? refused('issue_date', 'tax_date_out_of_range')
        : refused('lines', 'provider_rejected');
    }
  }
}

/**
 * The tax of an invoice of a provider's company, from the input `loadInvoiceContext` made with the
 * caller's store. `draft` never asks the provider: a draft with lines for it is `pending`. `quote`
 * and `post` ask once for the whole invoice. It takes connections of its own and may wait for the
 * provider: call it before a `commitChange`, never inside one. Every issue comes back together,
 * except the one of a hidden fact, which stands alone: another could tell what is hidden.
 */
export async function askTaxProvider(
  ctx: MoneyCallContext,
  input: InvoiceInput,
  mode: 'draft' | 'quote' | 'post',
  deps: VatDeps = {},
): Promise<ProviderTaxResult> {
  const { legalEntityId, upgraded } = factsOf(input);
  if (input.kind === 'credit_note') return refused('credits', 'credit_not_ready');
  const runtime = await platformApi().tenant_runtime(ctx.tenant.id);
  if (!runtime?.features.includes(FEATURE)) return refused(AT_ENTITY, 'tax_provider_off');
  if (!upgraded) return refused(AT_ENTITY, 'invoicing_not_upgraded');
  // At the path of `hidden_field`, and no word of which field it is.
  if (factsHidden(input)) {
    return mode === 'draft' ? { ok: true, pending: true } : refused('id', 'tax_facts_hidden');
  }

  const { all, asked, issues } = readInvoice(input);
  const buyer = await buyerOf(ctx, asked, legalEntityId, deps);
  const plan = planUsTax({
    pack: input.taxContext.pack,
    registrations: input.entity.registrations,
    buyer,
    lines: asked.lines,
  });
  const planned = plan.ok ? [] : plan.issues;
  // The plan judges only the form of a country: `UK` or `EL` would be an export without tax.
  const { country } = asked.shipTo;
  const noCountry =
    country !== null &&
    !isCountry(country) &&
    !planned.some(({ code }) => code === 'invalid_country');
  const found = listed(
    all,
    [
      ...issues.header,
      ...(noCountry ? [{ path: 'buyer_country', code: 'invalid_country' }] : []),
      ...planned.flatMap(({ lineId, field, code }) =>
        lineId === null ? [{ path: field, code }] : [],
      ),
    ],
    (id) => {
      const own = issues.lines.get(id);
      if (own !== undefined) return [own];
      return planned.flatMap(({ lineId, code }) => (lineId === id ? [code] : []));
    },
  );
  if (!plan.ok || found.length > 0) return { ok: false, issues: found };
  // Before the call: such an invoice has no total whatever its tax is.
  if (inRange(() => sumOf(asked.lines.map(({ net }) => net))) === null) {
    return { ok: false, issues: [TOO_LARGE] };
  }

  let answer: ProviderTaxAnswer = {
    asked,
    plan,
    tax: { totalTax: 0, lines: [] },
    calculationId: null,
    accountRef: null,
    expiresAt: null,
  };
  if (plan.provider.length > 0) {
    if (mode === 'draft') return { ok: true, pending: true };
    const account = await providerAccount(ctx.db, legalEntityId);
    if (account === null) return refused(AT_ENTITY, 'provider_account_missing');
    const { accountRef } = account;
    const { currency, taxDate } = asked;
    const said = await taxProviderAdapter().calculate(
      accountRef,
      taxRequestOf(plan, { currency, taxDate, buyer }),
    );
    if (!said.ok) return failureOf(said, { asked, plan, now: deps.now?.() ?? new Date() });
    const { calculationId, expiresAt, totalTax, lines } = said;
    answer = { asked, plan, tax: { totalTax, lines }, calculationId, accountRef, expiresAt };
  }
  const judged = amountsOf(input, asked, answer);
  if ('issue' in judged) return { ok: false, issues: [judged.issue] };
  if (balanceProblem(judged.amounts, 'invoice') !== null) return { ok: false, issues: [MISMATCH] };
  if (judged.amounts.totals.total < 0) return refused('total', 'total_negative');
  return { ok: true, answer };
}

// `computeInvoice` reaches this one (the job, a posting): it makes that a wait without figures.
defineTaxEngine('provider', {
  name: 'provider',
  compute: async () => ({ ok: false, waiting: true, detail: 'ask_first' }),
});
