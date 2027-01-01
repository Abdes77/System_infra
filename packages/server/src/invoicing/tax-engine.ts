// The tax of a sales document (design part 15, D11, D14 and R5): which code, category and rate
// each line gets and what the tax rows add up to. The draft, the job and the posting ask here, so
// they agree. The rules are `determineSaleTax` and the arithmetic is `calculateDocument` of
// `@erp/tax`; the codes come from a country pack. Pure: no database, no clock, no I/O.
import {
  type CountryPack,
  findTaxCode,
  type PackTaxCodeInfo,
  taxCodesOn,
} from '@erp/country-packs';
import { ValidationError } from '@erp/db';
import {
  type CalcLine,
  type Calculation,
  calculateDocument,
  type DetermineInput,
  determineSaleTax,
  type LanguageMap,
  lineNet,
  type SaleTaxInput,
  type ServicePlace,
  TaxCalcError,
  type TaxCategory,
  type TaxCodeInfo,
  type TaxWarning,
} from '@erp/tax';

export interface TaxDocLine {
  lineId: string;
  taxCode: string | null;
  quantity: number;
  /** minor units */
  unitPrice: number;
  discountPercent: number | null;
  supply: 'goods' | 'services';
  /** Whose country taxes a service; of goods it is never read. */
  servicePlace: ServicePlace;
  taxClass: string | null;
}

export interface TaxDoc {
  /** `YYYY-MM-DD`; the context must be built for this day, which alone picks the rates. */
  taxPoint: string;
  seller: { country: string; registrations: SaleTaxInput['seller']['registrations'] };
  buyer: SaleTaxInput['buyer'];
  lines: readonly TaxDocLine[];
}

/** What an engine needs of a pack (or of an entity) on one day. */
export interface TaxContext {
  pack: CountryPack;
  /** `YYYY-MM-DD`: the day `codes` and `find` answer for; an engine takes no document of another */
  day: string;
  /** the sales codes valid on the day */
  codes: PackTaxCodeInfo[];
  find: DetermineInput['find'];
  defaultCode: string | null;
}

export interface TaxLine {
  lineId: string;
  taxCode: string;
  category: TaxCategory;
  rate: string;
  net: number;
  reason: string;
  /** What a person should confirm before posting; absent when there is nothing. */
  warnings?: TaxWarning[];
}

/**
 * One row per category and rate (EN 16931 BR-CO-17). `taxCode` and the exemption members are set
 * when every line of the row has the same value, else `null`.
 */
export interface TaxRow {
  category: TaxCategory;
  rate: string;
  taxCode: string | null;
  taxable: number;
  tax: number;
  exemptionCode: string | null;
  exemptionText: LanguageMap | null;
}

export interface TaxIssue {
  lineId: string | null;
  code: string;
}

export type EngineResult =
  | {
      ok: true;
      lines: TaxLine[];
      rows: TaxRow[];
      netTotal: number;
      taxTotal: number;
      total: number;
    }
  | { ok: false; issues: TaxIssue[] }
  | { ok: false; waiting: true; detail: string };

export interface TaxEngine {
  name: 'pack' | 'provider';
  compute(ctx: TaxContext, doc: TaxDoc, opts: { quote: boolean }): Promise<EngineResult>;
}

/** The context of a bare pack on `day`: no tenant data. */
export function packContext(pack: CountryPack, day: string): TaxContext {
  return {
    pack,
    day,
    codes: taxCodesOn(pack, day, 'sales'),
    find: findTaxCode(pack, day),
    defaultCode: pack.tax?.defaults.sales ?? null,
  };
}

/** A line that passed every check, with the code that was decided for it. */
interface Judged {
  line: TaxDocLine;
  code: TaxCodeInfo;
  reason: string;
  warnings: TaxWarning[] | undefined;
}

/** True for a code of a provider's pack: its rate `'0'` stands for "not known here", not for 0 %. */
const isProviderRated = (code: TaxCodeInfo): boolean =>
  (code as Partial<PackTaxCodeInfo>).providerRated === true;

/**
 * Decides every line; a line is either judged or an issue, never both. Throws when the context is
 * of another day than the tax point: the caller's mistake, and its rates would look right.
 */
