// The Peppol BIS Billing 3.0 UBL writer (design part 15, D18 and 4.2). `toUbl` builds the UBL 2.1
// tree in schema order with `el` and `leaf` and prints it with `writeXml`; absent and
// white-space-only members leave no element. It writes what it is given: judging the content is
// `checkInvoice`'s job. It throws a RangeError only for what it cannot write (bad `digits`, an
// amount that is not a safe integer, a quantity or rate that is not decimal text, a character XML
// 1.0 forbids). Type 380 is an `Invoice`, type 381 a `CreditNote` (no `cbc:DueDate`: BT-9 is
// `PaymentMeans/PaymentDueDate`, and a due date without payment means is not written, as
// `PaymentMeansCode` is mandatory and not for the writer to invent). BG-3 is written when
// `preceding` is given; BT-6 and the second `TaxTotal` (BT-111) only when `taxCurrency` is given.
// A JavaScript caller's input gets a defined answer, never a TypeError or a silently changed file:
// a null or missing object member (`seller`, `buyer`, `paymentMeans`, `preceding`, `totals`) is
// absent and a null or missing list (`lines`, `taxRows`, `addressLines`) is empty; a member of
// another type, a list entry that is not an object, a text that is not a string and a fourth
// address line are RangeErrors naming what is wrong (docs/DECISIONS.md, T15XS10).

import type { EInvoice, Line, Party, PaymentMeans, TaxRow } from './model.ts';
import { el, leaf, writeXml, type XmlNode } from './xml.ts';

/** BT-24: the Peppol BIS Billing 3.0 specification identifier. */
export const CUSTOMIZATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
/** BT-23: the Peppol billing business process. */
export const PROFILE_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

/** A format `toUbl` writes, chosen by its id: the syntax and the two header identifiers. */
export interface EInvoiceFormat {
  readonly id: string;
  readonly syntax: 'ubl';
  readonly customizationId: string;
  readonly profileId: string;
}

/** The formats `toUbl` writes; the first is the default. Country packs add entries as data. */
export const EINVOICE_FORMATS: readonly EInvoiceFormat[] = Object.freeze([
  Object.freeze({
    id: 'peppol-bis-3',
    syntax: 'ubl',
    customizationId: CUSTOMIZATION_ID,
    profileId: PROFILE_ID,
  } as const),
]);

const NS_INVOICE = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2';
const NS_CREDIT_NOTE = 'urn:oasis:names:specification:ubl:schema:xsd:CreditNote-2';
const NS_CAC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2';
const NS_CBC = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2';

const QUANTITY = /^-?[0-9]+(\.[0-9]+)?$/;
const RATE = /^[0-9]+(\.[0-9]+)?$/;

/** `value` minor units printed with exactly `digits` decimals, in integer arithmetic (never `-0`). */
function formatAmount(value: number, digits: number, what: string): string {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`${what} must be a safe integer of minor units, got ${String(value)}`);
  }
  const negative = value < 0;
  // A safe integer prints as plain digits (no exponent below 1e21).
  let text = String(Math.abs(value)).padStart(digits + 1, '0');
  if (digits > 0) text = `${text.slice(0, -digits)}.${text.slice(-digits)}`;
  return negative ? `-${text}` : text;
}

type Ctx = { currency: string; digits: number };

/** The type of a value as a message names it (`null`, `array`, `number`, ...). */
function kind(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * A value as a message shows it, never throwing (`JSON.stringify` throws on a BigInt or a cycle):
 * a string quoted, a number, boolean, null or undefined as itself, a BigInt with `n`, else its type.
 */
function shown(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'bigint') return `${String(value)}n`;
  if (value === null || ['undefined', 'number', 'boolean'].includes(typeof value)) {
    return String(value);
  }
  return kind(value);
}

/** An object member: null or undefined is absent (null); an array or a value of another type is a RangeError. */
function objectOf<T>(value: T | null | undefined, what: string): T | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new RangeError(`${what} must be an object or null, got ${kind(value)}`);
  }
  return value;
}

/** A list member: null or undefined is empty; another type, or an entry that is not an object, is a RangeError. */
function listOf<T>(value: readonly T[] | null | undefined, what: string): readonly T[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) throw new RangeError(`${what} must be an array, got ${kind(value)}`);
  // An indexed walk, not `forEach`: a hole of a sparse array is an entry too (undefined), never skipped.
  for (let i = 0; i < value.length; i++) {
    const entry: unknown = value[i];
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new RangeError(`${what}[${i}] must be an object, got ${kind(entry)}`);
    }
  }
  return value;
}

