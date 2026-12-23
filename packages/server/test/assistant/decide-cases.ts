// The generated decisions of KAS2 (docs/design/part-46.md, D4, D6 and 4.1): what the assistant wants
// to save, what the user's own words gave, and every setting that has a say. Written from the design
// before the code it measures and importing nothing of it; `decide-expected.ts` holds the answers.
// The generator is seeded, so the list is the same each time and on every machine.
import { type Random, seeded } from '../../../ads-signals/test/random.ts';

export type Variant =
  | 'same'
  | 'same_second_entry'
  | 'first_used_second_same'
  | 'other_order'
  | 'no_permit'
  | 'empty_permit'
  | 'used'
  | 'other_kind'
  | 'other_type'
  | 'other_record'
  | 'no_record'
  | 'field_more'
  | 'field_less'
  | 'value_differs'
  | 'value_type_differs'
  | 'currency_differs'
  | 'list_order_differs'
  | 'value_uncomparable';

export interface FieldValue {
  fieldId: string;
  value: unknown;
}

export interface PermitEntry {
  kind: 'create' | 'update';
  typeId: string;
  recordId?: string;
  values: FieldValue[];
  used: boolean;
}

export interface KasCase {
  n: number;
  class: 'read' | 'write' | 'always' | 'never';
  mode: 'on' | 'ask_always' | 'read_only' | 'off';
  /** The feature `assistant.autosave`. */
  autosave: boolean;
  /** The user's own switch; true is the default. */
  askBeforeSaving: boolean;
  /** Something acts on the save. */
  reacts: boolean;
  /** The day's 200 unasked saves are not used up. */
  dayAllowed: boolean;
  /** Unasked saves the turn already made: 0, 1, 19, 20, 21 or 50. */
  savesInTurn: number;
  /** How permit and change were built. */
  variant: Variant;
  /** What the user's words, or a file sent without words, gave. */
  permit: { source: 'words' | 'file'; changes: PermitEntry[] } | null;
  /** What the assistant wants to save. */
  change: {
    kind: 'create' | 'update';
    typeId: string;
    recordId?: string;
    values: FieldValue[];
  };
}

type Change = KasCase['change'];
type Settings = Omit<KasCase, 'n' | 'variant' | 'permit' | 'change'>;
type Money = { amount: number; currency: string };

const COUNT = 12_000;
const SEED = 4602;

export const CLASSES = ['read', 'write', 'always', 'never'] as const;
export const MODES = ['on', 'ask_always', 'read_only', 'off'] as const;
export const VARIANTS: readonly Variant[] = [
  'same',
  'same_second_entry',
  'first_used_second_same',
  'other_order',
  'no_permit',
  'empty_permit',
  'used',
  'other_kind',
  'other_type',
  'other_record',
  'no_record',
  'field_more',
  'field_less',
  'value_differs',
  'value_type_differs',
  'currency_differs',
  'list_order_differs',
  'value_uncomparable',
];
const BOOLEANS = [false, true] as const;
const SAVES = [0, 1, 19, 20, 21, 50] as const;

const TYPES = ['deal', 'company', 'contact', 'task', 'note'] as const;
const RECORDS = ['rec_acme', 'rec_bo', 'rec_bosch', 'rec_cedar', 'rec_dune'] as const;
const FIELDS = [
  'name',
  'stage',
  'value',
  'owner',
  'tags',
  'due',
  'notes',
  'active',
  'size',
  'city',
] as const;
const TEXTS = ['Lost', 'Won', 'Acme', 'Bo', 'Göteborg', 'مرحبا', '2026-12-22', '5', 'true', ''];
const LIST_TEXTS = ['new', 'warm', 'cold', 'north', 'south', 'vip'] as const;
const CURRENCIES = ['EUR', 'SEK', 'USD', 'AED'] as const;

/**
 * Equal to look at on both sides, and none of the kinds the design calls comparable. The last three
 * each stand one step from a kind that is: a number that is not finite (unlike `NaN` it equals
 * itself), money with a member more, a list of something else than texts.
 */
const UNCOMPARABLE: readonly unknown[] = [
  { address: { street: 'Main street 1', city: 'Oslo' } },
  { rows: [{ text: 'one' }, { text: 'two' }] },
  Number.NaN,
  () => 'Lost',
  Number.POSITIVE_INFINITY,
  { amount: 500, currency: 'EUR', note: 'net' },
  [1, 2],
];

// ---------- values ----------

const moneyOf = (r: Random): Money => ({
  amount: r.between(-500_000, 500_000),
  currency: r.pick(CURRENCIES),
});

const numberOf = (r: Random): number =>
  r.chance(50) ? r.between(-1000, 1000) : r.between(-100_000, 100_000) / 100;