function judge(ctx: TaxContext, doc: TaxDoc): { judged: Judged[]; issues: TaxIssue[] } {
  if (ctx.day !== doc.taxPoint) {
    throw new Error(`tax context of ${ctx.day} for a document with tax point ${doc.taxPoint}`);
  }
  const judged: Judged[] = [];
  const issues: TaxIssue[] = [];
  const regime = ctx.pack.tax?.regime;
  for (const line of doc.lines) {
    const refuse = (code: string) => issues.push({ lineId: line.lineId, code });
    const wanted = line.taxCode ?? ctx.defaultCode;
    const chosen = ctx.codes.find((c) => c.code === wanted);
    if (chosen === undefined || regime === undefined) {
      refuse('unknown_tax_code');
      continue;
    }
    const answer = determineSaleTax({
      seller: {
        country: doc.seller.country,
        regime,
        registrations: doc.seller.registrations,
      },
      buyer: doc.buyer,
      item: {
        supply: line.supply,
        taxClass: line.taxClass,
        ...(line.supply === 'services' ? { servicePlace: line.servicePlace } : {}),
      },
      chosen,
      find: ctx.find,
    });
    if (!answer.ok) {
      refuse(answer.issue);
      continue;
    }
    if (answer.engine !== 'pack' || isProviderRated(answer.code)) {
      refuse('regime_not_supported');
      continue;
    }
    try {
      lineNet(line);
    } catch (error) {
      if (!(error instanceof TaxCalcError)) throw error;
      refuse(error.code);
      continue;
    }
    const { code, reason, warnings } = answer;
    judged.push({ line, code, reason, warnings });
  }
  return { judged, issues };
}

/** The value all of `list` share, compared as `key` writes it, else `null`. */
function shared<T>(list: T[], key: (value: T) => string): T | null {
  const first = list[0] as T;
  return list.every((value) => key(value) === key(first)) ? first : null;
}

const textKey = (text: LanguageMap | undefined): string =>
  JSON.stringify(Object.entries(text ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)));

export const packEngine: TaxEngine = {
  name: 'pack',
  async compute(ctx, doc) {
    const { judged, issues } = judge(ctx, doc);
    if (issues.length > 0) return { ok: false, issues };
    const calcLines: CalcLine[] = judged.map(({ line, code }) => ({
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      category: code.category,
      rate: code.rate,
    }));
    let calc: Calculation;
    try {
      calc = calculateDocument(calcLines);
    } catch (error) {
      if (!(error instanceof TaxCalcError)) throw error;
      const lineId = error.line === null ? null : (judged[error.line]?.line.lineId ?? null);
      return { ok: false, issues: [{ lineId, code: error.code }] };
    }
    // A row's rate is the normalized text of its lines' rates, so the values are equal.
    const inRow = (code: TaxCodeInfo, row: Calculation['breakdown'][number]) =>
      code.category === row.category && Number(code.rate) === Number(row.rate);
    return {
      ok: true,
      lines: judged.map(({ line, code, reason, warnings }, i) => ({
        lineId: line.lineId,
        taxCode: code.code,
        category: code.category,
        rate: (calc.breakdown.find((row) => inRow(code, row)) as { rate: string }).rate,
        net: (calc.lines[i] as { net: number }).net,
        reason,
        ...(warnings === undefined ? {} : { warnings }),
      })),
      rows: calc.breakdown.map((row) => {
        const codes = judged.map((j) => j.code).filter((code) => inRow(code, row));
        const text = shared(codes, (c) => textKey(c.exemptionText))?.exemptionText;
        return {
          category: row.category,
          rate: row.rate,
          taxCode: shared(codes, (c) => c.code)?.code ?? null,
          taxable: row.taxable,
          tax: row.tax,
          exemptionCode: shared(codes, (c) => c.exemptionCode ?? '')?.exemptionCode ?? null,
          exemptionText: text === undefined ? null : { ...text },
        };
      }),
      netTotal: calc.netTotal,
      taxTotal: calc.taxTotal,
      total: calc.total,
    };
  },
};

/** True when a VAT number not checked yet stops some line; the caller then asks for a check once. */
export function needsVatCheck(ctx: TaxContext, doc: TaxDoc): boolean {
  if (doc.buyer.vatValid !== null) return false;
  return judge(ctx, doc).issues.some((issue) => issue.code === 'vat_number_unchecked');
}

let engines = new Map<TaxEngine['name'], TaxEngine>();

export function defineTaxEngine(name: TaxEngine['name'], engine: TaxEngine): void {
  if (engines.has(name)) throw new Error(`tax engine ${name} is already defined`);
  engines.set(name, engine);
}

/** The engine the pack names; `tax_engine_missing` when it names none that is registered. */
export function taxEngineFor(pack: CountryPack): TaxEngine {
  const name = pack.tax?.engine;
  const engine = name === undefined ? undefined : engines.get(name);
  if (engine === undefined) {
    throw new ValidationError([{ path: 'legalEntityId', code: 'tax_engine_missing' }]);
  }
  return engine;
}

/** Replaces the registered engines by `list`; the answer puts the earlier ones back. */
export function useTaxEnginesForTests(list: readonly TaxEngine[]): () => void {
  const before = engines;
  engines = new Map(list.map((engine) => [engine.name, engine]));
  return () => {
    engines = before;
  };
}

defineTaxEngine('pack', packEngine);
