// Pure lookups on a resolved country pack (design part 14, P4): the tax codes valid on a day, the
// `find` of `determineTax`, the rate of a code on a day, the legal mentions of an invoice, the US
// nexus rule of a state, a report definition, the 1099-NEC threshold of a year and the pack's
// defaults. A rate change takes effect on its `validFrom` day with no tenant write (design P2).
// Every function is pure and never changes its input; every returned object is fresh. A `day` is
// `YYYY-MM-DD`; a value that is not a real day of that form throws `RangeError` from every
// function that takes one (DECISIONS.md, T14CS06).
import type { DetermineInput, LanguageMap, RateClass, TaxCategory, TaxCodeInfo } from '@erp/tax';
import { evaluateCondition } from './conditions.ts';
import type {
  CountryPack,
  DatedRate,
  NexusRule,
  PackFacts,
  PackTaxCode,
  ReportDef,
} from './format.ts';
import type { PurchaseKind } from './vocabulary.ts';

/** A tax code of a pack on one day, as `determineTax` and the tax-code rows take it. */
export type PackTaxCodeInfo = TaxCodeInfo & {
  packId: string;
  packVersion: string;
  purchaseKind?: PurchaseKind;
  providerRated: boolean;
};

/** The defaults a tenant's settings start from when it picks the pack. */
export interface PackDefaults {
  currency: string | null;
  timeZone: string | null;
  fiscalYearStartMonth: number;
  locale: CountryPack['locale'] | null;
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const COUNTRY = /^[A-Z]{2}$/;

/** `-0` (which `JSON.parse('-0')` gives and `validatePack` accepts as zero) answered as `0`. */
function zero<T extends number | null>(n: T): T {
  return (n === 0 ? 0 : n) as T;
}

/** Throws `RangeError` unless `day` is a real calendar day written `YYYY-MM-DD`. */
function checkDay(day: unknown): asserts day is string {
  const m = typeof day === 'string' ? DAY.exec(day) : null;
  if (m !== null) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const t = new Date(Date.UTC(2000, mo - 1, d));
    t.setUTCFullYear(y);
    if (
      mo >= 1 &&
      mo <= 12 &&
      d >= 1 &&
      t.getUTCFullYear() === y &&
      t.getUTCMonth() === mo - 1 &&
      t.getUTCDate() === d
    ) {
      return;
    }
  }
  throw new RangeError(`not a day of the form YYYY-MM-DD: ${String(day)}`);
}

/** The rate of a dated list on `day` (the list in increasing `validFrom`), or null before the first. */
function datedRateOn(rates: readonly DatedRate[] | undefined, day: string): string | null {
  if (!Array.isArray(rates)) return null;
  let rate: string | null = null;
  for (const r of rates) {
    if (r.validFrom <= day) rate = r.rate;
    else break;
  }
  return rate;
}

/**
 * The rate text of `code` on `day`, unchanged: that of the last entry with `validFrom <= day`;
 * `null` before the first entry and for a code without `rates`. Throws `RangeError` for a
 * malformed day.
 */
export function rateOn(code: PackTaxCode, day: string): string | null {
  checkDay(day);
  return datedRateOn(code.rates, day);
}

function infoOf(
  pack: CountryPack,
  code: PackTaxCode,
  rate: string,
  providerRated: boolean,
): PackTaxCodeInfo {
  const info: PackTaxCodeInfo = {
    id: `${pack.id}:${code.code}`,
    code: code.code,
    category: code.category,
    rateClass: code.rateClass,
    country: pack.countries[0] as string,
    rate,
    packId: pack.id,
    packVersion: pack.version,
    providerRated,
  };
  if (code.exemptionCode !== undefined) info.exemptionCode = code.exemptionCode;
  if (code.exemptionText !== undefined) info.exemptionText = { ...code.exemptionText };
  if (code.purchaseKind !== undefined) info.purchaseKind = code.purchaseKind;
  return info;
}

