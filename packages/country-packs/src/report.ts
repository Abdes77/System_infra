// Tax-report arithmetic (design part 14, P5): a pack's tax return is data (`ReportDef` of kind
// `tax_return`), and `evaluateTaxReport` turns the ledger's tax figures into the boxes of that
// return. Pure: no input is changed, nothing is kept between calls.
import { currencyDigits, isCurrency } from '@erp/money';
import type { LanguageMap, RateClass, TaxCategory } from '@erp/tax';
import type { BoxDef, FigureSelector, ReportDef } from './format.ts';
import type { PurchaseKind, VatRole } from './vocabulary.ts';

/** One tax figure of the ledger: signed, debit positive, in minor units of the report's currency. */
export interface TaxFigure {
  taxCode: string;
  category: TaxCategory;
  rateClass: RateClass;
  purchaseKind: PurchaseKind | null;
  role: VatRole;
  amount: number;
}

/** One box of an evaluated return; `amount` is in minor units of the currency. */
export interface TaxReportLine {
  box: string;
  label: LanguageMap;
  amount: number;
}

type TaxReturnDef = Extract<ReportDef, { kind: 'tax_return' }>;
type SumBox = Extract<BoxDef, { sum: FigureSelector[] }>;
type FormulaBox = Extract<BoxDef, { formula: unknown }>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFormula(box: BoxDef): box is FormulaBox {
  return Object.hasOwn(box, 'formula');
}

function matches(selector: FigureSelector, figure: TaxFigure): boolean {
  if (selector.role !== figure.role) return false;
  if (selector.categories !== undefined && !selector.categories.includes(figure.category)) {
    return false;
  }
  if (selector.rateClasses !== undefined && !selector.rateClasses.includes(figure.rateClass)) {
    return false;
  }
  if (selector.purchaseKinds !== undefined) {
    const kind = figure.purchaseKind ?? 'none';
    if (!selector.purchaseKinds.includes(kind)) return false;
  }
  return true;
}

/** A list of texts; by index, so that a hole of a sparse list fails (`every` would skip it). */
function isStrings(value: unknown): value is string[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) if (typeof value[i] !== 'string') return false;
  return true;
}

/**
 * `TypeError` unless `box` has the shape of a `BoxDef`: a `box` name, a `label` object, and either a
 * `formula` of `add` and `subtract` lists of names, or `sign` `credit`/`debit` and a `sum` list of
 * selectors (a `role` text and, when present, `categories`, `rateClasses`, `purchaseKinds` lists of
 * texts). Without it a misspelt `sign` would answer the opposite sign, and a list written as a text
 * would match by substring (`'SZ'.includes('S')`).
 */
function checkBox(box: unknown, i: number): void {
  const bad = (what: string): never => {
    throw new TypeError(`boxes[${i}]: ${what}`);
  };
  if (!isObject(box)) bad('not an object');
  const b = box as Record<string, unknown>;
  if (typeof b.box !== 'string') bad('box is not a text');
  if (!isObject(b.label)) bad('label is not a language map');
  if (Object.hasOwn(b, 'formula')) {
    const f = b.formula;
    if (!isObject(f) || !isStrings(f.add) || !isStrings(f.subtract)) {
      bad('formula needs add and subtract lists of box names');
    }
    return;
  }
  if (b.sign !== 'credit' && b.sign !== 'debit') bad(`unknown sign ${String(b.sign)}`);
  if (!Array.isArray(b.sum)) bad('sum is not a list of selectors');
  for (const selector of b.sum as unknown[]) {
    if (!isObject(selector) || typeof selector.role !== 'string') bad('a selector needs a role');
    const sel = selector as Record<string, unknown>;
    for (const key of ['categories', 'rateClasses', 'purchaseKinds']) {
      if (sel[key] !== undefined && !isStrings(sel[key])) bad(`selector ${key} is not a list`);
    }
  }
}

/** Checked after every addition: a sum of safe integers is exact until it leaves the range. */
function safe(value: number, box: string): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`box ${box}: the amount leaves the safe integer range`);
  }
  // `-0` never leaves this module.
  return value === 0 ? 0 : value;
}

