// The limits of the code and of the staff (design 5.5): may this act happen? Every doubt refuses. The one thing
// let through on purpose: with `'skip'` (the version in use) a staff limit without a value does not stop it.
import type { Facts, FactValue, LimitAnswer, LimitSpec, StaffLimits } from './contract.ts';

export type StaffSpec = LimitSpec & { value: Extract<LimitSpec['value'], { staff: true }> };
type Refusal = Extract<LimitAnswer, { ok: false }>;

const isText = (value: unknown): value is string => typeof value === 'string';

// `Array.from` shows the holes of a list, which `every` would pass over.
const isTexts = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && Array.from(value).every(isText);

const isCurrency = (value: unknown): value is string => isText(value) && value !== '';

const own = <T>(values: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(values, name) ? values[name] : undefined;

export const isOfType = (type: StaffSpec['value']['type'], value: unknown): boolean => {
  if (type === 'number') return Number.isSafeInteger(value);
  if (type === 'switch') return typeof value === 'boolean';
  return type === 'list' && isTexts(value);
};

/**
 * The key and the value of a staff limit; `checkFacts`, `missingCodes` and `valueFaults` ask here. No `value`: the
 * staff set none, or (`wrong`) one of another type. A limit per currency without a currency has no value.
 */
export function staffLimit(
  spec: StaffSpec,
  values: Readonly<Record<string, FactValue>>,
  currency: unknown,
): { key: string; value?: FactValue; wrong?: true } {
  const perCurrency = spec.value.per === 'currency';
  if (perCurrency && !isCurrency(currency)) return { key: spec.code };
  const key = perCurrency ? `${spec.code}:${currency}` : spec.code;
  if (!Object.hasOwn(values, key)) return { key };
  const value = values[key];
  return value !== undefined && isOfType(spec.value.type, value)
    ? { key, value }
    : { key, wrong: true };
}

/** Whether `op` can take this fact. */
function canTake(op: LimitSpec['op'], fact: unknown): fact is FactValue {
  switch (op) {
    case 'is':
      return isText(fact) || typeof fact === 'boolean' || Number.isSafeInteger(fact);
    case 'in':
    case 'none_of':
      return isText(fact) || isTexts(fact);
    case 'all_of':
      return isTexts(fact);
    case 'below':
    case 'at_least':
    case 'at_most':
      return Number.isSafeInteger(fact);
    default:
      return false;
  }
}

/**
 * Whether the fact is of the type of a staff limit. A limit with a list is about one text or several; under `is`,
 * which compares the whole, one text is no list.
 */
const isAbout = (type: StaffSpec['value']['type'], op: LimitSpec['op'], fact: FactValue): boolean =>
  isOfType(type, fact) || (type === 'list' && op !== 'is' && isText(fact));

/** What must hold. A limit value that does not fit the `op` holds for nothing. */
function holds(op: LimitSpec['op'], fact: FactValue, value: FactValue): boolean {
  if (op === 'is') return fact === value;
  if (op === 'in' || op === 'none_of' || op === 'all_of') {
    if (!isTexts(value)) return false;
    const members: readonly unknown[] = Array.isArray(fact) ? fact : [fact];
    const listed: readonly unknown[] = value;
    if (op === 'all_of') return listed.every((member) => members.includes(member));
    return members.every((member) => listed.includes(member) === (op === 'in'));
  }
  if (typeof fact !== 'number' || typeof value !== 'number' || !Number.isSafeInteger(value)) {
    return false;
  }
  if (op === 'below') return fact < value;
  if (op === 'at_least') return fact >= value;
  return op === 'at_most' && fact <= value;
}

/** Why one limit refuses the act, or null. The facts are looked at before the value of the staff. */
function refusalBy(
  spec: LimitSpec,
  values: Readonly<Record<string, FactValue>>,
  facts: Facts,
  missing: 'skip' | { waived: readonly string[] },
): Refusal | null {
  const refuse = (kind: Refusal['kind'], code = spec.code): Refusal => ({ ok: false, code, kind });
  const fact = own(facts, spec.fact);
  if (!canTake(spec.op, fact)) return refuse('fact_missing');
  if ('fixed' in spec.value) {
    return holds(spec.op, fact, spec.value.fixed) ? null : refuse(spec.kind);
  }
  if (!isAbout(spec.value.type, spec.op, fact)) return refuse('fact_missing');
  const currency = own(facts, 'currency');
  if (spec.value.per === 'currency' && !isCurrency(currency)) return refuse('fact_missing');
  const { key, value, wrong } = staffLimit(spec as StaffSpec, values, currency);
  if (value !== undefined) return holds(spec.op, fact, value) ? null : refuse(spec.kind, key);
  if (missing === 'skip') return null;
  const waived = !wrong && Array.isArray(missing.waived) && missing.waived.includes(key);
  return waived ? null : refuse('limit_missing', key);
}

/** The sorts of refusal, the one that is answered first at the front. */
const rank = ({ kind }: Refusal): number =>
  ['never', 'most', 'fact_missing', 'limit_missing'].indexOf(kind);

/**
 * May `act` with these facts happen? `missing`: what a staff limit without a value does; `'skip'` for the version
 * in use, else only the `waived` keys are let through. An act that no limit names is refused.
 */
export function checkFacts(
  specs: readonly LimitSpec[],
  limits: StaffLimits,
  act: string,
  facts: Facts,
  missing: 'skip' | { waived: readonly string[] },
): LimitAnswer {
  const named = specs.filter((spec) => spec.act === act);
  if (named.length === 0) return { ok: false, code: 'unknown_act', kind: 'fact_missing' };
  const refusals = named.flatMap((spec) => refusalBy(spec, limits.values, facts, missing) ?? []);
  // The sort is stable: within one sort the order of the specs stays.
  return refusals.sort((x, y) => rank(x) - rank(y))[0] ?? { ok: true };
}

/** The keys of the staff limits without a usable value, in the order of the specs, each once. */
export function missingCodes(
  specs: readonly LimitSpec[],
  values: Readonly<Record<string, FactValue>>,
  currencies: readonly string[],
): string[] {
  const missing = specs.flatMap((spec) => {
    if ('fixed' in spec.value) return [];
    const perCurrency = spec.value.per === 'currency';
    const asked = perCurrency && currencies.length > 0 ? currencies : [undefined];
    return asked
      .map((currency) => staffLimit(spec as StaffSpec, values, currency))
      .filter(({ value }) => value === undefined)
      .map(({ key }) => key);
  });
  return [...new Set(missing)];
}

/** Whether the list of the staff is complete: confirmed, also without any staff limit, and nothing missing. */
export function limitsComplete(
  specs: readonly LimitSpec[],
  values: Readonly<Record<string, FactValue>>,
  currencies: readonly string[],
  confirmed: boolean,
): boolean {
  return confirmed === true && missingCodes(specs, values, currencies).length === 0;
}
