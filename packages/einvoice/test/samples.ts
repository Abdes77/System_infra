// Sample invoices and the record inputs they come from (design part 15, 3.2 and 4.2). Each sample
// is an `EInvoice` whose members all have a record source (`rt_invoice`, `rt_invoice_line`,
// `rt_invoice_tax`, `invoicing_settings.accounts`); the members without one (`taxRegistrationId`,
// the seller's `email`, `paymentTerms`, `city`, `postalCode`, a line's `description`) are null.
// `SAMPLE_INPUTS` holds the record side: recomputed with `calculateDocument` of `@erp/tax` it gives
// exactly each sample's line nets, tax rows and totals (`samples.test.ts`). The golden files
// `golden/<name>.xml` were written by hand from the Peppol BIS Billing 3.0 syntax tree; `toUbl` must
// reproduce them byte for byte (`golden.test.ts`). The companies are made up; their numbers are
// valid in shape and check digit. Erasable TypeScript, type imports only.

import type { TaxCategory } from '../../tax/src/index.ts';
import type { EInvoice, Party } from '../src/model.ts';

export type SampleInput = {
  lines: {
    quantity: number;
    unitPrice: number;
    discountPercent: number | null;
    category: TaxCategory;
    rate: string;
  }[];
  exchangeRate?: string;
};

/** The one seller of every sample: `seller_*` of `rt_invoice`, the legal entity at posting. */
const SELLER: Party = {
  name: 'Åkesson & Dotter AB',
  vatId: 'SE556789012301',
  legalId: '5567890123',
  legalIdScheme: '0007',
  taxRegistrationId: null,
  addressLines: ['Sveavägen 44', '111 34 Stockholm'],
  city: null,
  postalCode: null,
  country: 'SE',
  endpointId: '5567890123',
  endpointScheme: '0007',
  email: null,
};

/** A Swedish invoice: SEK, two VAT rates, a discounted line, bankgiro with an OCR reference. */
const DOMESTIC_SE: EInvoice = {
  typeCode: 380,
  number: '2026-1001',
  issueDate: '2026-12-01',
  dueDate: '2026-12-31',
  deliveryDate: '2026-11-30',
  deliveryCountry: null,
  currency: 'SEK',
  taxCurrency: null,
  taxTotalInTaxCurrency: null,
  taxDigits: null,
  buyerReference: 'ALQ-4711',
  orderReference: null,
  preceding: null,
  note: 'Enligt ramavtal "RA-2026-17".',
  paymentTerms: null,
  seller: SELLER,
  buyer: {
    name: 'Bergström Bygg AB',
    vatId: 'SE559123456101',
    legalId: '5591234561',
    legalIdScheme: '0007',
    taxRegistrationId: null,
    addressLines: ['Kungsgatan 5', '411 19 Göteborg'],
    city: null,
    postalCode: null,
    country: 'SE',
    endpointId: '5591234561',
    endpointScheme: '0007',
    email: 'faktura@bergstrombygg.example',
  },
  paymentMeans: {
    code: '30',
    accountId: '54321781',
    accountScheme: 'bankgiro',
    bic: null,
    paymentId: '202610010',
  },
  lines: [
    {
      id: '1',
      quantity: '12.5',
      unitCode: 'HUR',
      netAmount: 1187500,
      itemName: 'Konsulttimmar, november 2026',
      description: null,
      price: 95000,
      discount: null,
      category: 'S',
      rate: '25',
    },
    {
      id: '2',
      quantity: '3',
      unitCode: 'C62',
      netAmount: 443972,
      itemName: 'Licens Åkesson Plan, en användare',
      description: null,
      price: 159990,
      discount: 35998,
      category: 'S',
      rate: '25',
    },
    {
      id: '3',
      quantity: '14',
      unitCode: 'C62',
      netAmount: 175000,
      itemName: 'Lunch och fika, workshop',
      description: null,
      price: 12500,
      discount: null,
      category: 'S',
      rate: '12',
    },
  ],
  taxRows: [
    {
      category: 'S',
      rate: '12',
      taxable: 175000,
      tax: 21000,
      exemptionCode: null,
      exemptionText: null,
    },
    {
      category: 'S',
      rate: '25',
      taxable: 1631472,
      tax: 407868,
      exemptionCode: null,
      exemptionText: null,
    },
  ],
  totals: {
    lineNet: 1806472,
    taxExclusive: 1806472,
    tax: 428868,
    taxInclusive: 2235340,
    payable: 2235340,
  },
  digits: 2,
};