function amountLeaf(name: string, value: number, ctx: Ctx, what: string): XmlNode | null {
  return leaf(name, formatAmount(value, ctx.digits, what), { currencyID: ctx.currency });
}

function checkQuantity(text: string, what: string): string {
  if (typeof text !== 'string' || !QUANTITY.test(text)) {
    throw new RangeError(`${what} must be decimal text, got ${shown(text)}`);
  }
  return text;
}

function checkRate(text: string, what: string): string {
  if (typeof text !== 'string' || !RATE.test(text)) {
    throw new RangeError(`${what} must be a non-negative decimal text, got ${shown(text)}`);
  }
  return text;
}

/** `cac:TaxCategory` / `cac:ClassifiedTaxCategory`: `Percent` is left out for category `O`. */
function taxCategory(
  name: string,
  category: string,
  rate: string,
  what: string,
  exemptionCode: string | null,
  exemptionText: string | null,
): XmlNode | null {
  return el(
    name,
    null,
    leaf('cbc:ID', category),
    category === 'O' ? null : leaf('cbc:Percent', checkRate(rate, what)),
    leaf('cbc:TaxExemptionReasonCode', exemptionCode),
    leaf('cbc:TaxExemptionReason', exemptionText),
    el('cac:TaxScheme', null, leaf('cbc:ID', 'VAT')),
  );
}

/**
 * Address lines go to `StreetName`, `AdditionalStreetName` and `AddressLine/Line`, in that order.
 * A fourth line has no place (BT-162 is the last), so it is a RangeError rather than dropped.
 */
function postalAddress(party: Party, what: string): XmlNode | null {
  const raw: unknown = party.addressLines;
  if (raw !== null && raw !== undefined && !Array.isArray(raw)) {
    throw new RangeError(`${what}.addressLines must be an array, got ${kind(raw)}`);
  }
  const lines: readonly (string | null | undefined)[] = Array.isArray(raw) ? raw : [];
  if (lines.length > 3) {
    throw new RangeError(`${what}.addressLines holds ${lines.length} lines; at most 3 are written`);
  }
  return el(
    'cac:PostalAddress',
    null,
    leaf('cbc:StreetName', lines[0]),
    leaf('cbc:AdditionalStreetName', lines[1]),
    leaf('cbc:CityName', party.city),
    leaf('cbc:PostalZone', party.postalCode),
    el('cac:AddressLine', null, leaf('cbc:Line', lines[2])),
    el('cac:Country', null, leaf('cbc:IdentificationCode', party.country)),
  );
}

/** `cac:PartyTaxScheme` only when its `CompanyID` is given (a bare `TaxScheme` says nothing). */
function partyTaxScheme(companyId: string | null, scheme: string): XmlNode | null {
  const id = leaf('cbc:CompanyID', companyId);
  return id
    ? el('cac:PartyTaxScheme', null, id, el('cac:TaxScheme', null, leaf('cbc:ID', scheme)))
    : null;
}

/** `cac:Party` of the seller (BG-4) or the buyer (BG-7). BT-32 (scheme `TAX`) is a seller term only. */
function party(given: Party | null | undefined, seller: boolean): XmlNode | null {
  const what = seller ? 'seller' : 'buyer';
  const p = objectOf(given, what);
  if (!p) return null;
  return el(
    'cac:Party',
    null,
    leaf('cbc:EndpointID', p.endpointId, { schemeID: p.endpointScheme }),
    postalAddress(p, what),
    partyTaxScheme(p.vatId, 'VAT'),
    seller ? partyTaxScheme(p.taxRegistrationId, 'TAX') : null,
    el(
      'cac:PartyLegalEntity',
      null,
      leaf('cbc:RegistrationName', p.name),
      leaf('cbc:CompanyID', p.legalId, { schemeID: p.legalIdScheme }),
    ),
    el('cac:Contact', null, leaf('cbc:ElectronicMail', p.email)),
  );
}

/**
 * The giro schemes take the place of the BIC; the BIC is written only with an IBAN. `dueDate` is
 * the credit note's BT-9 (`PaymentDueDate`), null for an invoice, whose BT-9 is `cbc:DueDate`.
 */
