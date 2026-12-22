// The validator of the pack format (design part 14, P3 "Validation"). Our own code, no library:
// it walks one pack (a country pack or a layer) and answers every way it breaks the format as
// `{ path, code }` issues. It never throws and never changes its input. A registry refuses a pack
// with any issue.
import { isCurrency, isTimeZone } from '@erp/money';
import { EXEMPTION_CODES, TAX_CATEGORIES } from '@erp/tax';
import { conditionIssues } from './conditions.ts';
import {
  ACCOUNT_KINDS,
  ACCOUNT_ROLE_KEYS,
  EINVOICE_FORMATS,
  ENGINES,
  EXPORT_FORMATS,
  PROVIDERS,
  PURCHASE_KINDS,
  RATE_CLASSES,
  REGIMES,
  REPORT_LINE_KEYS,
  REPORT_LINE_KINDS,
  type ReportLineKey,
  US_REGIONS,
  VAT_ROLES,
} from './vocabulary.ts';

/** The issue codes of design P3 "Validation", in that order. Frozen. */
export const PACK_ISSUE_CODES = Object.freeze([
  'format',
  'id_shape',
  'country',
  'currency',
  'time_zone',
  'day',
  'month',
  'rate',
  'rate_order',
  'rate_category',
  'missing_rates',
  'provider_rates',
  'duplicate',
  'unknown_category',
  'unknown_rate_class',
  'exemption_required',
  'unknown_exemption',
  'unknown_kind',
  'unknown_report_line',
  'kind_report_line',
  'unknown_role',
  'role_unmapped',
  'unknown_account',
  'unknown_tax_code',
  'unknown_box',
  'box_cycle',
  'unknown_fact',
  'unknown_format',
  'unknown_export',
  'pattern',
  'unknown_region',
  'layer_unknown',
  'layer_cycle',
  'not_plain_data',
] as const);
export type PackIssueCode = (typeof PACK_ISSUE_CODES)[number];

/**
 * One way a pack breaks the format. `path` is `''` for the root, members joined by `.`, indexes
 * as `[i]`, a record key as `.key` (`tax.codes[2].rates[0].rate`, `chart.roles.bank`).
 */
export type PackIssue = { path: string; code: PackIssueCode };

type Rec = Record<string, unknown>;
type Add = (path: string, code: PackIssueCode) => void;

// Lists P3 writes inline.
const APPLIES_TO = ['sales', 'purchases', 'both'] as const;
const DATE_FORMATS = ['YYYY-MM-DD', 'MM/DD/YYYY', 'DD/MM/YYYY', 'DD.MM.YYYY'] as const;
const SCHEMES = ['vat', 'oss', 'us_sales_tax'] as const;
const SUPPLIES = ['goods', 'services'] as const;
const COMBINES = ['or', 'and'] as const;
const NEXUS_PERIODS = [
  'current_or_previous_calendar_year',
  'previous_calendar_year',
  'rolling_12_months',
  'previous_four_quarters',
] as const;
const MEASURES = ['gross', 'retail', 'taxable'] as const;
const LAYOUTS = ['by_nature', 'by_function'] as const;
const REPORT_KINDS = [
  'tax_return',
  'ec_sales_list',
  'jurisdiction_summary',
  'vendor_1099',
] as const;
const REPORT_PERIODS = ['month', 'quarter', 'year'] as const;
const ROUNDINGS = ['whole_units_toward_zero', 'minor_units'] as const;
const FORMS = ['nec'] as const;
const PAY_METHODS = ['bank', 'card', 'cash', 'other'] as const;
const SIGNS = ['credit', 'debit'] as const;
const CREDIT_NOTES = ['same_series', 'own_series'] as const;
const SELLER_FIELDS = ['vatNumber', 'registrationNumber', 'legalName', 'address'] as const;
const BUYER_FIELDS = ['vatNumber', 'address', 'region', 'postalCode'] as const;
const PACK_KINDS = ['country', 'layer'] as const;
/** Categories that need an exemption code under `eu_vat` (design P3 and EN 16931). */
const NEEDS_EXEMPTION = ['E', 'AE', 'K', 'G', 'O'];
/** Categories that may carry a non-zero rate. */
const RATED = ['S', 'L'];

// Shapes.
const PACK_ID = /^[a-z]{2}$/;
const COUNTRY = /^[A-Z]{2}$/;
const VERSION = /^(\d{4}-\d{2}-\d{2})(\.\d{1,3})?$/;
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const TAX_CODE = /^[A-Z0-9_]{1,12}$/;
const ACCOUNT_NUMBER = /^[0-9A-Za-z][0-9A-Za-z.-]{0,19}$/;
const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const BOX = /^[0-9A-Za-z]{1,8}$/;
const RATE = /^(0|[1-9][0-9]{0,2})(\.[0-9]{1,4})?$/;
const LANGUAGE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

// Members of each object, in P3's order (the walk order); every object is closed.
const ROOT_MEMBERS = [
  'format',
  'id',
  'kind',
  'extends',
  'countries',
  'version',
  'checkedOn',
  'name',
  'sources',
  'locale',
  'fiscalYear',
  'tax',
  'chart',
  'reports',
  'invoice',
  'einvoice',
  'exports',
];
const ROOT_REQUIRED = [
  'format',
  'id',
  'kind',
  'countries',
  'version',
  'checkedOn',
  'name',
  'sources',
];
const LAYER_ONLY_NOT = ['locale', 'fiscalYear', 'chart', 'einvoice', 'exports'];
const LAYER_MEMBERS = ROOT_MEMBERS.filter((m) => !LAYER_ONLY_NOT.includes(m));
const TAX_MEMBERS = [
  'regime',
  'engine',
  'provider',
  'codes',
  'foreign',
  'registrationSchemes',
  'exemptions',
  'taxClasses',
  'defaults',
  'regions',
  'nexus',
];
const LAYER_TAX_MEMBERS = ['regime', 'foreign', 'codes', 'exemptions', 'taxClasses'];
const CODE_MEMBERS = [
  'code',
  'name',
  'category',
  'rateClass',
  'appliesTo',
  'exemptionCode',
  'exemptionText',
  'purchaseKind',
  'rates',
];
const TAX_ACCOUNT_MEMBERS = ['output', 'input', 'reverseOutput', 'reverseInput'];

