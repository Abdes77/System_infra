// Every type of design part 40, 14.3, declared once. Later steps of the track import from here.

/** What the caller says about the workspace (built from the schema, without hidden fields). */
export interface TargetType {
  key: string;
  labels: string[];
  fields: TargetField[];
}
export interface TargetField {
  key: string;
  labels: string[]; // every language's label
  type:
    | 'text'
    | 'longText'
    | 'number'
    | 'money'
    | 'date'
    | 'dateTime'
    | 'boolean'
    | 'choice'
    | 'multiChoice'
    | 'reference'
    | 'user'
    | 'email'
    | 'phone'
    | 'url'
    | 'multiReference'
    | 'attachment'
    | 'orgUnit'
    | 'legalEntity';
  required: boolean;
  writable: boolean; // false: computed, numbered or read-only for the caller
  indexed: boolean;
  options?: { id: string; labels: string[] }[];
  referenceTo?: string; // a type key
  concepts?: string[]; // M15
}

export interface ColumnProfile {
  index: number;
  name: string;
  filled: number;
  distinct: number; // distinct capped at 1,000
  kind:
    | 'empty'
    | 'text'
    | 'longText'
    | 'number'
    | 'money'
    | 'date'
    | 'dateTime'
    | 'boolean'
    | 'email'
    | 'phone'
    | 'url'
    | 'choice'
    | 'multiChoice'
    | 'identifier';
  confidence: number; // 0 to 1: the share of sampled cells the kind reads
  format?: {
    date?: string;
    dateAlternatives?: string[];
    decimal?: '.' | ',';
    thousands?: string;
    currency?: string;
    separator?: string;
    trueValues?: string[];
    falseValues?: string[];
  };
  examples: string[]; // at most 5 distinct values, each cut to 80 characters
}
export type ColumnKind = ColumnProfile['kind'];

/** Concept -> headers. */
export type Dictionary = Readonly<Record<string, readonly string[]>>;

export interface ColumnMatch {
  index: number;
  fieldKey: string | null;
  score: number;
  reason: 'key' | 'label' | 'concept' | 'similar' | 'kind' | 'none';
}

export interface IntakePlan {
  version: 1;
  objects: PlanObject[]; // at most 50
}
export interface PlanObject {
  source: string; // a table's name
  target: { typeKey: string } | { newType: { key: string; label: string } };
  sourceId?: string; // the column that holds the source's own id
  match: { by: 'link' } | { by: 'field'; fieldKey: string };
  fields: PlanField[]; // at most 200
}
export interface PlanField {
  to:
    | { fieldKey: string }
    | { newField: { key: string; type: TargetField['type']; label: string } }
    | { system: 'ownerId' };
  from: { column: string } | { columns: string[]; join: string } | { constant: string };
  transform: Transform;
  onError: 'skip_value' | 'skip_row';
}
export type OptionRef = { optionId: string } | { newOption: string };
export type Transform =
  | { kind: 'text'; maxLength?: number }
  | { kind: 'name_part'; part: 'first' | 'last' }
  | { kind: 'email' }
  | { kind: 'url' }
  | { kind: 'phone'; defaultCountry?: string }
  | { kind: 'number'; decimal: '.' | ','; thousands?: string }
  | {
      kind: 'money';
      decimal: '.' | ',';
      thousands?: string;
      currency: { fixed: string } | { column: string };
    }
  | { kind: 'date'; format: string }
  | { kind: 'dateTime'; format: string; zone: string }
  | { kind: 'boolean'; trueValues: string[]; falseValues: string[] }
  | { kind: 'choice'; map: Record<string, OptionRef>; other: 'new' | 'empty' | 'error' }
  | {
      kind: 'multiChoice';
      separator: string;
      map: Record<string, OptionRef>;
      other: 'new' | 'empty' | 'error';
    }
  | { kind: 'reference'; object: string; by: 'sourceId' | { column: string } }
  | { kind: 'user'; by: 'email' | 'sourceId' };

export type PlanIssueCode =
  | 'unknown_source'
  | 'duplicate_source'
  | 'unknown_column'
  | 'unknown_type'
  | 'unknown_field'
  | 'duplicate_target'
  | 'field_not_writable'
  | 'transform_not_for_type'
  | 'unknown_option'
  | 'bad_format'
  | 'bad_zone'
  | 'unknown_currency'
  | 'unknown_reference_object'
  | 'reference_cycle'
  | 'match_field_unknown'
  | 'match_field_not_indexed'
  | 'too_large'
  // the two warnings
  | 'required_not_mapped'
  | 'column_not_used';
export interface PlanIssue {
  path: string;
  code: PlanIssueCode;
  level: 'error' | 'warning';
}

export interface AppliedRow {
  sourceId: string | null;
  values: Record<string, IntakeValue>; // by `to`: a field key, a new field's key, or `ownerId`
  issues: RowIssue[];
  skip: boolean;
}
export type IntakeValue =
  | string
  | number
  | boolean
  | { amount: number; currency: string }
  | string[]
  | { option: OptionRef }
  | { options: OptionRef[] }
  | { reference: { object: string; key: string } }
  | { user: { by: 'email' | 'sourceId'; key: string } };
export interface RowIssue {
  to: string;
  column?: string;
  value?: string;
  code:
    | 'invalid_email'
    | 'invalid_phone'
    | 'invalid_url'
    | 'invalid_number'
    | 'invalid_money'
    | 'invalid_date'
    | 'invalid_boolean'
    | 'unknown_option'
    | 'unknown_currency'
    | 'too_long'
    | 'out_of_range';
}

export interface ProposeHints {
  defaultCountry?: string;
  defaultCurrency?: string;
  zone?: string;
  allowNewFields?: boolean;
}
export type OpenItem =
  // `given`: the type the caller gave the table when it is no target; absent in every other case
  | { kind: 'type_unknown'; table: string; given?: string }
  | {
      kind: 'column_unmatched' | 'date_order' | 'reference_unresolved';
      table: string;
      column: string;
    };