function paymentMeans(given: PaymentMeans | null, dueDate: string | null): XmlNode | null {
  const pm = objectOf(given, 'paymentMeans');
  if (!pm) return null;
  const branch =
    pm.accountScheme === 'iban'
      ? pm.bic
      : pm.accountScheme === 'bankgiro'
        ? 'SE:BANKGIRO'
        : pm.accountScheme === 'plusgiro'
          ? 'SE:PLUSGIRO'
          : null;
  const account = leaf('cbc:ID', pm.accountId);
  return el(
    'cac:PaymentMeans',
    null,
    leaf('cbc:PaymentMeansCode', pm.code),
    leaf('cbc:PaymentDueDate', dueDate),
    leaf('cbc:PaymentID', pm.paymentId),
    account
      ? el(
          'cac:PayeeFinancialAccount',
          null,
          account,
          el('cac:FinancialInstitutionBranch', null, leaf('cbc:ID', branch)),
        )
      : null,
  );
}

function taxSubtotal(row: TaxRow, i: number, ctx: Ctx): XmlNode | null {
  return el(
    'cac:TaxSubtotal',
    null,
    amountLeaf('cbc:TaxableAmount', row.taxable, ctx, `taxRows[${i}].taxable`),
    amountLeaf('cbc:TaxAmount', row.tax, ctx, `taxRows[${i}].tax`),
    taxCategory(
      'cac:TaxCategory',
      row.category,
      row.rate,
      `taxRows[${i}].rate`,
      row.exemptionCode,
      row.exemptionText,
    ),
  );
}

function documentLine(line: Line, i: number, ctx: Ctx, credit: boolean): XmlNode | null {
  const what = `lines[${i}]`;
  const discount = line.discount;
  return el(
    credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine',
    null,
    leaf('cbc:ID', line.id),
    leaf(
      credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity',
      checkQuantity(line.quantity, `${what}.quantity`),
      {
        unitCode: line.unitCode,
      },
    ),
    amountLeaf('cbc:LineExtensionAmount', line.netAmount, ctx, `${what}.netAmount`),
    discount !== null && discount !== undefined && discount !== 0
      ? el(
          'cac:AllowanceCharge',
          null,
          leaf('cbc:ChargeIndicator', 'false'),
          leaf('cbc:AllowanceChargeReasonCode', '95'),
          amountLeaf('cbc:Amount', discount, ctx, `${what}.discount`),
        )
      : null,
    el(
      'cac:Item',
      null,
      leaf('cbc:Description', line.description),
      leaf('cbc:Name', line.itemName),
      taxCategory(
        'cac:ClassifiedTaxCategory',
        line.category,
        line.rate,
        `${what}.rate`,
        null,
        null,
      ),
    ),
    el('cac:Price', null, amountLeaf('cbc:PriceAmount', line.price, ctx, `${what}.price`)),
  );
}

/** BG-3 `cac:BillingReference`: the invoice a credit note (or a correction) refers to. */
function billingReference(given: EInvoice['preceding']): XmlNode | null {
  const preceding = objectOf(given, 'preceding');
  // BT-25 (`cbc:ID`) is mandatory in the group: a date alone is not a reference.
  const id = preceding ? leaf('cbc:ID', preceding.number) : null;
  if (!preceding || !id) return null;
  return el(
    'cac:BillingReference',
    null,
    el('cac:InvoiceDocumentReference', null, id, leaf('cbc:IssueDate', preceding.issueDate)),
  );
}

/**
 * The UBL document of `doc` (UTF-8 XML text) in the format named `format` (`EINVOICE_FORMATS`,
 * Peppol BIS Billing 3.0 by default): an `Invoice` for type code 380, a `CreditNote` for 381.
 * Any other format id is a RangeError naming it.
 */
