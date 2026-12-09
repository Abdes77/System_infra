// The Peppol BIS Billing 3.0 UBL writer (design part 15, D18 and 4.2). `toUbl` builds the UBL 2.1
// tree in schema order with `el` and `leaf` and prints it with `writeXml`; absent and
// white-space-only members leave no element. It writes what it is given: judging the content is
// `checkInvoice`'s job. It throws a RangeError only for what it cannot write (bad `digits`, an
// amount that is not a safe integer, a quantity or rate that is not decimal text, a character XML
// 1.0 forbids). Type 380 is an `Invoice`, type 381 a `CreditNote` (no `cbc:DueDate`: BT-9 is
// `PaymentMeans/PaymentDueDate`, and a due date without payment means is not written, as
// `PaymentMeansCode` is mandatory and not for the writer to invent). BG-3 is written when
// `preceding` is given; BT-6 and the second `TaxTotal` (BT-111) only when `taxCurrency` is given.

import type { EInvoice, Line, Party, PaymentMeans, TaxRow } from './model.ts';
import { el, leaf, writeXml, type XmlNode } from './xml.ts';

/** BT-24: the Peppol BIS Billing 3.0 specification identifier. */
export const CUSTOMIZATION_ID =
  'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0';
/** BT-23: the Peppol billing business process. */
export const PROFILE_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0';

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

function amountLeaf(name: string, value: number, ctx: Ctx, what: string): XmlNode | null {
  return leaf(name, formatAmount(value, ctx.digits, what), { currencyID: ctx.currency });
}

function checkQuantity(text: string, what: string): string {
  if (typeof text !== 'string' || !QUANTITY.test(text)) {
    throw new RangeError(`${what} must be decimal text, got ${JSON.stringify(text)}`);
  }
  return text;
}

function checkRate(text: string, what: string): string {
  if (typeof text !== 'string' || !RATE.test(text)) {
    throw new RangeError(
      `${what} must be a non-negative decimal text, got ${JSON.stringify(text)}`,
    );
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

/** Address lines go to `StreetName`, `AdditionalStreetName` and `AddressLine/Line`, in that order. */
function postalAddress(party: Party): XmlNode | null {
  const lines = party.addressLines ?? [];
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
function party(p: Party, seller: boolean): XmlNode | null {
  return el(
    'cac:Party',
    null,
    leaf('cbc:EndpointID', p.endpointId, { schemeID: p.endpointScheme }),
    postalAddress(p),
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
function paymentMeans(pm: PaymentMeans | null, dueDate: string | null): XmlNode | null {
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
function billingReference(preceding: EInvoice['preceding']): XmlNode | null {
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
 * The Peppol BIS Billing 3.0 UBL document of `doc` (UTF-8 XML text): an `Invoice` for type code
 * 380, a `CreditNote` for 381.
 */
export function toUbl(doc: EInvoice): string {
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
  const t = doc.totals;
  const root = el(
    credit ? 'CreditNote' : 'Invoice',
    {
      xmlns: credit ? NS_CREDIT_NOTE : NS_INVOICE,
      'xmlns:cac': NS_CAC,
      'xmlns:cbc': NS_CBC,
    },
    leaf('cbc:CustomizationID', CUSTOMIZATION_ID),
    leaf('cbc:ProfileID', PROFILE_ID),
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
      amountLeaf('cbc:TaxAmount', t.tax, ctx, 'totals.tax'),
      ...doc.taxRows.map((row, i) => taxSubtotal(row, i, ctx)),
    ),
    taxTotalInTaxCurrency,
    el(
      'cac:LegalMonetaryTotal',
      null,
      amountLeaf('cbc:LineExtensionAmount', t.lineNet, ctx, 'totals.lineNet'),
      amountLeaf('cbc:TaxExclusiveAmount', t.taxExclusive, ctx, 'totals.taxExclusive'),
      amountLeaf('cbc:TaxInclusiveAmount', t.taxInclusive, ctx, 'totals.taxInclusive'),
      amountLeaf('cbc:PayableAmount', t.payable, ctx, 'totals.payable'),
    ),
    ...doc.lines.map((line, i) => documentLine(line, i, ctx, credit)),
  );
  if (!root) throw new RangeError('the document has nothing to write');
  return writeXml(root);
}