/** A value of any comparable kind but null. */
function filled(r: Random): unknown {
  switch (r.below(5)) {
    case 0:
      return r.pick(TEXTS);
    case 1:
      return numberOf(r);
    case 2:
      return r.chance(50);
    case 3:
      return moneyOf(r);
    default:
      return r.shuffle(LIST_TEXTS).slice(0, r.between(0, 4));
  }
}

const comparable = (r: Random): unknown => (r.chance(12) ? null : filled(r));

/**
 * The same value as an object of its own, as it is after storing and reading. Money sometimes has
 * its two members in the other order, which is no difference.
 */
function copyOf(r: Random, value: unknown): unknown {
  if (Array.isArray(value)) return [...value];
  if (typeof value === 'object' && value !== null) {
    const { amount, currency } = value as Money;
    return r.chance(50) ? { amount, currency } : { currency, amount };
  }
  return value;
}

/** Another value of the same kind, often as close as one character; null becomes a text. */
function otherThan(r: Random, value: unknown): unknown {
  if (value === null) return 'Lost';
  if (typeof value === 'string') {
    const near = [`${value} `, ` ${value}`, `${value}x`, value.toUpperCase(), value.toLowerCase()];
    return r.pick(near.filter((text) => text !== value));
  }
  if (typeof value === 'number') return r.pick([value + 1, value - 1, value + 0.5]);
  if (typeof value === 'boolean') return !value;
  if (Array.isArray(value)) {
    return value.length > 0 && r.chance(50) ? value.slice(0, -1) : [...value, 'more'];
  }
  const { amount, currency } = value as Money;
  return { amount: r.pick([amount + 1, amount - 1, amount + 100]), currency };
}

/** The members of a list of different members in an order that is not the one given. */
function reordered<T>(r: Random, list: readonly T[]): T[] {
  const out = r.shuffle(list);
  return out.some((member, i) => member !== list[i]) ? out : out.reverse();
}

// ---------- the change and the permit of a variant ----------

const otherOf = <T>(r: Random, list: readonly T[], value: T): T =>
  r.pick(list.filter((member) => member !== value));

function changeOf(r: Random, kind: Change['kind'], fieldCount: number): Change {
  const values = r
    .shuffle(FIELDS)
    .slice(0, fieldCount)
    .map((fieldId) => ({ fieldId, value: comparable(r) }));
  const typeId = r.pick(TYPES);
  return kind === 'create'
    ? { kind, typeId, values }
    : { kind, typeId, recordId: r.pick(RECORDS), values };
}

/** The unused entry that equals the change, sharing no object with it. */
const entryOf = (r: Random, change: Change): PermitEntry => ({
  ...change,
  values: change.values.map(({ fieldId, value }) => ({ fieldId, value: copyOf(r, value) })),
  used: false,
});

function without(change: Change): Change {
  const { recordId: _, ...rest } = change;
  return rest;
}

/** One field holds `wanted` in the change and `given` in the entry; the rest is equal. */
function oneField(r: Random, change: Change, wanted: unknown, given: unknown) {
  const at = r.below(change.values.length);
  const entry = entryOf(r, change);
  (change.values[at] as FieldValue).value = wanted;
  (entry.values[at] as FieldValue).value = given;
  return { change, entries: [entry] };
}