/** Services to a German business: SEK, reverse charge (AE), an IBAN with its BIC. */
const REVERSE_CHARGE_DE: EInvoice = {
  typeCode: 380,
  number: '2026-1002',
  issueDate: '2026-12-02',
  dueDate: '2027-01-01',
  deliveryDate: null,
  deliveryCountry: null,
  currency: 'SEK',
  taxCurrency: null,
  taxTotalInTaxCurrency: null,
  taxDigits: null,
  buyerReference: null,
  orderReference: 'PO-2026-0815',
  preceding: null,
  note: null,
  paymentTerms: null,
  seller: SELLER,
  buyer: {
    name: 'Nordlicht Software GmbH',
    vatId: 'DE284619375',
    legalId: 'HRB 204518',
    legalIdScheme: null,
    taxRegistrationId: null,
    addressLines: ['Hafenstraße 7', 'Gebäude B', '20457 Hamburg'],
    city: null,
    postalCode: null,
    country: 'DE',
    endpointId: 'DE284619375',
    endpointScheme: '9930',
    email: null,
  },
  paymentMeans: {
    code: '30',
    accountId: 'SE9250000000054217385609',
    accountScheme: 'iban',
    bic: 'ESSESESS',
    paymentId: null,
  },
  lines: [
    {
      id: '1',
      quantity: '40',
      unitCode: 'HUR',
      netAmount: 4600000,
      itemName: 'Systems integration, November 2026',
      description: null,
      price: 115000,
      discount: null,
      category: 'AE',
      rate: '0',
    },
    {
      id: '2',
      quantity: '1',
      unitCode: 'MON',
      netAmount: 350000,
      itemName: 'Support agreement, December 2026',
      description: null,
      price: 350000,
      discount: null,
      category: 'AE',
      rate: '0',
    },
  ],
  taxRows: [
    {
      category: 'AE',
      rate: '0',
      taxable: 4950000,
      tax: 0,
      exemptionCode: 'VATEX-EU-AE',
      exemptionText: 'Reverse charge',
    },
  ],
  totals: {
    lineNet: 4950000,
    taxExclusive: 4950000,
    tax: 0,
    taxInclusive: 4950000,
    payable: 4950000,
  },
  digits: 2,
};

export const SAMPLES: Record<string, EInvoice> = {
  'domestic-se': DOMESTIC_SE,
  'reverse-charge-de': REVERSE_CHARGE_DE,
};

export const SAMPLE_NAMES: readonly string[] = Object.keys(SAMPLES);

/** The record side of each sample: `rt_invoice_line` and, for a foreign currency, the rate. */
export const SAMPLE_INPUTS: Record<string, SampleInput> = {
  'domestic-se': {
    lines: [
      { quantity: 12.5, unitPrice: 95000, discountPercent: null, category: 'S', rate: '25' },
      { quantity: 3, unitPrice: 159990, discountPercent: 7.5, category: 'S', rate: '25' },
      { quantity: 14, unitPrice: 12500, discountPercent: null, category: 'S', rate: '12' },
    ],
  },
  'reverse-charge-de': {
    lines: [
      { quantity: 40, unitPrice: 115000, discountPercent: null, category: 'AE', rate: '0' },
      { quantity: 1, unitPrice: 350000, discountPercent: null, category: 'AE', rate: '0' },
    ],
  },
};
