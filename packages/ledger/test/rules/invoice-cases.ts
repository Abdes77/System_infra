// The invoice rule's case table. Every expected result is worked out by hand from design part 18,
// section 4.1 "Invoice rule": receivables debited with the total, each line's net credited to its
// product account or role, each non-zero tax credited to its tax account or `output_vat`; a credit
// note swaps every side; lines merge; the first refusal wins.
import type { InvoicePostingInput, RuleResult } from '../../src/index.ts';

type TaxSide = 'output' | 'input' | 'reverseOutput' | 'reverseInput';
type InvoiceLine = InvoicePostingInput['lines'][number];
type TaxRow = InvoicePostingInput['taxRows'][number];

export type InvoiceCase = {
  name: string;
  input: InvoicePostingInput;
  roles: Record<string, string>;
  taxAccounts?: Record<string, Partial<Record<TaxSide, string>>>;
  expected: RuleResult;
};

/** Every sales role mapped to its own account. */
const ALL_ROLES: Record<string, string> = {
  receivables: 'acc-1510',
  sales_goods: 'acc-3001',
  sales_services: 'acc-3041',
  sales_goods_eu: 'acc-3108',
  sales_services_eu: 'acc-3308',
  sales_export: 'acc-3105',
  sales_exempt: 'acc-3004',
  output_vat: 'acc-2610',
};

/** Only the general roles: every specific role falls back. */
const GENERAL_ROLES: Record<string, string> = {
  receivables: 'acc-1510',
  sales_goods: 'acc-3001',
  sales_services: 'acc-3041',
  output_vat: 'acc-2610',
};

// Builders of the input only; expected lines are written out in full.
function line(
  netBase: number,
  taxCode: string,
  category: string,
  supply: 'goods' | 'services',
  revenueAccountId: string | null = null,
): InvoiceLine {
  return { netBase, taxCode, category, supply, revenueAccountId };
}

function row(taxCode: string, category: string, taxableBase: number, taxBase: number): TaxRow {
  return { taxCode, category, taxableBase, taxBase };
}

function invoice(
  totalBase: number,
  lines: InvoiceLine[],
  taxRows: TaxRow[],
  party: { customerId?: string | null; buyerVatNumber?: string | null } = {},
): InvoicePostingInput {
  return {
    kind: 'invoice',
    customerId: party.customerId === undefined ? 'cust-1' : party.customerId,
    buyerVatNumber: party.buyerVatNumber === undefined ? null : party.buyerVatNumber,
    totalBase,
    lines,
    taxRows,
  };
}

function creditNote(
  totalBase: number,
  lines: InvoiceLine[],
  taxRows: TaxRow[],
  party: { customerId?: string | null; buyerVatNumber?: string | null } = {},
): InvoicePostingInput {
  return { ...invoice(totalBase, lines, taxRows, party), kind: 'credit_note' };
}

const C1 = { partnerId: 'cust-1' };
const C2DE = { partnerId: 'cust-1', vatNumber: 'DE123456789' };