/**
 * Answers every way `data` breaks the pack format of design P3, as `{ path, code }` issues in walk
 * order, at most one per `(path, code)`; `[]` means the pack is well formed. Never throws, never
 * changes `data`. A member of the wrong JSON type gets one issue and is not walked further.
 *
 * | Code | Raised when |
 * | --- | --- |
 * | `not_plain_data` | anywhere: a function, symbol, bigint, `undefined`, non-finite number, an object whose prototype is not `Object.prototype` or `null` (class instance, `Date`, `Map`), a cycle, objects and arrays nested deeper than 64 levels (at the 65th). Checked first over the whole input; if any, only these issues are answered |
 * | `format` | the structure: root not an object; `format` not `1`; a required member missing; a member of the wrong JSON type; an unknown member (every object is closed); an empty list where P3 needs one (`countries`, `sources`, `codes`, `accounts`, `boxes`, `sum`, `periods`, `thresholds`, a layer's `foreign`); a value outside a list P3 writes inline (`appliesTo`, `sign`, `period`, `measure`, `combine`, `rounding`, `statementLayout`, `dateFormat`, `weekStart`, `creditNotes`, `regime`, `engine`, `provider`, schemes, seller and buyer field names, `supply`, `form`, report `periods`, `excludeMethods` outside `bank`, `card`, `cash`, `other`); a free text, language-map text or `url` holding a lone surrogate (not well-formed Unicode); a language map that is not an object of non-empty texts with `en` and keys like `en`, `sv`, `en-US`; `provider` missing on a `provider` engine or present on a `pack` engine; `version` not `^\d{4}-\d{2}-\d{2}(\.\d{1,3})?$`; a layer holding `locale`, `fiscalYear`, `chart`, `einvoice`, `exports`, or `tax` / `invoice` members beyond `LayerTaxSection` (`regime`, `foreign`, optional `codes`, `exemptions`, `taxClasses`) / `legalMentions`; a formula with no box named; conditions nested deeper than 10 |
 * | `id_shape` | pack `id` not `^[a-z]{2}$`; a country pack's id not its country in lower case; `extends` entries; tax `code` not `^[A-Z0-9_]{1,12}$`; account `number` not `^[0-9A-Za-z][0-9A-Za-z.\-]{0,19}$`; ids of chart, report, mention, exemption and tax class not `^[a-z0-9][a-z0-9-]{0,39}$`; `box` not `^[0-9A-Za-z]{1,8}$` |
 * | `country` | a country not `^[A-Z]{2}$`; a country pack without exactly one country; a `foreign` country of a layer not among its `countries`, or of a country pack equal to its own country (a resolved pack holds its layers' `foreign`, so `validatePack` accepts the member on a country pack; the registry refuses it in an unresolved one); `sellerCountry` in a condition |
 * | `currency`, `time_zone` | `locale.currency` fails `isCurrency`; `locale.timeZone` fails `isTimeZone` (`@erp/money`) |
 * | `day` | a `validFrom`, `checkedOn`, `readOn`, or the date part of `version`, that is not a real `YYYY-MM-DD` day (leap years) |
 * | `month` | `fiscalYear` months not integers 1 to 12, or the default not among `allowedStartMonths` |
 * | `rate` | a rate text that is not a percent from 0 to 100 written as digits, an optional point and one to four decimals, with no sign and no leading zero but `0` itself (`0`, `6`, `25`, `12.5`, `100.0000` pass; `-0`, `05`, `25.`, `.5`, `1e2`, `100.0001` fail) |
 * | `rate_order` | `validFrom` not strictly increasing in a rate list, a `thresholds` list, or the nexus rules of one region |
 * | `rate_category` | a non-zero rate on a code whose category is not `S` or `L` |
 * | `missing_rates`, `provider_rates` | a code without rates under engine `pack` (a layer's `codes` count as `pack`-engine codes); a code with `rates` under engine `provider` |
 * | `duplicate` | a repeated tax code, account number, report id, box, mention id, exemption id, tax class id, region code, country, scheme, month, format, export, period, or seller field |
 * | `unknown_category`, `unknown_rate_class` | a value outside `TAX_CATEGORIES` / `RATE_CLASSES` (`src/vocabulary.ts`) in codes, `foreign`, exemptions, selectors, `{ fact: 'categories' }` |
 * | `exemption_required`, `unknown_exemption` | under regime `eu_vat` only (a pack's `tax.regime`, a layer's for its own codes): category `E`, `AE`, `K`, `G` or `O` without `exemptionCode`; an `exemptionCode` (of a code or of `tax.exemptions`) outside `EXEMPTION_CODES`. Under `us_sales_tax` neither is raised: the VATEX list is EU law (a `- T14CS03:` line in docs/DECISIONS.md) |
 * | `unknown_kind` | pack `kind`, account `kind`, a `classReportLines` kind, report `kind`, `purchaseKind`, selector `purchaseKinds` (`none` allowed) |
 * | `unknown_report_line`, `kind_report_line` | a report line (account, `classReportLines`, `reportLabels` key) outside `REPORT_LINE_KEYS`; a kind outside `REPORT_LINE_KINDS` of its line |
 * | `unknown_role`, `role_unmapped` | a `roles` key outside `ACCOUNT_ROLE_KEYS`, a selector role outside `VAT_ROLES`; a key of `ACCOUNT_ROLE_KEYS` missing from `roles` |
 * | `unknown_account` | a `roles` or `taxAccounts` value that is not an account number of the chart |
 * | `unknown_tax_code` | an account `taxCode`, a `taxAccounts` key, `defaults.sales` (needs `appliesTo` `sales`/`both`), `defaults.purchases` (`purchases`/`both`) not naming a code of the pack; `taxClassGoods`/`taxClassServices` not naming a tax class of that `supply` |
 * | `unknown_box`, `box_cycle` | a formula naming a box not in its report; a cycle of formulas (at each formula box on it) |
 * | `unknown_fact` | a condition fact outside `FACT_KEYS`; `has` on a non-list fact or `eq` on a list fact; `eq` of the wrong type; `kind` not `invoice`/`credit_note`; a `reasons` value outside `TAX_REASONS`; a condition object that is none of the six P3 shapes |
 * | `unknown_format`, `unknown_export` | an e-invoice format outside `EINVOICE_FORMATS` or a `default` not `null` and not in `formats`; an export outside `EXPORT_FORMATS` |
 * | `pattern` | `suggestedPattern` breaks T07D's grammar with `NUMBER_TOKENS`: 1 to 60 characters; literals `[A-Za-z0-9 /_.-]`; tokens `{ENTITY}`, `{FY}`, `{FYY}`, `{YYYY}`, `{YY}`, `{MM}`, `{seq}`, `{seq:1}`..`{seq:12}`; exactly one `seq`; `{FY}`/`{FYY}` not with `{YYYY}`, `{YY}`, `{MM}` |
 * | `unknown_region` | under regime `us_sales_tax` a region code outside `US_REGIONS`; a nexus `region` not in `tax.regions` |
 * | `layer_unknown`, `layer_cycle` | never by `validatePack` (it sees one pack); the registry raises them (T14CS05) |
 *
 * Nexus thresholds and 1099 amounts are safe integers from 0 (`format`; `-0`, which `JSON.parse`
 * gives for `-0`, is the number zero and passes, and the lookups answer it as `0`); `sources[].url`,
 * when present, starts with `https://` (`format`).
 *
 * Settled details (the table leaves them open; the T14CS03 report lists them): a missing member's
 * issue is at the member's path (`tax.provider`); a free text (source topic, region name, `sruCode`,
 * `prefix`, ...) is a non-empty string; `locale.language` and `numberLocale` have the shape of a
 * language-map key; a pack with an unknown `kind` is walked as a country pack; a report with an
 * unknown `kind` is checked for `id` and `name` only; a reference to a code or tax class whose own
 * `appliesTo` or `supply` is wrong answers nothing more; a box with `formula` is a formula box (`sign`
 * and `sum` then unknown members); a `foreign` entry repeats when its country and rate class repeat,
 * and an empty `rates` list there answers `missing_rates`; cross references are skipped when the list
 * they name has the wrong JSON type.
 */
