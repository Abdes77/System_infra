// Fields and options of a set-up: which type a wished field gets, which existing field can hold its
// values, and which options are missing. Pure (docs/design/part-40-settings.md P6, P7).
import type { FieldBody, FieldOption } from '@erp/config';
import type { FieldTypeKey } from '@erp/records/model';
import { itemLabel, labelKey } from './names.ts';
import type { SetupNote, WishField, WishOption } from './types.ts';

/** The most options of one field (P7). */
export const OPTIONS_MAX = 200;

/** One option for all wished options with the same label. */
export interface WantedOption extends WishOption {
  /** The keys of all of them, `key` first: a row may hold any. */
  keys: string[];
}

/** What a wished field becomes when it is created, and what an existing one is compared with. */
export interface WantedField {
  /** The record type the field belongs to. */
  typeId: string;
  type: FieldTypeKey;
  targetTypeId?: string;
  /** Of a `choice` or `multiChoice`; empty for every other type. */
  options: WantedOption[];
  notes: SetupNote[];
}

/**
 * The options of a wish in their order (`order`, then position), with clean labels. A repeated key
 * is ignored, and options with equal labels are one. A list that went through once stays as it is.
 * It is open while one of them is: an id that is also the name of another option is still no name.
 */
export function wantedOptions(options: readonly (WishOption | WantedOption)[]): WantedOption[] {
  const seen = new Set<string>();
  const byLabel = new Map<string, WantedOption>();
  let n = 0;
  // The sort is stable, so equal places keep their position.
  for (const o of [...options].sort((a, b) => a.order - b.order || 0)) {
    const keys = ('keys' in o ? o.keys : [o.key]).filter((k) => !seen.has(k));
    if (keys.length === 0) continue;
    for (const key of keys) seen.add(key);
    const label = itemLabel(o.label, o.key, ++n);
    const same = byLabel.get(labelKey(label));
    if (same) {
      same.keys.push(...keys);
      if (same.outcome === undefined && o.outcome !== undefined) same.outcome = o.outcome;
      if (o.open) same.open = true;
    } else {
      byLabel.set(labelKey(label), { ...o, label, keys });
    }
  }
  return [...byLabel.values()];
}

/**
 * The type, target and options of a wished field. `ownerId` and `target` are the ids of the record
 * types its `owner` and `target` name, found by the caller; `target` is absent when there is none.
 */
export function wantedField(
  wish: WishField,
  ownerId: string,
  target: string | undefined,
): WantedField {
  const as = (type: FieldTypeKey, more: Partial<WantedField> = {}): WantedField => ({
    typeId: ownerId,
    type,
    options: [],
    notes: [],
    ...more,
  });
  switch (wish.type) {
    case 'other':
    // The value of another system names no unit and no company of this workspace.
    case 'orgUnit':
    case 'legalEntity':
      return as('text', { notes: ['became_text'] });
    case 'reference':
    case 'multiReference':
      return target === undefined
        ? as('text', { notes: ['became_text'] })
        : as(wish.type, { targetTypeId: target });
    case 'choice':
    case 'multiChoice': {
      const options = wantedOptions(wish.options ?? []);
      if (options.length > OPTIONS_MAX) {
        return as('text', { notes: ['too_many_options', 'became_text'] });
      }
      return options.length === 0
        ? as('text', { notes: ['became_text'] })
        : as(wish.type, { options });
    }
    default:
      return as(wish.type);
  }
}

/**
 * The wider types that hold every value of a type, by the limits of `normalizeValue`. Not `url` in
 * `text`: 2,000 characters against 500.
 */
const WIDER: Partial<Record<FieldTypeKey, FieldTypeKey>> = {
  email: 'text',
  phone: 'text',
  text: 'longText',
  url: 'longText',
};

/** The wider type a wished type also fits, if there is one. */
export function widerType(type: FieldTypeKey): FieldTypeKey | undefined {
  return WIDER[type];
}

