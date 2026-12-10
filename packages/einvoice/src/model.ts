// The EN 16931 subset this package writes and checks (design part 15, 4.2). Types only.
// Amounts are integers in minor units of the currency; the writer prints `digits` decimals.
// Text is written as given; `null`, `''` or white space only means absent.
// The comments keep the EN 16931 ids (BT = business term, BG = business group).

/** UNCL5305 VAT category code, as `@erp/tax`. */
export type TaxCategory = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O' | 'L' | 'M';

/** Seller BG-4 / buyer BG-7. */
export interface Party {
  name: string; // BT-27 / BT-44
  vatId: string | null; // BT-31 / BT-48, with country prefix
  legalId: string | null; // BT-30 / BT-47
  legalIdScheme: string | null; // ICD scheme of the legal id ('0007' Swedish organisation number)
  taxRegistrationId: string | null; // BT-32, seller only ('Godkänd för F-skatt')
  addressLines: string[]; // BT-35, BT-36, BT-162 / BT-50, BT-51, BT-163 (0 to 3)
  city: string | null; // BT-37 / BT-52
  postalCode: string | null; // BT-38 / BT-53
  country: string; // BT-40 / BT-55, ISO 3166-1 alpha-2
  endpointId: string | null; // BT-34 / BT-49
  endpointScheme: string | null; // EAS scheme of the endpoint id
  email: string | null; // BT-43 / BT-58
}

/** Invoice line BG-25. */
export interface Line {
  id: string; // BT-126
  quantity: string; // BT-129, decimal text
  unitCode: string; // BT-130 ('C62', 'HUR')
  netAmount: number; // BT-131 = quantity x price - discount
  itemName: string; // BT-153
  description: string | null; // BT-154
  price: number; // BT-146, net price of one unit
  discount: number | null; // BT-136, line allowance, reason code 95; null or 0: none
  category: TaxCategory; // BT-151
  rate: string; // BT-152, percent text, not written for 'O'
}

/** VAT breakdown row BG-23. */
export interface TaxRow {
  category: TaxCategory; // BT-118
  rate: string; // BT-119 (not written for 'O')
  taxable: number; // BT-116
  tax: number; // BT-117
  exemptionCode: string | null; // BT-121 ('VATEX-EU-AE')
  exemptionText: string | null; // BT-120
}

/** Payment means BG-16. */
export interface PaymentMeans {
  code: '30' | '58'; // BT-81
  accountId: string | null; // BT-84: IBAN, bankgiro or plusgiro number
  accountScheme: 'iban' | 'bankgiro' | 'plusgiro' | null;
  bic: string | null; // BT-86
  paymentId: string | null; // BT-83 (an OCR reference)
}

/** Document totals BG-22; no document allowances, charges, prepaid amount or rounding. */
export interface Totals {
  lineNet: number; // BT-106
  taxExclusive: number; // BT-109
  tax: number; // BT-110
  taxInclusive: number; // BT-112
  payable: number; // BT-115
}

export interface EInvoice {
  typeCode: 380 | 381; // BT-3
  number: string; // BT-1
  issueDate: string; // BT-2 (YYYY-MM-DD)
  dueDate: string | null; // BT-9
  deliveryDate: string | null; // BT-72
  deliveryCountry: string | null; // BT-80 (category K needs it, BR-IC-12)
  currency: string; // BT-5
  taxCurrency: string | null; // BT-6, only when it differs
  taxTotalInTaxCurrency: number | null; // BT-111, in minor units of taxCurrency
  taxDigits: number | null; // minor digits of taxCurrency
  buyerReference: string | null; // BT-10
  orderReference: string | null; // BT-13
  preceding: { number: string; issueDate: string | null } | null; // BG-3 (BT-25, BT-26)
  note: string | null; // BT-22
  paymentTerms: string | null; // BT-20
  seller: Party;
  buyer: Party;
  paymentMeans: PaymentMeans | null;
  lines: Line[];
  taxRows: TaxRow[];
  totals: Totals;
  digits: number; // minor digits of currency
}