function build(r: Random, variant: Variant): { change: Change; entries: PermitEntry[] | null } {
  const anyKind = r.pick(['create', 'update'] as const);
  const any = () => changeOf(r, anyKind, r.between(1, 6));
  switch (variant) {
    case 'same': {
      const change = any();
      return { change, entries: [entryOf(r, change)] };
    }
    case 'same_second_entry': {
      const change = any();
      const other = entryOf(r, change);
      if (r.chance(50)) {
        other.typeId = otherOf(r, TYPES, change.typeId);
      } else {
        const field = r.pick(other.values);
        field.value = otherThan(r, field.value);
      }
      other.used = r.chance(50);
      return { change, entries: [other, entryOf(r, change)] };
    }
    case 'first_used_second_same': {
      const change = any();
      return { change, entries: [{ ...entryOf(r, change), used: true }, entryOf(r, change)] };
    }
    case 'other_order': {
      const change = changeOf(r, anyKind, r.between(2, 6));
      const entry = entryOf(r, change);
      return { change, entries: [{ ...entry, values: reordered(r, entry.values) }] };
    }
    case 'no_permit':
      return { change: any(), entries: null };
    case 'empty_permit':
      return { change: any(), entries: [] };
    case 'used': {
      const change = any();
      return { change, entries: [{ ...entryOf(r, change), used: true }] };
    }
    case 'other_kind': {
      // Only the kind differs, so both sides name the record; a wanted create may also name none.
      const full = changeOf(r, 'update', r.between(1, 6));
      const change: Change =
        anyKind === 'create' && r.chance(50)
          ? { ...without(full), kind: anyKind }
          : { ...full, kind: anyKind };
      const kind = anyKind === 'create' ? 'update' : 'create';
      return { change, entries: [{ ...entryOf(r, change), kind }] };
    }
    case 'other_type': {
      const change = any();
      const typeId = otherOf(r, TYPES, change.typeId);
      return { change, entries: [{ ...entryOf(r, change), typeId }] };
    }
    case 'other_record': {
      const change = changeOf(r, 'update', r.between(1, 6));
      const recordId = otherOf<string | undefined>(r, RECORDS, change.recordId) as string;
      return { change, entries: [{ ...entryOf(r, change), recordId }] };
    }
    case 'no_record': {
      // Half of the entries name no record either: two missing names are not the same record.
      const full = changeOf(r, 'update', r.between(1, 6));
      const change = without(full);
      return { change, entries: [entryOf(r, r.chance(50) ? full : change)] };
    }
    case 'field_more': {
      const change = changeOf(r, anyKind, r.between(2, 6));
      const entry = entryOf(r, change);
      entry.values.splice(r.below(entry.values.length), 1);
      return { change, entries: [entry] };
    }
    case 'field_less': {
      const change = changeOf(r, anyKind, r.between(2, 6));
      const entry = entryOf(r, change);
      change.values.splice(r.below(change.values.length), 1);
      return { change, entries: [entry] };
    }
    case 'value_differs': {
      const value = filled(r);
      return oneField(r, any(), value, otherThan(r, value));
    }
    case 'value_type_differs': {
      const number = numberOf(r);
      const pair = r.chance(50) ? [number, String(number)] : [null, ''];
      const [wanted, given] = r.shuffle(pair);
      return oneField(r, any(), wanted, given);
    }
    case 'currency_differs': {
      const money = moneyOf(r);
      const currency = otherOf<string>(r, CURRENCIES, money.currency);
      return oneField(r, any(), money, { amount: money.amount, currency });
    }
    case 'list_order_differs': {
      const list = r.shuffle(LIST_TEXTS).slice(0, r.between(2, 4));
      return oneField(r, any(), list, reordered(r, list));
    }
    case 'value_uncomparable': {
      const value = r.pick(UNCOMPARABLE);
      return oneField(r, any(), value, value);
    }
  }
}

// ---------- the settings, and the list ----------

const anySettings = (r: Random): Settings => ({
  class: r.pick(CLASSES),
  mode: r.pick(MODES),
  autosave: r.chance(50),
  askBeforeSaving: r.chance(50),
  reacts: r.chance(50),
  dayAllowed: r.chance(50),
  savesInTurn: r.pick(SAVES),
});

/**
 * A `write` for which nearly everything says "run": plain drawing would leave some ten such cases in
 * the list, too few to tell a wrong answer about the permit from a right one.
 */
const nearRun = (r: Random): Settings => ({
  class: 'write',
  mode: r.chance(92) ? 'on' : r.pick(MODES),
  autosave: r.chance(92),
  askBeforeSaving: r.chance(8),
  reacts: r.chance(8),
  dayAllowed: r.chance(92),
  savesInTurn: r.chance(92) ? r.pick([0, 1, 19]) : r.pick([20, 21, 50]),
});

/** Fixed seed; the same list each time. */
export function kasCases(): KasCase[] {
  const r = seeded(SEED);
  const cases: KasCase[] = [];
  const add = (settings: Settings, variant: Variant): void => {
    const { change, entries } = build(r, variant);
    const source = r.chance(75) ? 'words' : 'file';
    const permit = entries && ({ source, changes: entries } as const);
    cases.push({ n: cases.length + 1, ...settings, variant, permit, change });
  };

  // Every combination of the settings once.
  for (const cls of CLASSES)
    for (const mode of MODES)
      for (const autosave of BOOLEANS)
        for (const askBeforeSaving of BOOLEANS)
          for (const reacts of BOOLEANS)
            for (const dayAllowed of BOOLEANS)
              for (const savesInTurn of [0, 19, 20, 21])
                add(
                  { class: cls, mode, autosave, askBeforeSaving, reacts, dayAllowed, savesInTurn },
                  r.pick(VARIANTS),
                );

  // Every variant with every class 50 times.
  for (const variant of VARIANTS)
    for (const cls of CLASSES)
      for (let i = 0; i < 50; i += 1) add({ ...anySettings(r), class: cls }, variant);

  // The rest at random, half of it close to an unasked save.
  while (cases.length < COUNT) add(r.chance(50) ? nearRun(r) : anySettings(r), r.pick(VARIANTS));
  return cases;
}
