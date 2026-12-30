// The descriptions a setting is drawn from, as plain JSON. This is a structural copy of the
// shapes of @erp/settings-registry (`FieldDescription`): packages/ui does not import it.

export interface BooleanField {
  readonly kind: 'boolean';
}
export interface TextField {
  readonly kind: 'text';
  readonly format: 'plain' | 'email' | 'url' | 'color' | 'slug' | 'domain';
  readonly multiline: boolean;
  readonly minLength: number;
  readonly maxLength: number;
}
export interface NumberField {
  readonly kind: 'number';
  readonly integer: boolean;
  readonly min: number;
  readonly max: number;
  readonly step: number | null;
  readonly unitKey: string | null;
}
export interface ChoiceField {
  readonly kind: 'choice';
  readonly multiple: boolean;
  readonly options: readonly { readonly value: string; readonly labelKey: string }[];
  readonly minItems: number;
  readonly maxItems: number;
}
export interface ListField {
  readonly kind: 'list';
  readonly item: SettingFieldDescription;
  readonly itemLabelKey: string | null;
  readonly minItems: number;
  readonly maxItems: number;
  readonly unique: boolean | string;
}
export interface ObjectProperty {
  readonly name: string;
  readonly labelKey: string;
  readonly helpKey: string | null;
  readonly field: SettingFieldDescription;
}
export interface ObjectField {
  readonly kind: 'object';
  readonly properties: readonly ObjectProperty[];
}
export interface NullableField {
  readonly kind: 'nullable';
  readonly inner: SettingFieldDescription;
  readonly nullLabelKey: string;
}
export interface MoneyField {
  readonly kind: 'money';
  readonly currencies: readonly string[] | null;
  readonly min: number | null;
  readonly max: number | null;
}
export interface DurationField {
  readonly kind: 'duration';
  readonly unit: 'second';
  readonly min: number;
  readonly max: number;
}
export interface TimeField {
  readonly kind: 'time';
  readonly format: 'HH:MM';
}

export type KnownField =
  | BooleanField
  | TextField
  | NumberField
  | ChoiceField
  | ListField
  | ObjectField
  | NullableField
  | MoneyField
  | DurationField
  | TimeField;

/** A description this version may not know: its value is then shown, never edited. */
export type SettingFieldDescription = KnownField | { readonly kind: string };

const KINDS: ReadonlySet<string> = new Set([
  'boolean',
  'text',
  'number',
  'choice',
  'list',
  'object',
  'nullable',
  'money',
  'duration',
  'time',
]);

export const isKnownField = (field: SettingFieldDescription): field is KnownField =>
  KINDS.has(field.kind);

export interface SettingProblem {
  readonly path: readonly (string | number)[];
  readonly code: string;
}

export const PROBLEM_CODES = [
  'invalid_type',
  'invalid_value',
  'invalid_format',
  'too_small',
  'too_big',
  'too_large',
  'single_line',
  'unsavable_character',
  'duplicate',
  'currency',
  'unrecognized_keys',
] as const;
export type ProblemCode = (typeof PROBLEM_CODES)[number];

/** Every text of the field. There is no default text. */
export interface SettingFieldTexts {
  /** A catalog key of the description: labels, help, options, units, the word for null. */
  label(key: string): string;
  problem(code: ProblemCode): string;
  add(item: string): string;
  remove(n: number): string;
  moveUp(n: number): string;
  moveDown(n: number): string;
  entry(n: number): string;
  emptyList: string;
  currency: string;
  amount: string;
  on: string;
  off: string;
  unit: string;
  seconds: string;
  minutes: string;
  hours: string;
  days: string;
}

/** Digits after the decimal point of a currency's minor unit (`currencyDigits` of @erp/money). */
export type CurrencyDigits = (currency: string) => number;
