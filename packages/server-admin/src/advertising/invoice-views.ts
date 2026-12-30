// What staff are told about a line of a platform's invoice, and about an account that has none
// (TADMS26c; Q41.1262, TADM contract section 6, points 30 and 37). Pure, as views.ts. A figure that was
// not compared, or is of another currency, is not shown.
import { INVOICE_WHY, type InvoiceRow, type MissingInvoiceRow } from '@erp/api-contract-admin';
import { type InvoiceInput, type ManagedPlatform, managedText } from '@erp/server';
import { ownRow } from './money-views.ts';
import { actOf, currencyOf, type Named, type Refusal } from './views.ts';

/** A row of `platform.ads_invoice_lines`. */
export interface StoredInvoiceLine {
  tenantId: string | null;
  platform: ManagedPlatform;
  month: string;
  accountId: string | null;
  externalId: string;
  invoicedMinor: number;
  surchargeMinor: number | null;
  taxMinor: number;
  currency: string;
  countedMinor: number | null;
  ledgerMinor: number | null;
  unexplainedMinor: number | null;
  why: readonly string[];
  ok: boolean | null;
  comparedAt: string | null;
  acceptedAt: string | null;
  acceptedNote: string | null;
  version: number;
}

export interface InvoiceFacts {
  /** The customer of the line; null: it names none. */
  tenant: Named | null;
  line: StoredInvoiceLine;
  timeZone: string | null;
  /** The country fee to be expected, as the comparison had it; null: not known. */
  expected: InvoiceInput['expected'];
  setBy: Named;
  acceptedBy: Named | null;
  /** The caller has `advertising.money`. */
  mayMoney: boolean;
}

const person = ({ id, name }: Named) => ({ id, name });

export function invoiceRowOf(facts: InvoiceFacts): InvoiceRow {
  const { tenant, line, expected, acceptedBy, mayMoney } = facts;
  ownRow(tenant?.id ?? null, [line]);
  const { invoicedMinor, surchargeMinor, taxMinor } = line;
  const known = INVOICE_WHY.filter((code) => line.why.includes(code));
  // A verdict that the row does not bear out is none.
  const fits =
    line.ok === true &&
    line.why.length === 0 &&
    line.countedMinor !== null &&
    line.ledgerMinor !== null;
  const differs = line.ok === false && known.length > 0;
  const verdict =
    line.comparedAt === null
      ? 'not_compared'
      : fits
        ? 'fits'
        : differs
          ? 'differs'
          : 'not_compared';
  const why = verdict === 'differs' ? known : [];
  const compared = verdict !== 'not_compared' && !why.includes('currency');
  // The fee that is certainly in the line: the one it names, else the one amount that can be expected.
  const expectedOne =
    expected && expected.lowMinor === expected.highMinor && expected.lowMinor <= invoicedMinor
      ? expected.lowMinor
      : null;
  const fee = surchargeMinor ?? (why.includes('surcharge_unsure') ? null : expectedOne);
  const rate = invoicedMinor > 0 && taxMinor <= invoicedMinor;
  if ((line.acceptedAt === null) !== (acceptedBy === null)) {
    throw new TypeError('who accepted stands with when');
  }
  // Only a tax that is held against the line: one of 0 that fits would set a rate of 0, beside which a
  // tax of up to 1 % passes without a question.
  const unusual = line.why.includes('tax_unusual');
  const accept: Refusal | null =
    line.acceptedAt !== null
      ? 'done'
      : !rate
        ? 'not_known'
        : !unusual
          ? 'not_open'
          : mayMoney
            ? null
            : 'no_right';
  return {
    tenantId: line.tenantId,
    tenantName: tenant?.name ?? null,
    platform: line.platform,
    platformName: managedText(`platform.${line.platform}`),
    month: line.month,
    accountId: line.accountId,
    externalId: line.externalId,
    timeZone: facts.timeZone,
    ...currencyOf(line.currency),
    invoicedMinor,
    surchargeMinor,
    taxMinor,
    withTaxMinor: invoicedMinor + taxMinor,
    mediaMinor: fee === null ? null : invoicedMinor - fee,
    ourCostMinor: fee === null ? null : fee + taxMinor,
    countedMinor: compared ? line.countedMinor : null,
    ledgerMinor: compared ? line.ledgerMinor : null,
    unexplainedMinor: compared ? line.unexplainedMinor : null,
    verdict,
    verdictText: managedText(`invoice_verdict.${verdict}`),
    why: why.map((code) => ({ code, codeText: managedText(`invoice_why.${code}`) })),
    comparedAt: verdict === 'not_compared' ? null : line.comparedAt,
    setBy: person(facts.setBy),
    accepted:
      line.acceptedAt === null || acceptedBy === null
        ? null
        : { by: person(acceptedBy), at: line.acceptedAt, note: line.acceptedNote },
    version: line.version,
    ...actOf(mayMoney ? null : 'no_right'),
    accept: actOf(accept),
  };
}

export interface MissingInvoiceFacts {
  tenant: Named | null;
  tenantId: string | null;
  platform: ManagedPlatform;
  month: string;
  accountId: string | null;
  externalId: string;
  timeZone: string | null;
  currency: string | null;
  counted: InvoiceInput['counted'];
  ledger: InvoiceInput['ledger'];
  mayMoney: boolean;
}

export function missingInvoiceRowOf(facts: MissingInvoiceFacts): MissingInvoiceRow {
  const { tenant, tenantId, counted, ledger } = facts;
  ownRow(tenant?.id ?? null, [{ tenantId }]);
  const currency = facts.currency ?? counted?.currency ?? ledger?.currency ?? null;
  return {
    tenantId,
    tenantName: tenant?.name ?? null,
    platform: facts.platform,
    platformName: managedText(`platform.${facts.platform}`),
    month: facts.month,
    accountId: facts.accountId,
    externalId: facts.externalId,
    timeZone: facts.timeZone,
    ...currencyOf(currency),
    // A sum of a month that is not settled is not what was counted.
    countedMinor: counted?.complete && counted.currency === currency ? counted.minor : null,
    ledgerMinor: ledger && ledger.currency === currency ? ledger.minor : null,
    whyText: managedText('invoice_missing'),
    ...actOf(facts.mayMoney ? null : 'no_right'),
  };
}
