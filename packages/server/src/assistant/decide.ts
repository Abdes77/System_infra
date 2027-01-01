// Whether the assistant may save without asking (docs/design/part-46.md D4, D6 and 4.1). Text in
// data must never add a change or alter one: one strict rule, and "ask" whenever it does not fit.
// Pure: it imports types only, asks no model and reads nothing. `run` is what allows
// `runAction(…, 'permit')`.
//
// `countDailyKey` (`../ai-limit.ts`) counts when it is asked. So a caller asks `decide` with
// `dayAllowed: true` first, counts only when that says `run`, and asks again with the answer.
import type { ActionClass, CoversOf, Permit } from './rules/types.ts';

export interface DecideInput {
  /** Of the action's row; an action without a row counts as `never`. */
  class: ActionClass;
  /** The staff's switch for all tenants (`assistantMode`). */
  mode: 'on' | 'ask_always' | 'read_only' | 'off';
  /** The tenant has the feature `assistant.autosave`. */
  autosave: boolean;
  /** The user's own switch; true is the default. */
  askBeforeSaving: boolean;
  /** The permit has an entry for this call, which is taken with it (`takeCovered`). */
  covered: boolean;
  /** Something reacts to the type and event of the save (`reactsTo`). */
  reacts: boolean;
  /** The unasked saves this turn already made. */
  savesInTurn: number;
  /** `countDailyKey(savesKey(tenantId, userId), SAVES_PER_DAY)`. */
  dayAllowed: boolean;
}

/** Unasked saves in one turn; the next one asks. */
export const SAVES_PER_TURN = 20;
/** Unasked saves of one user in one UTC day; the next one asks. */
export const SAVES_PER_DAY = 200;
/** The key of the daily counter of a user's unasked saves. */
export const savesKey = (tenantId: string, userId: string): string =>
  `assistant-saves:${tenantId}:${userId}`;

/**
 * What happens with an action the assistant wants to run. Each condition is compared with the one
 * value that lets it pass, so an input outside the types never says `run`.
 */
export function decide(input: DecideInput): 'run' | 'ask' | 'refuse' {
  const { class: cls, mode, savesInTurn } = input;
  if (mode !== 'on' && mode !== 'ask_always' && mode !== 'read_only') return 'refuse';
  if (cls === 'read') return 'run';
  if ((cls !== 'write' && cls !== 'always') || mode === 'read_only') return 'refuse';
  const unasked =
    cls === 'write' &&
    mode === 'on' &&
    input.autosave === true &&
    input.askBeforeSaving === false &&
    input.covered === true &&
    input.reacts === false &&
    Number.isInteger(savesInTurn) &&
    savesInTurn >= 0 &&
    savesInTurn < SAVES_PER_TURN &&
    input.dayAllowed === true;
  return unasked ? 'run' : 'ask';
}

/** A save of one record, as the assistant wants it. */
export interface PlannedChange {
  kind: 'create' | 'update';
  typeId: string;
  recordId?: string;
  values: { fieldId: string; value: unknown }[];
}

type Members = Record<string, unknown>;

/**
 * The members of a plain object, copied without running code of it; null for anything whose members
 * could be more or other than they look: another prototype, a getter, a hidden or symbol member, a
 * member `__proto__`.
 */
export function membersOf(value: unknown): Members | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) return null;
  const members: Members = Object.create(null);
  for (const key of Reflect.ownKeys(value)) {
    const own = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || key === '__proto__') return null;
    if (!own?.enumerable || !Object.hasOwn(own, 'value')) return null;
    members[key] = own.value;
  }
  return members;
}

/** The members of a plain list, under the same rule; null for a list with a gap too. */
function itemsOf(value: unknown): unknown[] | null {
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype) return null;
  // Its indexes and `length`, and nothing else.
  if (Reflect.ownKeys(value).length !== value.length + 1) return null;
  const items: unknown[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const own = Object.getOwnPropertyDescriptor(value, i);
    if (!own || !Object.hasOwn(own, 'value')) return null;
    items.push(own.value);
  }
  return items;
}

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '';

/** One text per comparable value, the same for equal values only; null when it cannot be compared. */
function formOfValue(value: unknown): string | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : null;
  const items = itemsOf(value);
  if (items) return items.every((item) => typeof item === 'string') ? JSON.stringify(items) : null;
  const { amount, currency, ...more } = membersOf(value) ?? {};
  const isMoney =
    typeof amount === 'number' &&
    Number.isFinite(amount) &&
    typeof currency === 'string' &&
    Object.keys(more).length === 0;
  return isMoney ? JSON.stringify({ amount, currency }) : null;
}

/**
 * One text per change, the same for equal changes only, whatever the order of the fields. Null when
 * it cannot be compared: a create that names a record, an update that names none, a field twice, a
 * member nobody knows.
 */
function formOfChange(change: Members): string | null {
  const { kind, typeId, recordId, values, ...more } = change;
  const names = kind === 'create' ? recordId === undefined : kind === 'update' && isId(recordId);
  const items = itemsOf(values);
  if (!names || !isId(typeId) || !items || Object.keys(more).length > 0) return null;
  const forms = new Map<string, string>();
  for (const item of items) {
    const { fieldId, value, ...rest } = membersOf(item) ?? {};
    const form = formOfValue(value);
    if (!isId(fieldId) || form === null || forms.has(fieldId)) return null;
    if (Object.keys(rest).length > 0) return null;
    forms.set(fieldId, form);
  }
  const fields = [...forms].sort(([a], [b]) => (a < b ? -1 : 1));
  return JSON.stringify([kind, typeId, recordId ?? null, fields]);
}

/**
 * The index of the first unused entry of the permit that is exactly this change: the same kind,
 * type and record, and the same fields with the same values in any order; null without one. It only
 * looks: whoever is going to save takes the entry with `takeCovered`.
 */
export function permitCovers(permit: Permit | null, change: PlannedChange): number | null {
  const wanted = formOfChange(membersOf(change) ?? {});
  const entries = itemsOf(membersOf(permit)?.changes);
  if (wanted === null || !entries) return null;
  const at = entries.findIndex((entry) => {
    const { used, ...given } = membersOf(entry) ?? {};
    return used === false && formOfChange(given) === wanted;
  });
  return at === -1 ? null : at;
}

/**
 * Whether the permit covers this call, and in the same step takes the entry: it is marked as used
 * in `permit` before anything is waited for, so two calls of one answer of the model that run side
 * by side never get the same one. The caller stores the permit with its turn before it saves; an
 * entry taken for a call that is asked after all stays used, and the change is asked again then.
 */
export function takeCovered(
  covers: CoversOf | undefined,
  permit: Permit | null,
  input: unknown,
): boolean {
  const at = covers?.(permit, input) ?? null;
  const entry = at === null ? undefined : permit?.changes[at];
  if (entry?.used !== false) return false;
  entry.used = true;
  return true;
}