/** `taxCodesOn` after the day check. */
function codesOn(
  pack: CountryPack,
  day: string,
  appliesTo: 'sales' | 'purchases' | undefined,
): PackTaxCodeInfo[] {
  const tax = pack.tax;
  if (tax === undefined) return [];
  const provider = tax.engine === 'provider';
  const out: PackTaxCodeInfo[] = [];
  for (const code of tax.codes) {
    if (appliesTo !== undefined && code.appliesTo !== appliesTo && code.appliesTo !== 'both') {
      continue;
    }
    if (provider) {
      out.push(infoOf(pack, code, '0', true));
      continue;
    }
    const rate = datedRateOn(code.rates, day);
    if (rate !== null) out.push(infoOf(pack, code, rate, false));
  }
  return out;
}

/**
 * The tax codes of `pack` valid on `day`, in pack order. `appliesTo` `sales` keeps the codes of
 * `sales` and `both`, `purchases` those of `purchases` and `both`, none keeps all. A `pack`-engine
 * code without a rate on `day` is left out; under engine `provider` every code is kept with rate
 * `'0'` and `providerRated: true`. `[]` without a `tax` section. Throws `RangeError` for a
 * malformed day and `TypeError` for an `appliesTo` other than `sales`, `purchases` or `undefined`
 * (`'both'` or `'SALES'` would otherwise answer a narrower list without a word).
 */
export function taxCodesOn(
  pack: CountryPack,
  day: string,
  appliesTo?: 'sales' | 'purchases',
): PackTaxCodeInfo[] {
  checkDay(day);
  if (appliesTo !== undefined && appliesTo !== 'sales' && appliesTo !== 'purchases') {
    throw new TypeError(`appliesTo is sales, purchases or undefined: ${String(appliesTo)}`);
  }
  return codesOn(pack, day, appliesTo);
}

/** The abbreviation of a rate class in a synthesized one-stop-shop code (`OSS_DE_STD`). */
const OSS_ABBR: Readonly<Record<RateClass, string>> = Object.freeze({
  standard: 'STD',
  reduced: 'RED',
  reduced2: 'RED2',
  super_reduced: 'SRED',
  parking: 'PARK',
  zero: 'ZERO',
  none: 'NONE',
});

function hasKey(by: unknown, key: string): boolean {
  return typeof by === 'object' && by !== null && Object.hasOwn(by, key);
}

/**
 * The `find` that `determineTax` of `@erp/tax` takes, for `pack` on `day`. For the pack's own
 * country: by `{ category }` the first code in pack order of that category that applies to sales
 * and is valid on `day`; by `{ rateClass }` the first such code of category `S` with that rate
 * class. For another country, by `{ rateClass }`: a code `OSS_<CC>_<ABBR>` synthesized from
 * `pack.tax.foreign` when it has that country and rate class with a rate on `day` (DECISIONS.md,
 * T14CS06, on the abbreviations); by `{ category }` `null`. A country that is not `^[A-Z]{2}$`
 * (`'de'`, `'DEU'`) has no code of another country, so every synthesized code matches
 * `^[A-Z0-9_]{1,12}$`. Anything else answers `null`. Throws
 * `RangeError` for a malformed day at once, before any `find`; the `find` itself never throws.
 */
export function findTaxCode(pack: CountryPack, day: string): DetermineInput['find'] {
  checkDay(day);
  const own = pack.countries[0];
  return (country, by) => {
    const tax = pack.tax;
    if (tax === undefined || typeof country !== 'string') return null;
    if (country === own) {
      const sales = codesOn(pack, day, 'sales');
      if (hasKey(by, 'category')) {
        const category = (by as { category: TaxCategory }).category;
        return sales.find((c) => c.category === category) ?? null;
      }
      if (hasKey(by, 'rateClass')) {
        const rateClass = (by as { rateClass: RateClass }).rateClass;
        return sales.find((c) => c.category === 'S' && c.rateClass === rateClass) ?? null;
      }
      return null;
    }
    // Only a country code makes a code of at most 12 characters (`OSS_<CC>_<ABBR>`).
    if (!COUNTRY.test(country)) return null;
    if (!hasKey(by, 'rateClass') || !Array.isArray(tax.foreign)) return null;
    const rateClass = (by as { rateClass: RateClass }).rateClass;
    if (!Object.hasOwn(OSS_ABBR, rateClass)) return null;
    for (const f of tax.foreign) {
      if (f.country !== country || f.rateClass !== rateClass) continue;
      const rate = datedRateOn(f.rates, day);
      if (rate === null) continue;
      const code = `OSS_${country}_${OSS_ABBR[rateClass]}`;
      const info: PackTaxCodeInfo = {
        id: `${pack.id}:${code}`,
        code,
        category: 'S',
        rateClass,
        country,
        rate,
        packId: pack.id,
        packVersion: pack.version,
        providerRated: false,
      };
      return info;
    }
    return null;
  };
}