/**
 * Evaluates a tax return (design part 14, P5) on the ledger's tax figures.
 *
 * - `def` must be a `ReportDef` of kind `tax_return` with a known `rounding` and boxes of the
 *   `BoxDef` shape, `sign` `credit` or `debit` included (`TypeError` otherwise); `figures` an
 *   array of objects (`TypeError`); `currency` must pass `isCurrency`
 *   and every `amount` must be a safe integer (`RangeError` otherwise).
 * - A sum box adds every figure matched by at least one of its selectors, each figure once per
 *   box. A selector matches when `role` is equal and each list it has (`categories`,
 *   `rateClasses`, `purchaseKinds`, where a `null` purchase kind counts as `'none'`) contains the
 *   figure's value; an empty list matches no figure. `sign: 'credit'` negates the sum.
 * - `whole_units_toward_zero` truncates each sum box toward zero to a whole multiple of
 *   `10 ** currencyDigits(currency)`; the amount stays in minor units (SEK 1,000.50 = 100050
 *   answers 100000). `minor_units` does not round.
 * - A formula box adds `add` and subtracts `subtract` of the already rounded boxes, computed in
 *   dependency order (a formula may name a box defined after it).
 * - Formulas are trusted (the validator refuses unknown boxes, repeated boxes and cycles); a
 *   cycle, a formula naming an unknown box, a repeated box name or a box total outside the safe
 *   integer range still throws `RangeError`, never loops and never answers a wrong amount.
 *
 * Answers one line per box in definition order, `label` a copy of the defined one, never `-0`.
 */
export function evaluateTaxReport(
  def: ReportDef,
  figures: readonly TaxFigure[],
  currency: string,
): TaxReportLine[] {
  if (!isObject(def) || def.kind !== 'tax_return' || !Array.isArray(def.boxes)) {
    throw new TypeError('evaluateTaxReport needs a report definition of kind tax_return');
  }
  // An unknown rounding would otherwise answer unrounded amounts without a word.
  if (def.rounding !== 'whole_units_toward_zero' && def.rounding !== 'minor_units') {
    throw new TypeError(`unknown rounding of a tax return: ${String(def.rounding)}`);
  }
  // By index, so that a hole of a sparse list is checked too (`forEach` would skip it).
  for (let i = 0; i < def.boxes.length; i++) checkBox(def.boxes[i], i);
  if (!Array.isArray(figures)) throw new TypeError('evaluateTaxReport needs an array of figures');
  if (typeof currency !== 'string' || !isCurrency(currency)) {
    throw new RangeError(`not a currency code: ${String(currency)}`);
  }
  for (const [i, figure] of figures.entries()) {
    if (!isObject(figure)) throw new TypeError(`figures[${i}] is not an object`);
    if (!Number.isSafeInteger(figure.amount)) {
      throw new RangeError(`figures[${i}].amount is not a safe integer`);
    }
  }
  const ret = def as TaxReturnDef;
  const unit = ret.rounding === 'whole_units_toward_zero' ? 10 ** currencyDigits(currency) : 1;

  const byName = new Map<string, BoxDef>();
  for (const box of ret.boxes) {
    if (byName.has(box.box)) throw new RangeError(`box ${box.box} is defined twice`);
    byName.set(box.box, box);
  }

  const amounts = new Map<string, number>();
  const sumOf = (box: SumBox): number => {
    let total = 0;
    for (const figure of figures) {
      if (box.sum.some((selector) => matches(selector, figure))) {
        total = safe(total + figure.amount, box.box);
      }
    }
    if (box.sign === 'credit') total = -total;
    // `%` keeps the sign of the dividend, so this truncates toward zero, exactly.
    return safe(total - (total % unit), box.box);
  };

  const computing = new Set<string>();
  const amountOf = (name: string): number => {
    const known = amounts.get(name);
    if (known !== undefined) return known;
    const box = byName.get(name);
    if (box === undefined) throw new RangeError(`a formula names the unknown box ${name}`);
    if (computing.has(name)) throw new RangeError(`box ${name} is on a cycle of formulas`);
    computing.add(name);
    let amount: number;
    if (isFormula(box)) {
      let total = 0;
      for (const other of box.formula.add) total = safe(total + amountOf(other), name);
      for (const other of box.formula.subtract) total = safe(total - amountOf(other), name);
      amount = total;
    } else {
      amount = sumOf(box);
    }
    computing.delete(name);
    amounts.set(name, amount);
    return amount;
  };

  return ret.boxes.map((box) => ({
    box: box.box,
    label: { ...box.label },
    amount: amountOf(box.box),
  }));
}
