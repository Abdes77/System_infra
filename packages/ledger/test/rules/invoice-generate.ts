// Generated invoices for the invoice rule (KPI KP1): repeatable for one seed. Each invoice is sound
// the way part 15, D14 makes it: one tax row per tax code whose taxable base is the sum of its
// lines' nets and whose tax is that base times the rate, rounded half away from zero.
import type { InvoicePostingInput } from '../../src/index.ts';
import { int, pick, random } from '../helpers/random.ts';

type TaxSide = 'output' | 'input' | 'reverseOutput' | 'reverseInput';

export type GeneratedInvoice = {
  input: InvoicePostingInput;
  roles: Record<string, string>;
  taxAccounts: Record<string, Partial<Record<TaxSide, string>>>;
};

export const INVOICE_SEED = 180_404;

/** The tax codes of the generated invoices: rate in percent (0 for the non-standard categories). */
export const GENERATED_TAX_CODES: readonly { taxCode: string; category: string; rate: number }[] = [
  { taxCode: 'SE25', category: 'S', rate: 25 },
  { taxCode: 'SE12', category: 'S', rate: 12 },
  { taxCode: 'SE06', category: 'S', rate: 6 },
  { taxCode: 'Z0', category: 'Z', rate: 0 },
  { taxCode: 'E0', category: 'E', rate: 0 },
  { taxCode: 'AE', category: 'AE', rate: 0 },
  { taxCode: 'K0', category: 'K', rate: 0 },
  { taxCode: 'G0', category: 'G', rate: 0 },
  { taxCode: 'O0', category: 'O', rate: 0 },
];

/** The specific sales roles, each mapped at random to its own account. */
const SPECIFIC_ROLES: readonly [string, string][] = [
  ['sales_goods_eu', 'acc-3108'],
  ['sales_services_eu', 'acc-3308'],
  ['sales_export', 'acc-3105'],
  ['sales_exempt', 'acc-3004'],
];

/** Product revenue accounts: used by no role. */
export const PRODUCT_ACCOUNTS: readonly string[] = ['acc-3010', 'acc-3020', 'acc-3030', 'acc-3045'];

/** `base × rate / 100` rounded half away from zero, in integers. */
function taxOf(base: number, rate: number): number {
  const abs = Math.floor((Math.abs(base) * rate + 50) / 100);
  if (abs === 0) return 0;
  return base < 0 ? -abs : abs;
}

function net(next: () => number): number {
  const r = next();
  if (r < 0.1) return int(next, -100_000, -1);
  if (r < 0.12) return 0;
  return int(next, 1, 5_000_000);
}

/** `count` sound invoices and credit notes with their account maps; the same seed, the same list. */
export function generateInvoices(seed: number, count: number): GeneratedInvoice[] {
  const next = random(seed);
  const out: GeneratedInvoice[] = [];
  for (let n = 0; n < count; n++) {
    const lines: InvoicePostingInput['lines'] = [];
    const lineCount = int(next, 1, 12);
    for (let i = 0; i < lineCount; i++) {
      const code = pick(next, GENERATED_TAX_CODES);
      lines.push({
        netBase: net(next),
        taxCode: code.taxCode,
        category: code.category,
        supply: next() < 0.5 ? 'goods' : 'services',
        revenueAccountId: next() < 0.25 ? pick(next, PRODUCT_ACCOUNTS) : null,
      });
    }

    const taxRows: InvoicePostingInput['taxRows'] = [];
    for (const code of GENERATED_TAX_CODES) {
      const own = lines.filter((l) => l.taxCode === code.taxCode);
      if (own.length === 0) continue;
      const taxableBase = own.reduce((sum, l) => sum + l.netBase, 0);
      taxRows.push({
        taxCode: code.taxCode,
        category: code.category,
        taxableBase,
        taxBase: taxOf(taxableBase, code.rate),
      });
    }
    const totalBase =
      lines.reduce((sum, l) => sum + l.netBase, 0) + taxRows.reduce((sum, r) => sum + r.taxBase, 0);

    const roles: Record<string, string> = {
      receivables: 'acc-1510',
      sales_goods: 'acc-3001',
      sales_services: 'acc-3041',
      output_vat: 'acc-2610',
    };
    for (const [role, account] of SPECIFIC_ROLES) if (next() < 0.5) roles[role] = account;

    const taxAccounts: GeneratedInvoice['taxAccounts'] = {};
    GENERATED_TAX_CODES.forEach((code, i) => {
      if (code.rate === 0 || next() >= 0.5) return;
      const sides: Partial<Record<TaxSide, string>> = { output: `acc-26${i}1` };
      if (next() < 0.3) sides.input = `acc-26${i}4`;
      taxAccounts[code.taxCode] = sides;
    });

    out.push({
      input: {
        kind: next() < 1 / 3 ? 'credit_note' : 'invoice',
        customerId: next() < 0.9 ? `cust-${int(next, 1, 500)}` : null,
        buyerVatNumber: next() < 0.5 ? `SE${int(next, 100_000_000, 999_999_999)}01` : null,
        totalBase,
        lines,
        taxRows,
      },
      roles,
      taxAccounts,
    });
  }
  return out;
}