/**
 * The mentions of `pack.invoice.legalMentions` whose `when` holds for `facts`, in pack order;
 * `[]` without an `invoice` section.
 */
export function legalMentions(
  pack: CountryPack,
  facts: PackFacts,
): { id: string; text: LanguageMap }[] {
  const mentions = pack.invoice?.legalMentions;
  if (!Array.isArray(mentions)) return [];
  const out: { id: string; text: LanguageMap }[] = [];
  for (const m of mentions) {
    if (evaluateCondition(m.when, facts)) out.push({ id: m.id, text: { ...m.text } });
  }
  return out;
}

/**
 * Of the nexus rules of `region` in `pack.tax.nexus`, the one with the greatest `validFrom <= day`
 * (the first such in pack order on a tie), a copy with `-0` thresholds answered as `0`; `null` when
 * none. Throws `RangeError` for a malformed day.
 */
export function nexusRule(pack: CountryPack, region: string, day: string): NexusRule | null {
  checkDay(day);
  const rules = pack.tax?.nexus;
  if (!Array.isArray(rules)) return null;
  let best: NexusRule | null = null;
  for (const r of rules) {
    if (r.region !== region || r.validFrom > day) continue;
    if (best === null || r.validFrom > best.validFrom) best = r;
  }
  if (best === null) return null;
  const rule = { ...best };
  if (typeof rule.salesThreshold === 'number') rule.salesThreshold = zero(rule.salesThreshold);
  if (typeof rule.transactionThreshold === 'number') {
    rule.transactionThreshold = zero(rule.transactionThreshold);
  }
  return rule;
}

/** The report with the id `idOrKind`, else the first report of that kind, else `null`. */
export function reportOf(pack: CountryPack, idOrKind: string): ReportDef | null {
  const reports = pack.reports;
  if (!Array.isArray(reports)) return null;
  const found = reports.find((r) => r.id === idOrKind) ?? reports.find((r) => r.kind === idOrKind);
  return found === undefined ? null : structuredClone(found);
}

/**
 * The 1099-NEC threshold of `year` (USD minor units): in the first `vendor_1099` report, the amount
 * of the threshold with the greatest `validFrom` on or before `<year>-12-31`; `null` without such a
 * report or threshold, or for a year that is not an integer from 1900 to 9999.
 */
export function form1099Threshold(pack: CountryPack, year: number): number | null {
  if (!Number.isInteger(year) || year < 1900 || year > 9999) return null;
  const report = pack.reports?.find((r) => r.kind === 'vendor_1099');
  if (report === undefined || report.kind !== 'vendor_1099') return null;
  const end = `${String(year)}-12-31`;
  let best: { validFrom: string; amount: number } | null = null;
  for (const t of report.thresholds) {
    if (t.validFrom > end) continue;
    if (best === null || t.validFrom > best.validFrom) best = t;
  }
  return best === null ? null : zero(best.amount);
}

/** The pack's defaults: from `locale` and `fiscalYear.defaultStartMonth` (1 when absent). */
export function defaultsOf(pack: CountryPack): PackDefaults {
  const locale = pack.locale;
  return {
    currency: locale?.currency ?? null,
    timeZone: locale?.timeZone ?? null,
    fiscalYearStartMonth: pack.fiscalYear?.defaultStartMonth ?? 1,
    locale: locale === undefined ? null : { ...locale },
  };
}