export function validatePack(data: unknown): PackIssue[] {
  const out: PackIssue[] = [];
  const seen = new Set<string>();
  const add: Add = (path, code) => {
    const key = `${path}\u0000${code}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ path, code });
  };
  // The walk reads the plain copy, never `data` itself: an exotic object (a proxy) could answer the
  // walk differently from the plain-data check, or throw.
  const copy = plainIssues(data, '', new Set<object>(), 1, add);
  if (out.length > 0) return out;
  walkPack(copy, add);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Plain data

/**
 * Objects and arrays nested deeper than this (the root is level 1) are `not_plain_data` at the
 * first level beyond. A well-formed pack stays far below it (a condition nested 10 deep through
 * `all` sits near level 25); the bound keeps the answer the same on every call stack size and its
 * path short (T14CS08).
 */
const MAX_NESTING = 64;

/**
 * Adds a `not_plain_data` issue for every part of `value` that is not plain data, and returns a
 * plain copy of it (each member read once, through its descriptor) for the walk.
 */
function plainIssues(
  value: unknown,
  path: string,
  stack: Set<object>,
  level: number,
  add: Add,
): unknown {
  const type = typeof value;
  if (type === 'string' || type === 'boolean') return value;
  if (type === 'number') {
    if (!Number.isFinite(value)) add(path, 'not_plain_data');
    return value;
  }
  if (type !== 'object') {
    add(path, 'not_plain_data');
    return null;
  }
  if (value === null) return null;
  const obj = value as object;
  if (level > MAX_NESTING) {
    add(path, 'not_plain_data');
    return null;
  }
  if (stack.has(obj)) {
    add(path, 'not_plain_data');
    return null;
  }
  stack.add(obj);
  try {
    if (Array.isArray(obj)) {
      const copy: unknown[] = [];
      if (Object.getPrototypeOf(obj) !== Array.prototype) {
        add(path, 'not_plain_data');
        return copy;
      }
      const length = obj.length;
      for (const key of Reflect.ownKeys(obj)) {
        if (key === 'length') continue;
        if (typeof key === 'symbol' || !isIndex(key, length)) add(path, 'not_plain_data');
      }
      for (let i = 0; i < length; i++) {
        const d = Object.getOwnPropertyDescriptor(obj, String(i));
        if (d === undefined || !('value' in d) || !d.enumerable) {
          add(at(path, i), 'not_plain_data');
          copy.push(null);
        } else copy.push(plainIssues(d.value, at(path, i), stack, level + 1, add));
      }
      return copy;
    }
    const copy: Rec = {};
    const proto = Object.getPrototypeOf(obj);
    if (proto !== Object.prototype && proto !== null) {
      add(path, 'not_plain_data');
      return copy;
    }
    for (const key of Reflect.ownKeys(obj)) {
      if (typeof key === 'symbol') {
        add(path, 'not_plain_data');
        continue;
      }
      const d = Object.getOwnPropertyDescriptor(obj, key);
      if (d === undefined || !('value' in d) || !d.enumerable) {
        add(dot(path, key), 'not_plain_data');
        continue;
      }
      // defineProperty, so that an own `__proto__` member stays an ordinary member of the copy.
      Object.defineProperty(copy, key, {
        value: plainIssues(d.value, dot(path, key), stack, level + 1, add),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return copy;
  } catch {
    // A proxy trap that throws, or nesting beyond the call stack: not plain data either way.
    add(path, 'not_plain_data');
    return null;
  } finally {
    stack.delete(obj);
  }
}

function isIndex(key: string, length: number): boolean {
  if (!/^(0|[1-9][0-9]*)$/.test(key)) return false;
  return Number(key) < length;
}

// ---------------------------------------------------------------------------------------------
// Helpers of the walk (the data is plain from here on)

function dot(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

function at(path: string, i: number): string {
  return `${path}[${i}]`;
}

function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function has(o: Rec, key: string): boolean {
  return Object.hasOwn(o, key);
}

function get(o: Rec, key: string): unknown {
  return Object.hasOwn(o, key) ? o[key] : undefined;
}

function includes(list: readonly string[], value: string): boolean {
  return list.includes(value);
}

/** Unknown members and missing required members of a closed object: `format` at the member. */
function closed(
  o: Rec,
  path: string,
  allowed: readonly string[],
  required: readonly string[],
  add: Add,
): void {
  for (const key of Object.keys(o)) if (!allowed.includes(key)) add(dot(path, key), 'format');
  for (const key of required) if (!has(o, key)) add(dot(path, key), 'format');
}

function object(v: unknown, path: string, add: Add): Rec | null {
  if (isRecord(v)) return v;
  add(path, 'format');
  return null;
}

function list(v: unknown, path: string, add: Add, nonEmpty = false): unknown[] | null {
  if (!Array.isArray(v)) {
    add(path, 'format');
    return null;
  }
  if (nonEmpty && v.length === 0) add(path, 'format');
  return v;
}

/** Any string (its shape is checked by the caller). */
function string(v: unknown, path: string, add: Add): string | null {
  if (typeof v === 'string') return v;
  add(path, 'format');
  return null;
}

/** A code point that is a lone surrogate (`u` mode pairs the halves of an astral character). */
const LONE_SURROGATE = /\p{Cs}/u;

/** A string that is well-formed Unicode (no lone surrogate): it encodes as UTF-8 unchanged. */
function wellFormed(s: string): boolean {
  return !LONE_SURROGATE.test(s);
}

/** A free text: a non-empty, well-formed string. */
function text(v: unknown, path: string, add: Add): string | null {
  if (typeof v === 'string' && v.length > 0 && wellFormed(v)) return v;
  add(path, 'format');
  return null;
}

function boolean(v: unknown, path: string, add: Add): void {
  if (typeof v !== 'boolean') add(path, 'format');
}

/** A value of a list P3 writes inline: `format` outside it. */
function oneOf<T extends string>(
  v: unknown,
  path: string,
  values: readonly T[],
  add: Add,
): T | null {
  if (typeof v === 'string' && includes(values, v)) return v as T;
  add(path, 'format');
  return null;
}

/** A value of a vocabulary list: `format` when not a string, `code` outside the list. */
function vocab<T extends string>(
  v: unknown,
  path: string,
  values: readonly T[],
  code: PackIssueCode,
  add: Add,
): T | null {
  if (typeof v !== 'string') {
    add(path, 'format');
    return null;
  }
  if (includes(values, v)) return v as T;
  add(path, code);
  return null;
}

function shaped(
  v: unknown,
  path: string,
  shape: RegExp,
  code: PackIssueCode,
  add: Add,
): string | null {
  const s = string(v, path, add);
  if (s === null) return null;
  if (shape.test(s)) return s;
  add(path, code);
  return null;
}

function isRealDay(s: string): boolean {
  const m = DAY.exec(s);
  if (m === null) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return day <= days;
}

/** A `YYYY-MM-DD` day: `format` when not a string, `day` when not a real day. */
function day(v: unknown, path: string, add: Add): string | null {
  const s = string(v, path, add);
  if (s === null) return null;
  if (isRealDay(s)) return s;
  add(path, 'day');
  return null;
}

/** A safe integer from 0: `format` otherwise. */
function count(v: unknown, path: string, add: Add): void {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) add(path, 'format');
}

function languageMap(v: unknown, path: string, add: Add): void {
  if (!isRecord(v)) {
    add(path, 'format');
    return;
  }
  const keys = Object.keys(v);
  const ok =
    keys.includes('en') &&
    keys.every((k) => {
      const t = v[k];
      return LANGUAGE.test(k) && typeof t === 'string' && t.length > 0 && wellFormed(t);
    });
  if (!ok) add(path, 'format');
}

/** Tracks repeated keys of one list: the second and later occurrence answers `duplicate`. */
function repeats(): (key: string, path: string, add: Add) => void {
  const seen = new Set<string>();
  return (key, path, add) => {
    if (seen.has(key)) add(path, 'duplicate');
    else seen.add(key);
  };
}

function isRateText(s: string): boolean {
  const m = RATE.exec(s);
  if (m === null) return false;
  const whole = Number(m[1]);
  if (whole < 100) return true;
  if (whole > 100) return false;
  return /^(\.0{1,4})?$/.test(m[2] ?? '');
}

function isZeroRate(s: string): boolean {
  return /^0(\.0{1,4})?$/.test(s);
}

// ---------------------------------------------------------------------------------------------
// The pack

/** Valid codes of the pack: code -> its `appliesTo` (null when that is wrong). Null: unknown list. */
type CodeMap = Map<string, string | null> | null;
/** Valid tax classes: id -> its `supply` (null when that is wrong). Null: unknown list. */
type ClassMap = Map<string, string | null> | null;

function walkPack(data: unknown, add: Add): void {
  if (!isRecord(data)) {
    add('', 'format');
    return;
  }
  const rawKind = get(data, 'kind');
  const layer = rawKind === 'layer';
  closed(data, '', layer ? LAYER_MEMBERS : ROOT_MEMBERS, ROOT_REQUIRED, add);

  if (has(data, 'format') && get(data, 'format') !== 1) add('format', 'format');

  let id: string | null = null;
  if (has(data, 'id')) id = shaped(get(data, 'id'), 'id', PACK_ID, 'id_shape', add);

  if (has(data, 'kind')) vocab(rawKind, 'kind', PACK_KINDS, 'unknown_kind', add);

  if (has(data, 'extends')) {
    const ext = list(get(data, 'extends'), 'extends', add);
    if (ext)
      ext.forEach((e, i) => {
        shaped(e, at('extends', i), PACK_ID, 'id_shape', add);
      });
  }

  const countries: string[] = [];
  if (has(data, 'countries')) {
    const arr = list(get(data, 'countries'), 'countries', add, true);
    if (arr) {
      const dup = repeats();
      arr.forEach((c, i) => {
        const p = at('countries', i);
        const s = shaped(c, p, COUNTRY, 'country', add);
        if (s !== null) {
          dup(s, p, add);
          countries.push(s);
        }
      });
      if (!layer && arr.length > 1) add('countries', 'country');
      const only = arr.length === 1 && countries.length === 1 ? countries[0] : undefined;
      if (!layer && only !== undefined && id !== null && id !== only.toLowerCase()) {
        add('id', 'id_shape');
      }
    }
  }
  const ownCountry = !layer && countries.length === 1 ? (countries[0] ?? null) : null;

  if (has(data, 'version')) {
    const v = string(get(data, 'version'), 'version', add);
    if (v !== null) {
      const m = VERSION.exec(v);
      if (m === null) add('version', 'format');
      else if (!isRealDay(m[1] ?? '')) add('version', 'day');
    }
  }
  if (has(data, 'checkedOn')) day(get(data, 'checkedOn'), 'checkedOn', add);
  if (has(data, 'name')) languageMap(get(data, 'name'), 'name', add);
  if (has(data, 'sources')) walkSources(get(data, 'sources'), add);

  if (!layer && has(data, 'locale')) walkLocale(get(data, 'locale'), add);
  if (!layer && has(data, 'fiscalYear')) walkFiscalYear(get(data, 'fiscalYear'), add);

  let codes: CodeMap = new Map();
  if (has(data, 'tax')) {
    codes = layer
      ? walkLayerTax(get(data, 'tax'), countries, add)
      : walkTax(get(data, 'tax'), ownCountry, add);
  }
  if (!layer && has(data, 'chart')) walkChart(get(data, 'chart'), codes, add);
  if (has(data, 'reports')) walkReports(get(data, 'reports'), add);
  if (has(data, 'invoice')) walkInvoice(get(data, 'invoice'), layer, add);
  if (!layer && has(data, 'einvoice')) walkEinvoice(get(data, 'einvoice'), add);
  if (!layer && has(data, 'exports')) {
    const arr = list(get(data, 'exports'), 'exports', add);
    if (arr) {
      const dup = repeats();
      arr.forEach((e, i) => {
        const p = at('exports', i);
        const s = vocab(e, p, EXPORT_FORMATS, 'unknown_export', add);
        if (s !== null) dup(s, p, add);
      });
    }
  }
}

function walkSources(v: unknown, add: Add): void {
  const arr = list(v, 'sources', add, true);
  if (!arr) return;
  arr.forEach((s, i) => {
    const p = at('sources', i);
    const o = object(s, p, add);
    if (!o) return;
    closed(o, p, ['topic', 'source', 'url', 'readOn', 'note'], ['topic', 'source', 'readOn'], add);
    if (has(o, 'topic')) text(get(o, 'topic'), dot(p, 'topic'), add);
    if (has(o, 'source')) text(get(o, 'source'), dot(p, 'source'), add);
    if (has(o, 'url')) {
      const url = string(get(o, 'url'), dot(p, 'url'), add);
      if (
        url !== null &&
        !(url.startsWith('https://') && url.length > 'https://'.length && wellFormed(url))
      ) {
        add(dot(p, 'url'), 'format');
      }
    }
    if (has(o, 'readOn')) day(get(o, 'readOn'), dot(p, 'readOn'), add);
    if (has(o, 'note')) text(get(o, 'note'), dot(p, 'note'), add);
  });
}

function walkLocale(v: unknown, add: Add): void {
  const o = object(v, 'locale', add);
  if (!o) return;
  const members = ['language', 'numberLocale', 'dateFormat', 'currency', 'timeZone', 'weekStart'];
  closed(o, 'locale', members, members, add);
  if (has(o, 'language')) shaped(get(o, 'language'), 'locale.language', LANGUAGE, 'format', add);
  if (has(o, 'numberLocale')) {
    shaped(get(o, 'numberLocale'), 'locale.numberLocale', LANGUAGE, 'format', add);
  }
  if (has(o, 'dateFormat')) oneOf(get(o, 'dateFormat'), 'locale.dateFormat', DATE_FORMATS, add);
  if (has(o, 'currency')) {
    const c = string(get(o, 'currency'), 'locale.currency', add);
    if (c !== null && !isCurrency(c)) add('locale.currency', 'currency');
  }
  if (has(o, 'timeZone')) {
    const z = string(get(o, 'timeZone'), 'locale.timeZone', add);
    if (z !== null && !isTimeZone(z)) add('locale.timeZone', 'time_zone');
  }
  if (has(o, 'weekStart')) {
    const w = get(o, 'weekStart');
    if (w !== 1 && w !== 7) add('locale.weekStart', 'format');
  }
}

function month(v: unknown, path: string, add: Add): number | null {
  if (typeof v !== 'number') {
    add(path, 'format');
    return null;
  }
  if (Number.isInteger(v) && v >= 1 && v <= 12) return v;
  add(path, 'month');
  return null;
}

function walkFiscalYear(v: unknown, add: Add): void {
  const o = object(v, 'fiscalYear', add);
  if (!o) return;
  const members = ['defaultStartMonth', 'allowedStartMonths'];
  closed(o, 'fiscalYear', members, members, add);
  let start: number | null = null;
  if (has(o, 'defaultStartMonth')) {
    start = month(get(o, 'defaultStartMonth'), 'fiscalYear.defaultStartMonth', add);
  }
  if (!has(o, 'allowedStartMonths')) return;
  const arr = list(get(o, 'allowedStartMonths'), 'fiscalYear.allowedStartMonths', add);
  if (!arr) return;
  const allowed: number[] = [];
  const dup = repeats();
  arr.forEach((m, i) => {
    const p = at('fiscalYear.allowedStartMonths', i);
    const n = month(m, p, add);
    if (n !== null) {
      dup(String(n), p, add);
      allowed.push(n);
    }
  });
  if (start !== null && !allowed.includes(start)) add('fiscalYear.defaultStartMonth', 'month');
}

// ---------------------------------------------------------------------------------------------
// Tax

function walkTax(v: unknown, ownCountry: string | null, add: Add): CodeMap {
  const o = object(v, 'tax', add);
  if (!o) return null;
  closed(
    o,
    'tax',
    TAX_MEMBERS,
    ['regime', 'engine', 'codes', 'registrationSchemes', 'defaults'],
    add,
  );
  const regime = has(o, 'regime') ? oneOf(get(o, 'regime'), 'tax.regime', REGIMES, add) : null;
  const engine = has(o, 'engine') ? oneOf(get(o, 'engine'), 'tax.engine', ENGINES, add) : null;
  if (has(o, 'provider')) {
    if (engine === 'pack') add('tax.provider', 'format');
    else oneOf(get(o, 'provider'), 'tax.provider', PROVIDERS, add);
  } else if (engine === 'provider') {
    add('tax.provider', 'format');
  }
  const codes = has(o, 'codes')
    ? walkCodes(get(o, 'codes'), 'tax.codes', regime, engine, add)
    : null;
  if (has(o, 'foreign')) {
    walkForeign(get(o, 'foreign'), (c) => c !== ownCountry, false, add);
  }
  if (has(o, 'registrationSchemes')) {
    const arr = list(get(o, 'registrationSchemes'), 'tax.registrationSchemes', add);
    if (arr) {
      const dup = repeats();
      arr.forEach((s, i) => {
        const p = at('tax.registrationSchemes', i);
        const ok = oneOf(s, p, SCHEMES, add);
        if (ok !== null) dup(ok, p, add);
      });
    }
  }
  if (has(o, 'exemptions')) walkExemptions(get(o, 'exemptions'), regime, add);
  const classes: ClassMap = has(o, 'taxClasses')
    ? walkTaxClasses(get(o, 'taxClasses'), add)
    : new Map();
  if (has(o, 'defaults')) walkDefaults(get(o, 'defaults'), codes, classes, add);
  let regions: Set<string> | null = new Set();
  if (has(o, 'regions')) regions = walkRegions(get(o, 'regions'), regime, add);
  if (has(o, 'nexus')) walkNexus(get(o, 'nexus'), regions, add);
  return codes;
}

function walkLayerTax(v: unknown, countries: readonly string[], add: Add): CodeMap {
  const o = object(v, 'tax', add);
  if (!o) return null;
  closed(o, 'tax', LAYER_TAX_MEMBERS, ['regime', 'foreign'], add);
  const regime = has(o, 'regime') ? oneOf(get(o, 'regime'), 'tax.regime', REGIMES, add) : null;
  if (has(o, 'foreign')) walkForeign(get(o, 'foreign'), (c) => countries.includes(c), true, add);
  const codes = has(o, 'codes')
    ? walkCodes(get(o, 'codes'), 'tax.codes', regime, 'pack', add)
    : new Map();
  if (has(o, 'exemptions')) walkExemptions(get(o, 'exemptions'), regime, add);
  if (has(o, 'taxClasses')) walkTaxClasses(get(o, 'taxClasses'), add);
  return codes;
}

function walkCodes(
  v: unknown,
  path: string,
  regime: string | null,
  engine: string | null,
  add: Add,
): CodeMap {
  const arr = list(v, path, add, true);
  if (!arr) return null;
  const codes = new Map<string, string | null>();
  arr.forEach((c, i) => {
    const p = at(path, i);
    const o = object(c, p, add);
    if (!o) return;
    closed(o, p, CODE_MEMBERS, ['code', 'name', 'category', 'rateClass', 'appliesTo'], add);
    let code: string | null = null;
    if (has(o, 'code')) code = shaped(get(o, 'code'), dot(p, 'code'), TAX_CODE, 'id_shape', add);
    if (has(o, 'name')) languageMap(get(o, 'name'), dot(p, 'name'), add);
    const category = has(o, 'category')
      ? vocab(get(o, 'category'), dot(p, 'category'), TAX_CATEGORIES, 'unknown_category', add)
      : null;
    if (has(o, 'rateClass')) {
      vocab(get(o, 'rateClass'), dot(p, 'rateClass'), RATE_CLASSES, 'unknown_rate_class', add);
    }
    const appliesTo = has(o, 'appliesTo')
      ? oneOf(get(o, 'appliesTo'), dot(p, 'appliesTo'), APPLIES_TO, add)
      : null;
    if (code !== null) {
      if (codes.has(code)) add(dot(p, 'code'), 'duplicate');
      else codes.set(code, appliesTo);
    }
    if (has(o, 'exemptionCode')) {
      const ex = text(get(o, 'exemptionCode'), dot(p, 'exemptionCode'), add);
      if (ex !== null && regime === 'eu_vat' && !EXEMPTION_CODES.includes(ex)) {
        add(dot(p, 'exemptionCode'), 'unknown_exemption');
      }
    } else if (regime === 'eu_vat' && category !== null && NEEDS_EXEMPTION.includes(category)) {
      add(dot(p, 'exemptionCode'), 'exemption_required');
    }
    if (has(o, 'exemptionText')) languageMap(get(o, 'exemptionText'), dot(p, 'exemptionText'), add);
    if (has(o, 'purchaseKind')) {
      vocab(get(o, 'purchaseKind'), dot(p, 'purchaseKind'), PURCHASE_KINDS, 'unknown_kind', add);
    }
    const rp = dot(p, 'rates');
    if (has(o, 'rates')) {
      if (engine === 'provider') {
        add(rp, 'provider_rates');
        return;
      }
      const rates = list(get(o, 'rates'), rp, add);
      if (!rates) return;
      if (rates.length === 0 && engine === 'pack') add(rp, 'missing_rates');
      walkRates(rates, rp, category !== null && !RATED.includes(category), add);
    } else if (engine === 'pack') {
      add(rp, 'missing_rates');
    }
  });
  return codes;
}

/** A dated rate list; `zeroOnly`: every rate must be zero (`rate_category`). */
function walkRates(rates: unknown[], path: string, zeroOnly: boolean, add: Add): void {
  let last: string | null = null;
  rates.forEach((r, j) => {
    const p = at(path, j);
    const o = object(r, p, add);
    if (!o) return;
    closed(o, p, ['validFrom', 'rate'], ['validFrom', 'rate'], add);
    if (has(o, 'validFrom')) {
      const from = day(get(o, 'validFrom'), dot(p, 'validFrom'), add);
      if (from !== null) {
        if (last !== null && from <= last) add(dot(p, 'validFrom'), 'rate_order');
        else last = from;
      }
    }
    if (has(o, 'rate')) {
      const rate = string(get(o, 'rate'), dot(p, 'rate'), add);
      if (rate === null) return;
      if (!isRateText(rate)) add(dot(p, 'rate'), 'rate');
      else if (zeroOnly && !isZeroRate(rate)) add(dot(p, 'rate'), 'rate_category');
    }
  });
}

function walkForeign(
  v: unknown,
  countryOk: (country: string) => boolean,
  layer: boolean,
  add: Add,
): void {
  const arr = list(v, 'tax.foreign', add, layer);
  if (!arr) return;
  const dup = repeats();
  arr.forEach((f, i) => {
    const p = at('tax.foreign', i);
    const o = object(f, p, add);
    if (!o) return;
    const members = ['country', 'rateClass', 'rates'];
    closed(o, p, members, members, add);
    let country: string | null = null;
    if (has(o, 'country')) {
      country = shaped(get(o, 'country'), dot(p, 'country'), COUNTRY, 'country', add);
      if (country !== null && !countryOk(country)) add(dot(p, 'country'), 'country');
    }
    let rateClass: string | null = null;
    if (has(o, 'rateClass')) {
      rateClass = vocab(
        get(o, 'rateClass'),
        dot(p, 'rateClass'),
        RATE_CLASSES,
        'unknown_rate_class',
        add,
      );
    }
    if (country !== null && rateClass !== null)
      dup(`${country} ${rateClass}`, dot(p, 'country'), add);
    if (has(o, 'rates')) {
      const rates = list(get(o, 'rates'), dot(p, 'rates'), add);
      if (!rates) return;
      if (rates.length === 0) add(dot(p, 'rates'), 'missing_rates');
      walkRates(rates, dot(p, 'rates'), false, add);
    }
  });
}

function walkExemptions(v: unknown, regime: string | null, add: Add): void {
  const arr = list(v, 'tax.exemptions', add);
  if (!arr) return;
  const dup = repeats();
  arr.forEach((e, i) => {
    const p = at('tax.exemptions', i);
    const o = object(e, p, add);
    if (!o) return;
    const members = ['id', 'exemptionCode', 'text', 'categories'];
    closed(o, p, members, members, add);
    if (has(o, 'id')) {
      const id = shaped(get(o, 'id'), dot(p, 'id'), SLUG, 'id_shape', add);
      if (id !== null) dup(id, dot(p, 'id'), add);
    }
    if (has(o, 'exemptionCode')) {
      const ex = text(get(o, 'exemptionCode'), dot(p, 'exemptionCode'), add);
      if (ex !== null && regime === 'eu_vat' && !EXEMPTION_CODES.includes(ex)) {
        add(dot(p, 'exemptionCode'), 'unknown_exemption');
      }
    }
    if (has(o, 'text')) languageMap(get(o, 'text'), dot(p, 'text'), add);
    if (has(o, 'categories')) {
      const cats = list(get(o, 'categories'), dot(p, 'categories'), add);
      if (cats) {
        cats.forEach((c, j) => {
          vocab(c, at(dot(p, 'categories'), j), TAX_CATEGORIES, 'unknown_category', add);
        });
      }
    }
  });
}

function walkTaxClasses(v: unknown, add: Add): ClassMap {
  const arr = list(v, 'tax.taxClasses', add);
  if (!arr) return null;
  const classes = new Map<string, string | null>();
  arr.forEach((t, i) => {
    const p = at('tax.taxClasses', i);
    const o = object(t, p, add);
    if (!o) return;
    closed(o, p, ['id', 'label', 'supply', 'providerTaxCode'], ['id', 'label', 'supply'], add);
    const id = has(o, 'id') ? shaped(get(o, 'id'), dot(p, 'id'), SLUG, 'id_shape', add) : null;
    if (has(o, 'label')) languageMap(get(o, 'label'), dot(p, 'label'), add);
    const supply = has(o, 'supply')
      ? oneOf(get(o, 'supply'), dot(p, 'supply'), SUPPLIES, add)
      : null;
    if (has(o, 'providerTaxCode')) text(get(o, 'providerTaxCode'), dot(p, 'providerTaxCode'), add);
    if (id !== null) {
      if (classes.has(id)) add(dot(p, 'id'), 'duplicate');
      else classes.set(id, supply);
    }
  });
  return classes;
}

function walkDefaults(v: unknown, codes: CodeMap, classes: ClassMap, add: Add): void {
  const o = object(v, 'tax.defaults', add);
  if (!o) return;
  closed(
    o,
    'tax.defaults',
    ['sales', 'purchases', 'taxClassGoods', 'taxClassServices'],
    ['sales'],
    add,
  );
  const codeRef = (key: string, direction: string): void => {
    if (!has(o, key)) return;
    const path = `tax.defaults.${key}`;
    const code = string(get(o, key), path, add);
    if (code === null || codes === null) return;
    if (!codes.has(code)) add(path, 'unknown_tax_code');
    else {
      const appliesTo = codes.get(code) ?? null;
      if (appliesTo !== null && appliesTo !== direction && appliesTo !== 'both') {
        add(path, 'unknown_tax_code');
      }
    }
  };
  const classRef = (key: string, supply: string): void => {
    if (!has(o, key)) return;
    const path = `tax.defaults.${key}`;
    const id = string(get(o, key), path, add);
    if (id === null || classes === null) return;
    if (!classes.has(id)) add(path, 'unknown_tax_code');
    else {
      const actual = classes.get(id) ?? null;
      if (actual !== null && actual !== supply) add(path, 'unknown_tax_code');
    }
  };
  codeRef('sales', 'sales');
  codeRef('purchases', 'purchases');
  classRef('taxClassGoods', 'goods');
  classRef('taxClassServices', 'services');
}

function walkRegions(v: unknown, regime: string | null, add: Add): Set<string> | null {
  const arr = list(v, 'tax.regions', add);
  if (!arr) return null;
  const codes = new Set<string>();
  arr.forEach((r, i) => {
    const p = at('tax.regions', i);
    const o = object(r, p, add);
    if (!o) return;
    const members = ['code', 'name', 'salesTax'];
    closed(o, p, members, members, add);
    if (has(o, 'code')) {
      const code = text(get(o, 'code'), dot(p, 'code'), add);
      if (code !== null) {
        if (regime === 'us_sales_tax' && !US_REGIONS.some((u) => u.code === code)) {
          add(dot(p, 'code'), 'unknown_region');
        }
        if (codes.has(code)) add(dot(p, 'code'), 'duplicate');
        else codes.add(code);
      }
    }
    if (has(o, 'name')) text(get(o, 'name'), dot(p, 'name'), add);
    if (has(o, 'salesTax')) boolean(get(o, 'salesTax'), dot(p, 'salesTax'), add);
  });
  return codes;
}

function walkNexus(v: unknown, regions: Set<string> | null, add: Add): void {
  const arr = list(v, 'tax.nexus', add);
  if (!arr) return;
  const last = new Map<string, string>();
  const members = [
    'region',
    'validFrom',
    'salesThreshold',
    'transactionThreshold',
    'combine',
    'period',
    'measure',
  ];
  arr.forEach((n, i) => {
    const p = at('tax.nexus', i);
    const o = object(n, p, add);
    if (!o) return;
    closed(o, p, members, members, add);
    let region: string | null = null;
    if (has(o, 'region')) {
      region = text(get(o, 'region'), dot(p, 'region'), add);
      if (region !== null && regions !== null && !regions.has(region)) {
        add(dot(p, 'region'), 'unknown_region');
      }
    }
    if (has(o, 'validFrom')) {
      const from = day(get(o, 'validFrom'), dot(p, 'validFrom'), add);
      if (from !== null && region !== null) {
        const before = last.get(region);
        if (before !== undefined && from <= before) add(dot(p, 'validFrom'), 'rate_order');
        else last.set(region, from);
      }
    }
    for (const key of ['salesThreshold', 'transactionThreshold']) {
      if (!has(o, key)) continue;
      const t = get(o, key);
      if (t !== null) count(t, dot(p, key), add);
    }
    if (has(o, 'combine')) oneOf(get(o, 'combine'), dot(p, 'combine'), COMBINES, add);
    if (has(o, 'period')) oneOf(get(o, 'period'), dot(p, 'period'), NEXUS_PERIODS, add);
    if (has(o, 'measure')) oneOf(get(o, 'measure'), dot(p, 'measure'), MEASURES, add);
  });
}

// ---------------------------------------------------------------------------------------------
// Chart

function kindFitsLine(kind: string | null, line: string | null, path: string, add: Add): void {
  if (kind === null || line === null) return;
  const kinds: readonly string[] = REPORT_LINE_KINDS[line as ReportLineKey];
  if (!kinds.includes(kind)) add(path, 'kind_report_line');
}

function walkChart(v: unknown, codes: CodeMap, add: Add): void {
  const o = object(v, 'chart', add);
  if (!o) return;
  closed(
    o,
    'chart',
    [
      'id',
      'name',
      'accounts',
      'roles',
      'taxAccounts',
      'reportLabels',
      'statementLayout',
      'classReportLines',
    ],
    ['id', 'name', 'accounts', 'roles', 'taxAccounts', 'statementLayout'],
    add,
  );
  if (has(o, 'id')) shaped(get(o, 'id'), 'chart.id', SLUG, 'id_shape', add);
  if (has(o, 'name')) languageMap(get(o, 'name'), 'chart.name', add);
  let accounts: Set<string> | null = null;
  if (has(o, 'accounts')) accounts = walkAccounts(get(o, 'accounts'), codes, add);
  if (has(o, 'roles')) {
    const roles = object(get(o, 'roles'), 'chart.roles', add);
    if (roles) {
      for (const key of Object.keys(roles)) {
        const p = dot('chart.roles', key);
        if (!includes(ACCOUNT_ROLE_KEYS, key)) add(p, 'unknown_role');
        const n = string(roles[key], p, add);
        if (n !== null && accounts !== null && !accounts.has(n)) add(p, 'unknown_account');
      }
      for (const key of ACCOUNT_ROLE_KEYS) {
        if (!has(roles, key)) add(dot('chart.roles', key), 'role_unmapped');
      }
    }
  }
  if (has(o, 'taxAccounts')) {
    const ta = object(get(o, 'taxAccounts'), 'chart.taxAccounts', add);
    if (ta) {
      for (const key of Object.keys(ta)) {
        const p = dot('chart.taxAccounts', key);
        if (codes !== null && !codes.has(key)) add(p, 'unknown_tax_code');
        const entry = object(ta[key], p, add);
        if (!entry) continue;
        closed(entry, p, TAX_ACCOUNT_MEMBERS, [], add);
        for (const member of TAX_ACCOUNT_MEMBERS) {
          if (!has(entry, member)) continue;
          const n = string(entry[member], dot(p, member), add);
          if (n !== null && accounts !== null && !accounts.has(n))
            add(dot(p, member), 'unknown_account');
        }
      }
    }
  }
  if (has(o, 'reportLabels')) {
    const labels = object(get(o, 'reportLabels'), 'chart.reportLabels', add);
    if (labels) {
      for (const key of Object.keys(labels)) {
        const p = dot('chart.reportLabels', key);
        if (!includes(REPORT_LINE_KEYS, key)) add(p, 'unknown_report_line');
        languageMap(labels[key], p, add);
      }
    }
  }
  if (has(o, 'statementLayout'))
    oneOf(get(o, 'statementLayout'), 'chart.statementLayout', LAYOUTS, add);
  if (has(o, 'classReportLines')) {
    const arr = list(get(o, 'classReportLines'), 'chart.classReportLines', add);
    if (arr) {
      arr.forEach((c, i) => {
        const p = at('chart.classReportLines', i);
        const line = object(c, p, add);
        if (!line) return;
        const members = ['prefix', 'kind', 'reportLine'];
        closed(line, p, members, members, add);
        if (has(line, 'prefix')) text(get(line, 'prefix'), dot(p, 'prefix'), add);
        const kind = has(line, 'kind')
          ? vocab(get(line, 'kind'), dot(p, 'kind'), ACCOUNT_KINDS, 'unknown_kind', add)
          : null;
        const rl = has(line, 'reportLine')
          ? vocab(
              get(line, 'reportLine'),
              dot(p, 'reportLine'),
              REPORT_LINE_KEYS,
              'unknown_report_line',
              add,
            )
          : null;
        kindFitsLine(kind, rl, dot(p, 'kind'), add);
      });
    }
  }
}

function walkAccounts(v: unknown, codes: CodeMap, add: Add): Set<string> | null {
  const arr = list(v, 'chart.accounts', add, true);
  if (!arr) return null;
  const numbers = new Set<string>();
  arr.forEach((a, i) => {
    const p = at('chart.accounts', i);
    const o = object(a, p, add);
    if (!o) return;
    closed(
      o,
      p,
      ['number', 'name', 'kind', 'reportLine', 'sruCode', 'taxCode'],
      ['number', 'name', 'kind', 'reportLine'],
      add,
    );
    if (has(o, 'number')) {
      const n = shaped(get(o, 'number'), dot(p, 'number'), ACCOUNT_NUMBER, 'id_shape', add);
      if (n !== null) {
        if (numbers.has(n)) add(dot(p, 'number'), 'duplicate');
        else numbers.add(n);
      }
    }
    if (has(o, 'name')) languageMap(get(o, 'name'), dot(p, 'name'), add);
    const kind = has(o, 'kind')
      ? vocab(get(o, 'kind'), dot(p, 'kind'), ACCOUNT_KINDS, 'unknown_kind', add)
      : null;
    const line = has(o, 'reportLine')
      ? vocab(
          get(o, 'reportLine'),
          dot(p, 'reportLine'),
          REPORT_LINE_KEYS,
          'unknown_report_line',
          add,
        )
      : null;
    kindFitsLine(kind, line, dot(p, 'kind'), add);
    if (has(o, 'sruCode')) text(get(o, 'sruCode'), dot(p, 'sruCode'), add);
    if (has(o, 'taxCode')) {
      const code = string(get(o, 'taxCode'), dot(p, 'taxCode'), add);
      if (code !== null && codes !== null && !codes.has(code))
        add(dot(p, 'taxCode'), 'unknown_tax_code');
    }
  });
  return numbers;
}

// ---------------------------------------------------------------------------------------------
// Reports

function walkReports(v: unknown, add: Add): void {
  const arr = list(v, 'reports', add);
  if (!arr) return;
  const dup = repeats();
  arr.forEach((r, i) => {
    const p = at('reports', i);
    const o = object(r, p, add);
    if (!o) return;
    if (has(o, 'id')) {
      const id = shaped(get(o, 'id'), dot(p, 'id'), SLUG, 'id_shape', add);
      if (id !== null) dup(id, dot(p, 'id'), add);
    } else {
      add(dot(p, 'id'), 'format');
    }
    let kind: string | null = null;
    if (has(o, 'kind'))
      kind = vocab(get(o, 'kind'), dot(p, 'kind'), REPORT_KINDS, 'unknown_kind', add);
    else add(dot(p, 'kind'), 'format');
    if (has(o, 'name')) languageMap(get(o, 'name'), dot(p, 'name'), add);
    else add(dot(p, 'name'), 'format');
    if (kind === null) return;
    const base = ['id', 'kind', 'name'];
    if (kind === 'tax_return') {
      const members = [...base, 'periods', 'rounding', 'boxes'];
      closed(o, p, members, members, add);
      if (has(o, 'periods')) walkPeriods(get(o, 'periods'), dot(p, 'periods'), add);
      if (has(o, 'rounding')) oneOf(get(o, 'rounding'), dot(p, 'rounding'), ROUNDINGS, add);
      if (has(o, 'boxes')) walkBoxes(get(o, 'boxes'), dot(p, 'boxes'), add);
    } else if (kind === 'ec_sales_list') {
      closed(o, p, base, base, add);
    } else if (kind === 'jurisdiction_summary') {
      const members = [...base, 'periods'];
      closed(o, p, members, members, add);
      if (has(o, 'periods')) walkPeriods(get(o, 'periods'), dot(p, 'periods'), add);
    } else {
      const members = [...base, 'form', 'thresholds', 'excludeMethods'];
      closed(o, p, members, members, add);
      if (has(o, 'form')) oneOf(get(o, 'form'), dot(p, 'form'), FORMS, add);
      if (has(o, 'thresholds')) walkThresholds(get(o, 'thresholds'), dot(p, 'thresholds'), add);
      if (has(o, 'excludeMethods')) {
        const methods = list(get(o, 'excludeMethods'), dot(p, 'excludeMethods'), add);
        if (methods)
          methods.forEach((m, j) => {
            oneOf(m, at(dot(p, 'excludeMethods'), j), PAY_METHODS, add);
          });
      }
    }
  });
}

function walkPeriods(v: unknown, path: string, add: Add): void {
  const arr = list(v, path, add, true);
  if (!arr) return;
  const dup = repeats();
  arr.forEach((x, i) => {
    const period = oneOf(x, at(path, i), REPORT_PERIODS, add);
    if (period !== null) dup(period, at(path, i), add);
  });
}

function walkThresholds(v: unknown, path: string, add: Add): void {
  const arr = list(v, path, add, true);
  if (!arr) return;
  let last: string | null = null;
  arr.forEach((t, i) => {
    const p = at(path, i);
    const o = object(t, p, add);
    if (!o) return;
    const members = ['validFrom', 'amount'];
    closed(o, p, members, members, add);
    if (has(o, 'validFrom')) {
      const from = day(get(o, 'validFrom'), dot(p, 'validFrom'), add);
      if (from !== null) {
        if (last !== null && from <= last) add(dot(p, 'validFrom'), 'rate_order');
        else last = from;
      }
    }
    if (has(o, 'amount')) count(get(o, 'amount'), dot(p, 'amount'), add);
  });
}

function walkBoxes(v: unknown, path: string, add: Add): void {
  const arr = list(v, path, add, true);
  if (!arr) return;
  // The names of the report's boxes first: a formula may name a later box.
  const names = new Set<string>();
  for (const b of arr) {
    if (!isRecord(b)) continue;
    const box = get(b, 'box');
    if (typeof box === 'string' && BOX.test(box)) names.add(box);
  }
  const dup = repeats();
  // Formula boxes: name -> (index, the boxes it names).
  const formulas = new Map<string, { index: number; refs: string[] }>();
  arr.forEach((b, i) => {
    const p = at(path, i);
    const o = object(b, p, add);
    if (!o) return;
    const isFormula = has(o, 'formula');
    if (isFormula) closed(o, p, ['box', 'label', 'formula'], ['box', 'label', 'formula'], add);
    else closed(o, p, ['box', 'label', 'sign', 'sum'], ['box', 'label', 'sign', 'sum'], add);
    let name: string | null = null;
    if (has(o, 'box')) {
      name = shaped(get(o, 'box'), dot(p, 'box'), BOX, 'id_shape', add);
      if (name !== null) dup(name, dot(p, 'box'), add);
    }
    if (has(o, 'label')) languageMap(get(o, 'label'), dot(p, 'label'), add);
    if (isFormula) {
      const refs = walkFormula(get(o, 'formula'), dot(p, 'formula'), names, add);
      if (name !== null && refs !== null && !formulas.has(name))
        formulas.set(name, { index: i, refs });
      return;
    }
    if (has(o, 'sign')) oneOf(get(o, 'sign'), dot(p, 'sign'), SIGNS, add);
    if (has(o, 'sum')) {
      const sum = list(get(o, 'sum'), dot(p, 'sum'), add, true);
      if (sum) {
        for (let j = 0; j < sum.length; j++) walkSelector(sum[j], at(dot(p, 'sum'), j), add);
      }
    }
  });
  for (const index of boxesOnCycles(formulas)) add(`${at(path, index)}.formula`, 'box_cycle');
}

/** The boxes a formula names, among the report's boxes; null when the formula is not walked. */
function walkFormula(v: unknown, path: string, names: Set<string>, add: Add): string[] | null {
  const o = object(v, path, add);
  if (!o) return null;
  closed(o, path, ['add', 'subtract'], ['add', 'subtract'], add);
  const refs: string[] = [];
  let named = 0;
  let complete = true;
  for (const side of ['add', 'subtract']) {
    if (!has(o, side)) {
      complete = false;
      continue;
    }
    const arr = list(get(o, side), dot(path, side), add);
    if (!arr) {
      complete = false;
      continue;
    }
    named += arr.length;
    arr.forEach((x, k) => {
      const p = at(dot(path, side), k);
      const box = string(x, p, add);
      if (box === null) return;
      if (!names.has(box)) add(p, 'unknown_box');
      else refs.push(box);
    });
  }
  if (complete && named === 0) add(path, 'format');
  return refs;
}

/** The indexes of the formula boxes on a cycle of formulas (Tarjan's strongly connected components). */
function boxesOnCycles(formulas: Map<string, { index: number; refs: string[] }>): number[] {
  const order = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const result: number[] = [];
  let counter = 0;
  const visit = (name: string): void => {
    order.set(name, counter);
    low.set(name, counter);
    counter++;
    stack.push(name);
    onStack.add(name);
    const refs = formulas.get(name)?.refs ?? [];
    for (const ref of refs) {
      if (!formulas.has(ref)) continue;
      if (!order.has(ref)) {
        visit(ref);
        low.set(name, Math.min(low.get(name) ?? 0, low.get(ref) ?? 0));
      } else if (onStack.has(ref)) {
        low.set(name, Math.min(low.get(name) ?? 0, order.get(ref) ?? 0));
      }
    }
    if (low.get(name) !== order.get(name)) return;
    const component: string[] = [];
    let top: string | undefined;
    do {
      top = stack.pop();
      if (top === undefined) break;
      onStack.delete(top);
      component.push(top);
    } while (top !== name);
    const selfLoop = component.length === 1 && refs.includes(name);
    if (component.length > 1 || selfLoop) {
      for (const member of component) {
        const f = formulas.get(member);
        if (f) result.push(f.index);
      }
    }
  };
  for (const name of formulas.keys()) if (!order.has(name)) visit(name);
  return result.sort((a, b) => a - b);
}

function walkSelector(v: unknown, path: string, add: Add): void {
  const o = object(v, path, add);
  if (!o) return;
  closed(o, path, ['role', 'categories', 'rateClasses', 'purchaseKinds'], ['role'], add);
  if (has(o, 'role')) vocab(get(o, 'role'), dot(path, 'role'), VAT_ROLES, 'unknown_role', add);
  const each = (key: string, values: readonly string[], code: PackIssueCode): void => {
    if (!has(o, key)) return;
    const arr = list(get(o, key), dot(path, key), add);
    if (arr)
      arr.forEach((x, i) => {
        vocab(x, at(dot(path, key), i), values, code, add);
      });
  };
  each('categories', TAX_CATEGORIES, 'unknown_category');
  each('rateClasses', RATE_CLASSES, 'unknown_rate_class');
  each('purchaseKinds', [...PURCHASE_KINDS, 'none'], 'unknown_kind');
}

// ---------------------------------------------------------------------------------------------
// Invoice, e-invoice

function walkInvoice(v: unknown, layer: boolean, add: Add): void {
  const o = object(v, 'invoice', add);
  if (!o) return;
  if (layer) closed(o, 'invoice', ['legalMentions'], ['legalMentions'], add);
  else {
    const members = ['numbering', 'legalMentions', 'requiredSellerFields', 'requiredBuyerFields'];
    closed(o, 'invoice', members, members, add);
  }
  if (!layer && has(o, 'numbering')) walkNumbering(get(o, 'numbering'), add);
  if (has(o, 'legalMentions')) {
    const arr = list(get(o, 'legalMentions'), 'invoice.legalMentions', add);
    if (arr) {
      const dup = repeats();
      arr.forEach((m, i) => {
        const p = at('invoice.legalMentions', i);
        const mention = object(m, p, add);
        if (!mention) return;
        const members = ['id', 'when', 'text'];
        closed(mention, p, members, members, add);
        if (has(mention, 'id')) {
          const id = shaped(get(mention, 'id'), dot(p, 'id'), SLUG, 'id_shape', add);
          if (id !== null) dup(id, dot(p, 'id'), add);
        }
        if (has(mention, 'when')) {
          for (const issue of conditionIssues(get(mention, 'when'), dot(p, 'when'))) {
            add(issue.path, issue.code);
          }
        }
        if (has(mention, 'text')) languageMap(get(mention, 'text'), dot(p, 'text'), add);
      });
    }
  }
  if (layer) return;
  if (has(o, 'requiredSellerFields')) {
    const arr = list(get(o, 'requiredSellerFields'), 'invoice.requiredSellerFields', add);
    if (arr) {
      const dup = repeats();
      arr.forEach((f, i) => {
        const p = at('invoice.requiredSellerFields', i);
        const field = oneOf(f, p, SELLER_FIELDS, add);
        if (field !== null) dup(field, p, add);
      });
    }
  }
  if (has(o, 'requiredBuyerFields')) {
    const arr = list(get(o, 'requiredBuyerFields'), 'invoice.requiredBuyerFields', add);
    if (arr) {
      arr.forEach((r, i) => {
        const p = at('invoice.requiredBuyerFields', i);
        const rule = object(r, p, add);
        if (!rule) return;
        closed(rule, p, ['when', 'fields'], ['when', 'fields'], add);
        if (has(rule, 'when')) {
          for (const issue of conditionIssues(get(rule, 'when'), dot(p, 'when')))
            add(issue.path, issue.code);
        }
        if (has(rule, 'fields')) {
          const fields = list(get(rule, 'fields'), dot(p, 'fields'), add);
          if (fields)
            fields.forEach((f, j) => {
              oneOf(f, at(dot(p, 'fields'), j), BUYER_FIELDS, add);
            });
        }
      });
    }
  }
}

function walkNumbering(v: unknown, add: Add): void {
  const path = 'invoice.numbering';
  const o = object(v, path, add);
  if (!o) return;
  const members = ['gapFree', 'perEntity', 'perFiscalYear', 'suggestedPattern', 'creditNotes'];
  closed(o, path, members, members, add);
  for (const key of ['gapFree', 'perEntity', 'perFiscalYear']) {
    if (has(o, key)) boolean(get(o, key), dot(path, key), add);
  }
  if (has(o, 'suggestedPattern')) {
    const pattern = string(get(o, 'suggestedPattern'), dot(path, 'suggestedPattern'), add);
    if (pattern !== null && !isNumberPattern(pattern))
      add(dot(path, 'suggestedPattern'), 'pattern');
  }
  if (has(o, 'creditNotes'))
    oneOf(get(o, 'creditNotes'), dot(path, 'creditNotes'), CREDIT_NOTES, add);
}

const PATTERN_TOKEN = /^\{(ENTITY|FY|FYY|YYYY|YY|MM|seq|seq:([1-9]|1[0-2]))\}/;
const PATTERN_LITERAL = /^[A-Za-z0-9 /_.-]/;

/** T07D's number pattern grammar (design part 7) with the tokens of `NUMBER_TOKENS`. */
function isNumberPattern(pattern: string): boolean {
  if (pattern.length < 1 || pattern.length > 60) return false;
  let rest = pattern;
  let seq = 0;
  let fiscal = false;
  let calendar = false;
  while (rest.length > 0) {
    const token = PATTERN_TOKEN.exec(rest);
    if (token !== null) {
      const name = token[1] ?? '';
      if (name.startsWith('seq')) seq++;
      else if (name === 'FY' || name === 'FYY') fiscal = true;
      else if (name === 'YYYY' || name === 'YY' || name === 'MM') calendar = true;
      rest = rest.slice(token[0].length);
      continue;
    }
    if (!PATTERN_LITERAL.test(rest)) return false;
    rest = rest.slice(1);
  }
  return seq === 1 && !(fiscal && calendar);
}

function walkEinvoice(v: unknown, add: Add): void {
  const o = object(v, 'einvoice', add);
  if (!o) return;
  closed(o, 'einvoice', ['formats', 'default'], ['formats', 'default'], add);
  const formats: string[] = [];
  let known = false;
  if (has(o, 'formats')) {
    const arr = list(get(o, 'formats'), 'einvoice.formats', add);
    if (arr) {
      known = true;
      const dup = repeats();
      arr.forEach((f, i) => {
        const p = at('einvoice.formats', i);
        const format = vocab(f, p, EINVOICE_FORMATS, 'unknown_format', add);
        if (format !== null) {
          dup(format, p, add);
          formats.push(format);
        }
      });
    }
  }
  if (has(o, 'default')) {
    const d = get(o, 'default');
    if (d === null) return;
    const s = string(d, 'einvoice.default', add);
    if (s === null) return;
    if (!includes(EINVOICE_FORMATS, s) || (known && !formats.includes(s))) {
      add('einvoice.default', 'unknown_format');
    }
  }
}