export function toUbl(doc: EInvoice, format = 'peppol-bis-3'): string {
  const chosen = EINVOICE_FORMATS.find((f) => f.id === format);
  if (!chosen) {
    const known = EINVOICE_FORMATS.map((f) => f.id).join(', ');
    throw new RangeError(`format ${shown(format)} is not written (known: ${known})`);
  }
  if (doc === null || typeof doc !== 'object' || Array.isArray(doc)) {
    throw new RangeError(`the document must be an object, got ${kind(doc)}`);
  }
  const typeCode = doc.typeCode as number;
  if (typeCode !== 380 && typeCode !== 381) {
    throw new RangeError(`type code ${String(typeCode)} is not written (only 380 and 381)`);
  }
  const credit = typeCode === 381;
  const digits = doc.digits;
  if (!Number.isInteger(digits) || digits < 0 || digits > 4) {
    throw new RangeError(`digits must be an integer from 0 to 4, got ${String(digits)}`);
  }
  const ctx: Ctx = { currency: doc.currency, digits };
  // BT-6 and BT-111 only with a tax currency; then its minor digits must be writable.
  const taxCurrency = leaf('cbc:TaxCurrencyCode', doc.taxCurrency);
  let taxTotalInTaxCurrency: XmlNode | null = null;
  if (taxCurrency) {
    const taxDigits = doc.taxDigits;
    if (
      typeof taxDigits !== 'number' ||
      !Number.isInteger(taxDigits) ||
      taxDigits < 0 ||
      taxDigits > 4
    ) {
      throw new RangeError(`taxDigits must be an integer from 0 to 4, got ${String(taxDigits)}`);
    }
    if (doc.taxTotalInTaxCurrency !== null && doc.taxTotalInTaxCurrency !== undefined) {
      taxTotalInTaxCurrency = el(
        'cac:TaxTotal',
        null,
        amountLeaf(
          'cbc:TaxAmount',
          doc.taxTotalInTaxCurrency,
          { currency: taxCurrency.text ?? '', digits: taxDigits },
          'taxTotalInTaxCurrency',
        ),
      );
    }
  }
  const t: Partial<EInvoice['totals']> = objectOf(doc.totals, 'totals') ?? {};
  const lines = listOf(doc.lines, 'lines');
  const taxRows = listOf(doc.taxRows, 'taxRows');
  const root = el(
    credit ? 'CreditNote' : 'Invoice',
    {
      xmlns: credit ? NS_CREDIT_NOTE : NS_INVOICE,
      'xmlns:cac': NS_CAC,
      'xmlns:cbc': NS_CBC,
    },
    leaf('cbc:CustomizationID', chosen.customizationId),
    leaf('cbc:ProfileID', chosen.profileId),
    leaf('cbc:ID', doc.number),
    leaf('cbc:IssueDate', doc.issueDate),
    credit ? null : leaf('cbc:DueDate', doc.dueDate),
    leaf(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', String(typeCode)),
    leaf('cbc:Note', doc.note),
    leaf('cbc:DocumentCurrencyCode', doc.currency),
    taxCurrency,
    leaf('cbc:BuyerReference', doc.buyerReference),
    el('cac:OrderReference', null, leaf('cbc:ID', doc.orderReference)),
    billingReference(doc.preceding),
    el('cac:AccountingSupplierParty', null, party(doc.seller, true)),
    el('cac:AccountingCustomerParty', null, party(doc.buyer, false)),
    el(
      'cac:Delivery',
      null,
      leaf('cbc:ActualDeliveryDate', doc.deliveryDate),
      el(
        'cac:DeliveryLocation',
        null,
        el(
          'cac:Address',
          null,
          el('cac:Country', null, leaf('cbc:IdentificationCode', doc.deliveryCountry)),
        ),
      ),
    ),
    paymentMeans(doc.paymentMeans, credit ? doc.dueDate : null),
    el('cac:PaymentTerms', null, leaf('cbc:Note', doc.paymentTerms)),
    el(
      'cac:TaxTotal',
      null,
      amountLeaf('cbc:TaxAmount', t.tax as number, ctx, 'totals.tax'),
      ...taxRows.map((row, i) => taxSubtotal(row, i, ctx)),
    ),
    taxTotalInTaxCurrency,
    el(
      'cac:LegalMonetaryTotal',
      null,
      amountLeaf('cbc:LineExtensionAmount', t.lineNet as number, ctx, 'totals.lineNet'),
      amountLeaf('cbc:TaxExclusiveAmount', t.taxExclusive as number, ctx, 'totals.taxExclusive'),
      amountLeaf('cbc:TaxInclusiveAmount', t.taxInclusive as number, ctx, 'totals.taxInclusive'),
      amountLeaf('cbc:PayableAmount', t.payable as number, ctx, 'totals.payable'),
    ),
    ...lines.map((line, i) => documentLine(line, i, ctx, credit)),
  );
  if (!root) throw new RangeError('the document has nothing to write');
  return writeXml(root);
}
