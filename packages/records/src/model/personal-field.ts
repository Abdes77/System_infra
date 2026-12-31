// What an own field is (autobuild/SPEC.md Q47.201): a field one person adds for themselves, its
// twelve types, its label and its values. Pure and safe for the browser. The rules of a type are
// `normalizeValue`'s; nothing here writes one a second time.
import type { FieldDef, FieldValue, NormalizeResult } from '../contract.ts';
import { unstorableText } from './storable-text.ts';
import { normalizeValue } from './values.ts';

export const PERSONAL_FIELD_TYPES = [
  'text',
  'longText',
  'number',
  'money',
  'date',
  'dateTime',
  'boolean',
  'choice',
  'multiChoice',
  'email',
  'phone',
  'url',
] as const;
export type PersonalFieldType = (typeof PERSONAL_FIELD_TYPES)[number];

/** The most characters (code points) of a label of a field or of an option. */
export const PERSONAL_LABEL_MAX = 80;
export const PERSONAL_OPTIONS_MAX = 50;

export interface PersonalOption {
  id: string;
  label: string;
}

export interface PersonalField {
  id: string;
  typeId: string;
  /** The user's own words, in one language. */
  label: string;
  type: PersonalFieldType;
  options: PersonalOption[];
  position: number;
}

export function isPersonalFieldType(type: unknown): type is PersonalFieldType {
  return (PERSONAL_FIELD_TYPES as readonly unknown[]).includes(type);
}

/** A character that can be seen: no white space, control, format or ignorable one, no blank. */
const VISIBLE = /[^\p{White_Space}\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\u2800]/u;
/** Control characters and the line breaks of Unicode. */
const CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;

/** The label as it is kept, or the code of what is wrong with it. */
export function personalLabel(
  input: unknown,
): { ok: true; value: string } | { ok: false; code: 'required' | 'too_long' | 'invalid_format' } {
  if (input === null || input === undefined) return { ok: false, code: 'required' };
  if (typeof input !== 'string') return { ok: false, code: 'invalid_format' };
  const value = input.trim();
  if (!VISIBLE.test(value)) return { ok: false, code: 'required' };
  if ([...value].length > PERSONAL_LABEL_MAX) return { ok: false, code: 'too_long' };
  if (CONTROL.test(value) || unstorableText(value)) return { ok: false, code: 'invalid_format' };
  return { ok: true, value };
}

/**
 * The `FieldDef` that `normalizeValue` takes. An own field is never required, indexed, unique,
 * computed or held in a column, so none of those members is set.
 */
export function toFieldDef(field: Pick<PersonalField, 'id' | 'type' | 'options'>): FieldDef {
  const { id, type, options } = field;
  if (!isPersonalFieldType(type)) throw new TypeError(`no own field has the type ${String(type)}`);
  const def: FieldDef = { id, key: 'own', type };
  if (type === 'choice' || type === 'multiChoice') {
    def.options = options.map((option) => ({ id: option.id }));
  }
  return def;
}

function storable(value: FieldValue | null): boolean {
  if (typeof value === 'string') return !unstorableText(value);
  if (Array.isArray(value)) return value.every(storable);
  if (value !== null && typeof value === 'object') return Object.values(value).every(storable);
  return true;
}

/** One value in its stored form, as for an ordinary field, and only if `jsonb` can hold it. */
export function normalizePersonalValue(
  field: Pick<PersonalField, 'id' | 'type' | 'options'>,
  input: unknown,
): NormalizeResult {
  const result = normalizeValue(toFieldDef(field), input);
  if (result.ok && !storable(result.value)) return { ok: false, code: 'invalid_format' };
  return result;
}

/** What of a stored value may be shown: a taken-away option is left out; nothing left: `null`. */
export function shownPersonalValue(
  field: Pick<PersonalField, 'type' | 'options'>,
  stored: FieldValue,
): FieldValue | null {
  if (field.type === 'choice') {
    return field.options.some((option) => option.id === stored) ? stored : null;
  }
  if (field.type === 'multiChoice') {
    if (!Array.isArray(stored)) return null;
    const left = field.options.map((option) => option.id).filter((id) => stored.includes(id));
    return left.length === 0 ? null : left;
  }
  return stored;
}