/** Existing options by `labelKey`, in every language; the first option with a label has it. */
function byLabelKey(existing: readonly FieldOption[]): Map<string, string> {
  const ids = new Map<string, string>();
  for (const o of existing) {
    for (const label of Object.values(o.label)) {
      const key = labelKey(label);
      if (!ids.has(key)) ids.set(key, o.id);
    }
  }
  return ids;
}

/**
 * How many more options a field takes. One that stands in a column of a table takes none: the table may
 * hold the values of the template alone, and then refuses every record with another one (records.md §2.2).
 */
export const roomIn = ({ column, options = [] }: Pick<FieldBody, 'column' | 'options'>): number =>
  column === undefined ? OPTIONS_MAX - options.length : 0;

/** The options of one field as `fitsField` counts them; a caller may count more ones in. */
export interface OptionLabels {
  /** How many more the field takes; below 0 when it has more than a field may have. */
  room: number;
  /** The `labelKey` of every label. */
  labels: Set<string>;
}

export function optionLabels(field: Pick<FieldBody, 'column' | 'options'>): OptionLabels {
  return { room: roomIn(field), labels: new Set(byLabelKey(field.options ?? []).keys()) };
}

/** The `labelKey` of wished options, kept: many fields of one name are each asked for room. */
const wishedKeys = new WeakMap<WantedOption, string>();

function wishedKey(option: WantedOption): string {
  let key = wishedKeys.get(option);
  if (key === undefined) {
    key = labelKey(option.label);
    wishedKeys.set(option, key);
  }
  return key;
}

/**
 * Whether a field with the options `have` can take the wished ones: it has them all, or there is room
 * for those it lacks.
 */
export function hasRoom(wished: readonly WantedOption[], have: OptionLabels): boolean {
  let { room } = have;
  for (const o of wished) {
    if (!have.labels.has(wishedKey(o)) && --room < 0) return false;
  }
  return true;
}

/** Whether an existing field, with the options `have`, can take the values of a wished one. */
export function fitsField(wanted: WantedField, field: FieldBody, have?: OptionLabels): boolean {
  if (field.typeId !== wanted.typeId) return false;
  if (field.computed !== undefined || field.autoNumber !== undefined) return false;
  if (field.type !== wanted.type) return WIDER[wanted.type] === field.type;
  switch (wanted.type) {
    case 'reference':
    case 'multiReference':
      return field.targetTypeId === wanted.targetTypeId;
    case 'choice':
    case 'multiChoice':
      return hasRoom(wanted.options, have ?? optionLabels(field));
    default:
      return true;
  }
}

export interface OptionPlan {
  /** The option of every wished key, existing or added. */
  optionIds: Record<string, string>;
  /** The options to add, in their order. */
  added: { id: string; label: string }[];
  /** Two wished keys met in one option by their labels. */
  shared: boolean;
}

/**
 * Finds the option of every wished one: by label in any language, then the one `pick` names, else a
 * new one. An id of `pick` that is no existing option counts as none. `newId` is told for which
 * option it is asked, so a caller can give an id the option had before.
 */
export function planOptions(
  wished: readonly (WishOption | WantedOption)[],
  existing: readonly FieldOption[],
  newId: (option: WantedOption) => string,
  pick?: (option: WantedOption) => string | undefined,
): OptionPlan {
  const have = byLabelKey(existing);
  const known = new Set(existing.map((o) => o.id));
  const pairs: [string, string][] = [];
  const added: OptionPlan['added'] = [];
  const met = new Set<string>();
  let shared = false;
  for (const option of wantedOptions(wished)) {
    const byLabel = have.get(labelKey(option.label));
    if (option.keys.length > 1 || (byLabel !== undefined && met.has(byLabel))) shared = true;
    if (byLabel !== undefined) met.add(byLabel);
    let id = byLabel ?? pick?.(option);
    if (id === undefined || !known.has(id)) {
      id = newId(option);
      added.push({ id, label: option.label });
    }
    for (const key of option.keys) pairs.push([key, id]);
  }
  // Not by assignment: a key may be `__proto__`.
  return { optionIds: Object.fromEntries(pairs), added, shared };
}