export const INVOICE_CASES: InvoiceCase[] = [
  // --- Standard rate S ---------------------------------------------------------------------------
  {
    name: 'S 25% goods: tax on the output_vat role',
    input: invoice(12500, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 12500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 10000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 2500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'S 25% services: tax on the tax account of the code',
    input: invoice(10000, [line(8000, 'SE25', 'S', 'services')], [row('SE25', 'S', 8000, 2000)]),
    roles: ALL_ROLES,
    taxAccounts: { SE25: { output: 'acc-2611' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 10000, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 8000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2611', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'S 12% goods and S 6% services: two tax rows on output_vat',
    input: invoice(
      8780,
      [line(5000, 'SE12', 'S', 'goods'), line(3000, 'SE06', 'S', 'services')],
      [row('SE12', 'S', 5000, 600), row('SE06', 'S', 3000, 180)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 8780, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 5000, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-3041', debit: 0, credit: 3000, ...C1, taxCode: 'SE06' },
        { accountId: 'acc-2610', debit: 0, credit: 600, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 0, credit: 180, ...C1, taxCode: 'SE06' },
      ],
    },
  },
  {
    name: 'a tax account for one code, output_vat for the other',
    input: invoice(
      8780,
      [line(5000, 'SE12', 'S', 'goods'), line(3000, 'SE06', 'S', 'services')],
      [row('SE12', 'S', 5000, 600), row('SE06', 'S', 3000, 180)],
    ),
    roles: ALL_ROLES,
    taxAccounts: { SE12: { output: 'acc-2621' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 8780, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 5000, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-3041', debit: 0, credit: 3000, ...C1, taxCode: 'SE06' },
        { accountId: 'acc-2621', debit: 0, credit: 600, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 0, credit: 180, ...C1, taxCode: 'SE06' },
      ],
    },
  },
  {
    name: 'tax accounts of other sides are not used for output tax',
    input: invoice(2500, [line(2000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 2000, 500)]),
    roles: ALL_ROLES,
    taxAccounts: { SE25: { input: 'acc-2641', reverseOutput: 'acc-2614' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 2500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'output_vat unmapped: the tax account of the code is enough',
    input: invoice(2500, [line(2000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 2000, 500)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001' },
    taxAccounts: { SE25: { output: 'acc-2611' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 2500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2611', debit: 0, credit: 500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'taxableBase plays no part in the lines',
    input: invoice(2500, [line(2000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1999, 500)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 2500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'an unknown category books on the general role',
    input: invoice(1250, [line(1000, 'XB25', 'B', 'goods')], [row('XB25', 'B', 1000, 250)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1250, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 1000, ...C1, taxCode: 'XB25' },
        { accountId: 'acc-2610', debit: 0, credit: 250, ...C1, taxCode: 'XB25' },
      ],
    },
  },
  {
    name: 'a category named like an object member books on the general role',
    input: invoice(1250, [line(1000, 'X25', 'toString', 'services')], [row('X25', 'S', 1000, 250)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1250, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 1000, ...C1, taxCode: 'X25' },
        { accountId: 'acc-2610', debit: 0, credit: 250, ...C1, taxCode: 'X25' },
      ],
    },
  },

  // --- Zero rated Z and exempt E -------------------------------------------------------------------
  {
    name: 'Z zero-rated goods on sales_exempt, no tax line',
    input: invoice(4000, [line(4000, 'Z0', 'Z', 'goods')], [row('Z0', 'Z', 4000, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 4000, credit: 0, ...C1 },
        { accountId: 'acc-3004', debit: 0, credit: 4000, ...C1, taxCode: 'Z0' },
      ],
    },
  },
  {
    name: 'Z goods fall back to sales_goods when sales_exempt is unmapped',
    input: invoice(4000, [line(4000, 'Z0', 'Z', 'goods')], [row('Z0', 'Z', 4000, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 4000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 4000, ...C1, taxCode: 'Z0' },
      ],
    },
  },
  {
    name: 'Z services fall back to sales_services',
    input: invoice(3500, [line(3500, 'Z0', 'Z', 'services')], [row('Z0', 'Z', 3500, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 3500, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 3500, ...C1, taxCode: 'Z0' },
      ],
    },
  },
  {
    name: 'E exempt services on sales_exempt',
    input: invoice(6000, [line(6000, 'E0', 'E', 'services')], [row('E0', 'E', 6000, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 6000, credit: 0, ...C1 },
        { accountId: 'acc-3004', debit: 0, credit: 6000, ...C1, taxCode: 'E0' },
      ],
    },
  },
  {
    name: 'E services fall back to sales_services',
    input: invoice(6000, [line(6000, 'E0', 'E', 'services')], [row('E0', 'E', 6000, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 6000, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 6000, ...C1, taxCode: 'E0' },
      ],
    },
  },

  // --- Reverse charge AE and intra-EU K --------------------------------------------------------------
  {
    name: 'AE services on sales_services_eu with the buyer VAT number on every line',
    input: invoice(9000, [line(9000, 'AE', 'AE', 'services')], [row('AE', 'AE', 9000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 9000, credit: 0, ...C2DE },
        { accountId: 'acc-3308', debit: 0, credit: 9000, ...C2DE, taxCode: 'AE' },
      ],
    },
  },
  {
    name: 'AE goods also book on sales_services_eu',
    input: invoice(7000, [line(7000, 'AE', 'AE', 'goods')], [row('AE', 'AE', 7000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7000, credit: 0, ...C2DE },
        { accountId: 'acc-3308', debit: 0, credit: 7000, ...C2DE, taxCode: 'AE' },
      ],
    },
  },
  {
    name: 'AE services fall back to sales_services',
    input: invoice(9000, [line(9000, 'AE', 'AE', 'services')], [row('AE', 'AE', 9000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 9000, credit: 0, ...C2DE },
        { accountId: 'acc-3041', debit: 0, credit: 9000, ...C2DE, taxCode: 'AE' },
      ],
    },
  },
  {
    name: 'AE goods fall back to sales_goods',
    input: invoice(7000, [line(7000, 'AE', 'AE', 'goods')], [row('AE', 'AE', 7000, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 7000, ...C1, taxCode: 'AE' },
      ],
    },
  },
  {
    name: 'K intra-EU goods on sales_goods_eu',
    input: invoice(15000, [line(15000, 'K0', 'K', 'goods')], [row('K0', 'K', 15000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 15000, credit: 0, ...C2DE },
        { accountId: 'acc-3108', debit: 0, credit: 15000, ...C2DE, taxCode: 'K0' },
      ],
    },
  },
  {
    name: 'K services also book on sales_goods_eu',
    input: invoice(4400, [line(4400, 'K0', 'K', 'services')], [row('K0', 'K', 4400, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 4400, credit: 0, ...C2DE },
        { accountId: 'acc-3108', debit: 0, credit: 4400, ...C2DE, taxCode: 'K0' },
      ],
    },
  },
  {
    name: 'K goods fall back to sales_goods',
    input: invoice(15000, [line(15000, 'K0', 'K', 'goods')], [row('K0', 'K', 15000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 15000, credit: 0, ...C2DE },
        { accountId: 'acc-3001', debit: 0, credit: 15000, ...C2DE, taxCode: 'K0' },
      ],
    },
  },

  // --- Export G and outside scope O ------------------------------------------------------------------
  {
    name: 'G export goods on sales_export',
    input: invoice(20000, [line(20000, 'G0', 'G', 'goods')], [row('G0', 'G', 20000, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 20000, credit: 0, ...C1 },
        { accountId: 'acc-3105', debit: 0, credit: 20000, ...C1, taxCode: 'G0' },
      ],
    },
  },
  {
    name: 'G goods fall back to sales_goods',
    input: invoice(20000, [line(20000, 'G0', 'G', 'goods')], [row('G0', 'G', 20000, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 20000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 20000, ...C1, taxCode: 'G0' },
      ],
    },
  },
  {
    name: 'O outside-scope services on sales_export',
    input: invoice(7000, [line(7000, 'O0', 'O', 'services')], [row('O0', 'O', 7000, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7000, credit: 0, ...C1 },
        { accountId: 'acc-3105', debit: 0, credit: 7000, ...C1, taxCode: 'O0' },
      ],
    },
  },
  {
    name: 'O services fall back to sales_services',
    input: invoice(7000, [line(7000, 'O0', 'O', 'services')], [row('O0', 'O', 7000, 0)]),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7000, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 7000, ...C1, taxCode: 'O0' },
      ],
    },
  },

  // --- Canary Islands L and Ceuta and Melilla M: no specific role --------------------------------------
  {
    name: 'L goods on sales_goods with tax on output_vat',
    input: invoice(10700, [line(10000, 'L7', 'L', 'goods')], [row('L7', 'L', 10000, 700)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 10700, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 10000, ...C1, taxCode: 'L7' },
        { accountId: 'acc-2610', debit: 0, credit: 700, ...C1, taxCode: 'L7' },
      ],
    },
  },
  {
    name: 'L services on sales_services with a tax account',
    input: invoice(5350, [line(5000, 'L7', 'L', 'services')], [row('L7', 'L', 5000, 350)]),
    roles: ALL_ROLES,
    taxAccounts: { L7: { output: 'acc-2650' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 5350, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 5000, ...C1, taxCode: 'L7' },
        { accountId: 'acc-2650', debit: 0, credit: 350, ...C1, taxCode: 'L7' },
      ],
    },
  },
  {
    name: 'M goods on sales_goods',
    input: invoice(5200, [line(5000, 'M4', 'M', 'goods')], [row('M4', 'M', 5000, 200)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 5200, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 5000, ...C1, taxCode: 'M4' },
        { accountId: 'acc-2610', debit: 0, credit: 200, ...C1, taxCode: 'M4' },
      ],
    },
  },
  {
    name: 'M services credit note',
    input: creditNote(2600, [line(2500, 'M4', 'M', 'services')], [row('M4', 'M', 2500, 100)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 2600, ...C1 },
        { accountId: 'acc-3041', debit: 2500, credit: 0, ...C1, taxCode: 'M4' },
        { accountId: 'acc-2610', debit: 100, credit: 0, ...C1, taxCode: 'M4' },
      ],
    },
  },

  // --- Product accounts --------------------------------------------------------------------------------
  {
    name: 'a product account wins over the general role',
    input: invoice(
      12500,
      [line(10000, 'SE25', 'S', 'goods', 'acc-3010')],
      [row('SE25', 'S', 10000, 2500)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 12500, credit: 0, ...C1 },
        { accountId: 'acc-3010', debit: 0, credit: 10000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 2500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a product account wins over the specific role',
    input: invoice(8000, [line(8000, 'K0', 'K', 'goods', 'acc-3110')], [row('K0', 'K', 8000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 8000, credit: 0, ...C2DE },
        { accountId: 'acc-3110', debit: 0, credit: 8000, ...C2DE, taxCode: 'K0' },
      ],
    },
  },
  {
    name: 'a product account needs no sales role',
    input: invoice(
      1250,
      [line(1000, 'SE25', 'S', 'services', 'acc-3045')],
      [row('SE25', 'S', 1000, 250)],
    ),
    roles: { receivables: 'acc-1510', output_vat: 'acc-2610' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1250, credit: 0, ...C1 },
        { accountId: 'acc-3045', debit: 0, credit: 1000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 250, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a product line and a role line of one code stay apart',
    input: invoice(
      12500,
      [line(4000, 'SE25', 'S', 'goods', 'acc-3010'), line(6000, 'SE25', 'S', 'goods')],
      [row('SE25', 'S', 10000, 2500)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 12500, credit: 0, ...C1 },
        { accountId: 'acc-3010', debit: 0, credit: 4000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-3001', debit: 0, credit: 6000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 2500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'credit note with a product account',
    input: creditNote(
      1120,
      [line(1000, 'SE12', 'S', 'goods', 'acc-3020')],
      [row('SE12', 'S', 1000, 120)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 1120, ...C1 },
        { accountId: 'acc-3020', debit: 1000, credit: 0, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 120, credit: 0, ...C1, taxCode: 'SE12' },
      ],
    },
  },

  // --- Merging --------------------------------------------------------------------------------------------
  {
    name: 'two lines of one code and account merge',
    input: invoice(
      6250,
      [line(3000, 'SE25', 'S', 'goods'), line(2000, 'SE25', 'S', 'goods')],
      [row('SE25', 'S', 5000, 1250)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 6250, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 5000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 1250, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'lines of different codes on one account stay apart',
    input: invoice(
      5990,
      [line(3000, 'SE25', 'S', 'goods'), line(2000, 'SE12', 'S', 'goods')],
      [row('SE25', 'S', 3000, 750), row('SE12', 'S', 2000, 240)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 5990, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 3000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-3001', debit: 0, credit: 2000, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 0, credit: 750, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 240, ...C1, taxCode: 'SE12' },
      ],
    },
  },
  {
    name: 'goods and services merge when both roles name one account',
    input: invoice(
      1875,
      [line(1000, 'SE25', 'S', 'goods'), line(500, 'SE25', 'S', 'services')],
      [row('SE25', 'S', 1500, 375)],
    ),
    roles: {
      receivables: 'acc-1510',
      sales_goods: 'acc-3001',
      sales_services: 'acc-3001',
      output_vat: 'acc-2610',
    },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1875, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 1500, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 375, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'three lines merge into two in first-appearance order',
    input: invoice(
      7500,
      [
        line(1000, 'SE25', 'S', 'goods'),
        line(2000, 'SE25', 'S', 'services'),
        line(3000, 'SE25', 'S', 'goods'),
      ],
      [row('SE25', 'S', 6000, 1500)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 4000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-3041', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 1500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a fallback K line and a G line merge on sales_goods for one code',
    input: invoice(
      7000,
      [line(4000, 'X0', 'K', 'goods'), line(3000, 'X0', 'G', 'goods')],
      [row('X0', 'K', 7000, 0)],
    ),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 7000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 7000, ...C1, taxCode: 'X0' },
      ],
    },
  },
  {
    name: 'credit note: two lines merge',
    input: creditNote(
      2800,
      [line(1000, 'SE12', 'S', 'goods'), line(1500, 'SE12', 'S', 'goods')],
      [row('SE12', 'S', 2500, 300)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 2800, ...C1 },
        { accountId: 'acc-3001', debit: 2500, credit: 0, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 300, credit: 0, ...C1, taxCode: 'SE12' },
      ],
    },
  },

  // --- Negative amounts --------------------------------------------------------------------------------------
  {
    name: 'a negative line nets into a positive line of its account',
    input: invoice(
      5000,
      [line(5000, 'SE25', 'S', 'goods'), line(-1000, 'SE25', 'S', 'goods')],
      [row('SE25', 'S', 4000, 1000)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 5000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 4000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 1000, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a negative line on its own account goes to the debit side',
    input: invoice(
      6250,
      [line(6000, 'SE25', 'S', 'goods'), line(-1000, 'SE25', 'S', 'services')],
      [row('SE25', 'S', 5000, 1250)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 6250, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 6000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-3041', debit: 1000, credit: 0, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 1250, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a line and its negative cancel and leave no line',
    input: invoice(
      1120,
      [
        line(2000, 'SE25', 'S', 'goods'),
        line(-2000, 'SE25', 'S', 'goods'),
        line(1000, 'SE12', 'S', 'services'),
      ],
      [row('SE25', 'S', 0, 0), row('SE12', 'S', 1000, 120)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1120, credit: 0, ...C1 },
        { accountId: 'acc-3041', debit: 0, credit: 1000, ...C1, taxCode: 'SE12' },
        { accountId: 'acc-2610', debit: 0, credit: 120, ...C1, taxCode: 'SE12' },
      ],
    },
  },
  {
    name: 'a negative invoice credits receivables and debits revenue and tax',
    input: invoice(-2500, [line(-2000, 'SE25', 'S', 'goods')], [row('SE25', 'S', -2000, -500)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 2500, ...C1 },
        { accountId: 'acc-3001', debit: 2000, credit: 0, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 500, credit: 0, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'a negative credit note books like an invoice',
    input: creditNote(-2500, [line(-2000, 'SE25', 'S', 'goods')], [row('SE25', 'S', -2000, -500)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 2500, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 2000, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 500, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'credit note with a negative line',
    input: creditNote(
      3125,
      [line(3000, 'SE25', 'S', 'goods'), line(-500, 'SE25', 'S', 'services')],
      [row('SE25', 'S', 2500, 625)],
    ),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 3125, ...C1 },
        { accountId: 'acc-3001', debit: 3000, credit: 0, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-3041', debit: 0, credit: 500, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 625, credit: 0, ...C1, taxCode: 'SE25' },
      ],
    },
  },

  // --- Credit notes -------------------------------------------------------------------------------------------
  {
    name: 'credit note S 25% goods swaps every side',
    input: creditNote(12500, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 12500, ...C1 },
        { accountId: 'acc-3001', debit: 10000, credit: 0, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 2500, credit: 0, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'credit note with a tax account',
    input: creditNote(10000, [line(8000, 'SE25', 'S', 'services')], [row('SE25', 'S', 8000, 2000)]),
    roles: ALL_ROLES,
    taxAccounts: { SE25: { output: 'acc-2611' } },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 10000, ...C1 },
        { accountId: 'acc-3041', debit: 8000, credit: 0, ...C1, taxCode: 'SE25' },
        { accountId: 'acc-2611', debit: 2000, credit: 0, ...C1, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'credit note K goods with the buyer VAT number',
    input: creditNote(15000, [line(15000, 'K0', 'K', 'goods')], [row('K0', 'K', 15000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 15000, ...C2DE },
        { accountId: 'acc-3108', debit: 15000, credit: 0, ...C2DE, taxCode: 'K0' },
      ],
    },
  },
  {
    name: 'credit note AE services fall back to sales_services',
    input: creditNote(9000, [line(9000, 'AE', 'AE', 'services')], [row('AE', 'AE', 9000, 0)], {
      buyerVatNumber: 'DE123456789',
    }),
    roles: GENERAL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 9000, ...C2DE },
        { accountId: 'acc-3041', debit: 9000, credit: 0, ...C2DE, taxCode: 'AE' },
      ],
    },
  },
  {
    name: 'credit note G export services on sales_export',
    input: creditNote(3000, [line(3000, 'G0', 'G', 'services')], [row('G0', 'G', 3000, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 3000, ...C1 },
        { accountId: 'acc-3105', debit: 3000, credit: 0, ...C1, taxCode: 'G0' },
      ],
    },
  },
  {
    name: 'credit note E goods on sales_exempt',
    input: creditNote(1800, [line(1800, 'E0', 'E', 'goods')], [row('E0', 'E', 1800, 0)]),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 0, credit: 1800, ...C1 },
        { accountId: 'acc-3004', debit: 1800, credit: 0, ...C1, taxCode: 'E0' },
      ],
    },
  },
  {
    name: 'credit note of 0 has no lines',
    input: creditNote(0, [line(0, 'SE25', 'S', 'goods')], [row('SE25', 'S', 0, 0)]),
    roles: ALL_ROLES,
    expected: { ok: true, lines: [] },
  },

  // --- Party -----------------------------------------------------------------------------------------------------
  {
    name: 'no customer and no VAT number: no party on any line',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)], {
      customerId: null,
      buyerVatNumber: null,
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 1250, credit: 0 },
        { accountId: 'acc-3001', debit: 0, credit: 1000, taxCode: 'SE25' },
        { accountId: 'acc-2610', debit: 0, credit: 250, taxCode: 'SE25' },
      ],
    },
  },
  {
    name: 'no customer but a VAT number: the VAT number on every line',
    input: invoice(5000, [line(5000, 'K0', 'K', 'goods')], [row('K0', 'K', 5000, 0)], {
      customerId: null,
      buyerVatNumber: 'DK12345678',
    }),
    roles: ALL_ROLES,
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 5000, credit: 0, vatNumber: 'DK12345678' },
        {
          accountId: 'acc-3108',
          debit: 0,
          credit: 5000,
          vatNumber: 'DK12345678',
          taxCode: 'K0',
        },
      ],
    },
  },
  {
    name: 'invoice of 0 has no lines',
    input: invoice(0, [line(0, 'SE25', 'S', 'goods')], [row('SE25', 'S', 0, 0)]),
    roles: ALL_ROLES,
    expected: { ok: true, lines: [] },
  },
  {
    name: 'invoice without lines and a total of 0 has no lines',
    input: invoice(0, [], []),
    roles: ALL_ROLES,
    expected: { ok: true, lines: [] },
  },

  // --- account_missing -------------------------------------------------------------------------------------------
  {
    name: 'receivables unmapped',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: { sales_goods: 'acc-3001', sales_services: 'acc-3041', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'receivables unmapped wins over every other refusal',
    input: creditNote(9999, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: {},
    expected: { ok: false, issue: { code: 'account_missing', role: 'receivables' } },
  },
  {
    name: 'sales_goods unmapped',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: { receivables: 'acc-1510', sales_services: 'acc-3041', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_goods' } },
  },
  {
    name: 'sales_services unmapped',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'services')], [row('SE25', 'S', 1000, 250)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_services' } },
  },
  {
    name: 'K goods with neither role mapped names sales_goods',
    input: invoice(5000, [line(5000, 'K0', 'K', 'goods')], [row('K0', 'K', 5000, 0)]),
    roles: { receivables: 'acc-1510', sales_services: 'acc-3041', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_goods' } },
  },
  {
    name: 'AE services with neither role mapped names sales_services',
    input: invoice(5000, [line(5000, 'AE', 'AE', 'services')], [row('AE', 'AE', 5000, 0)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_services' } },
  },
  {
    name: 'credit note E goods with neither role mapped names sales_goods',
    input: creditNote(1800, [line(1800, 'E0', 'E', 'goods')], [row('E0', 'E', 1800, 0)]),
    roles: { receivables: 'acc-1510', sales_services: 'acc-3041', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_goods' } },
  },
  {
    name: 'the first line missing its role wins over a later one',
    input: invoice(
      3750,
      [line(1000, 'SE25', 'S', 'services'), line(2000, 'SE25', 'S', 'goods')],
      [row('SE25', 'S', 3000, 750)],
    ),
    roles: { receivables: 'acc-1510', output_vat: 'acc-2610' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_services' } },
  },
  {
    name: 'a missing revenue role wins over a missing tax account',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: { receivables: 'acc-1510' },
    expected: { ok: false, issue: { code: 'account_missing', role: 'sales_goods' } },
  },
  {
    name: 'a tax code with neither a tax account nor output_vat',
    input: invoice(1250, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001' },
    expected: { ok: false, issue: { code: 'account_missing', taxCode: 'SE25' } },
  },
  {
    name: 'the second tax row missing its account is named',
    input: invoice(
      3610,
      [line(1000, 'SE25', 'S', 'goods'), line(2000, 'SE12', 'S', 'goods')],
      [row('SE25', 'S', 1000, 250), row('SE12', 'S', 2000, 360)],
    ),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001' },
    taxAccounts: { SE25: { output: 'acc-2611' }, SE12: { input: 'acc-2641' } },
    expected: { ok: false, issue: { code: 'account_missing', taxCode: 'SE12' } },
  },
  {
    name: 'a tax row of 0 needs no tax account',
    input: invoice(4000, [line(4000, 'Z0', 'Z', 'goods')], [row('Z0', 'Z', 4000, 0)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001' },
    expected: {
      ok: true,
      lines: [
        { accountId: 'acc-1510', debit: 4000, credit: 0, ...C1 },
        { accountId: 'acc-3001', debit: 0, credit: 4000, ...C1, taxCode: 'Z0' },
      ],
    },
  },
  {
    name: 'a missing tax account wins over an unbalanced source',
    input: invoice(1300, [line(1000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 1000, 250)]),
    roles: { receivables: 'acc-1510', sales_goods: 'acc-3001' },
    expected: { ok: false, issue: { code: 'account_missing', taxCode: 'SE25' } },
  },

  // --- source_unbalanced -----------------------------------------------------------------------------------------
  {
    name: 'a total above the lines: positive difference',
    input: invoice(12600, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: { ok: false, issue: { code: 'source_unbalanced', difference: 100 } },
  },
  {
    name: 'a total below the lines: negative difference',
    input: invoice(12400, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: { ok: false, issue: { code: 'source_unbalanced', difference: -100 } },
  },
  {
    name: 'credit note with a total above the lines: the difference is negative',
    input: creditNote(12600, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: { ok: false, issue: { code: 'source_unbalanced', difference: -100 } },
  },
  {
    name: 'credit note with a total below the lines: the difference is positive',
    input: creditNote(12499, [line(10000, 'SE25', 'S', 'goods')], [row('SE25', 'S', 10000, 2500)]),
    roles: ALL_ROLES,
    expected: { ok: false, issue: { code: 'source_unbalanced', difference: 1 } },
  },
  {
    name: 'a total without lines is unbalanced',
    input: invoice(500, [], []),
    roles: ALL_ROLES,
    expected: { ok: false, issue: { code: 'source_unbalanced', difference: 500 } },
  },
];
