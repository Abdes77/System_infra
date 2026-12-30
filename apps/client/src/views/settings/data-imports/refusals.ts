// The one table from a code of the server to our words and to what to do next. It holds every code of
// `@erp/api-contract/intake-codes` (KIMP61, `test/data-imports-words.test.ts`): a new one there gets
// its line here and its text `dataImports.code.<code>`. The server's own words are never shown.
import type {
  INTAKE_ASK_CODES,
  INTAKE_CANNOT_CODES,
  INTAKE_CONFLICT_REASONS,
  INTAKE_DROP_CODES,
  INTAKE_ISSUE_CODES,
  INTAKE_NOTICE_CODES,
  INTAKE_RUN_CODES,
  INTAKE_SOURCE_CODES,
  INTAKE_VALIDATION_CODES,
} from '@erp/api-contract/intake-codes';
import { errorCode, limitsRefusalOf, limitsTextKey } from '../../../api';
import { conflictReason, issuesOf } from '../parts/problem';

/** Catalog keys, each with its namespace. */
export interface Refusal {
  text: string;
  /** What to do next; null where the text says all. */
  next: string | null;
}

type Code = (
  | typeof INTAKE_NOTICE_CODES
  | typeof INTAKE_SOURCE_CODES
  | typeof INTAKE_RUN_CODES
  | typeof INTAKE_ISSUE_CODES
  | typeof INTAKE_CONFLICT_REASONS
  | typeof INTAKE_VALIDATION_CODES
  | typeof INTAKE_DROP_CODES
  | typeof INTAKE_ASK_CODES
  | typeof INTAKE_CANNOT_CODES
)[number];

/** By code, the key under `dataImports.next`; the text of a code is `dataImports.code.<code>`. */
const NEXT: Record<Code, string | null> = {
  // What the reading of a file has to say.
  encoding_guessed: null,
  header_renamed: null,
  cell_cut: null,
  formula_without_value: null,
  entry_skipped: null,
  nested_archive_skipped: null,
  empty_table_dropped: null,
  ragged_rows: null,
  characters_removed: null,
  more_notices: null,
  // Why a file was not read.
  file_content: 'saveAs',
  file_gone: 'newFile',
  infected: null,
  scan_failed: 'later',
  reader_missing: 'saveAs',
  too_large: 'split',
  unknown_format: 'saveAs',
  encrypted: 'password',
  corrupt: 'saveAs',
  empty: 'correct',
  too_many_entries: 'split',
  unpacked_too_large: 'split',
  too_many_tables: 'split',
  too_many_rows: 'split',
  too_many_columns: 'correct',
  too_many_cells: 'split',
  row_too_large: 'correct',
  too_many_bytes: 'split',
  // Why a run did not finish.
  no_access: 'administrator',
  internal: 'later',
  stalled: 'again',
  source_not_available: 'later',
  no_source_read: 'correct',
  nothing_staged: 'readFirst',
  too_wide: 'split',
  invalid_plan: 'yourself',
  // What is wrong with the plan.
  unknown_source: 'matchAgain',
  duplicate_source: 'matchAgain',
  unknown_column: 'column',
  unknown_type: 'list',
  unknown_field: 'field',
  duplicate_target: 'field',
  field_not_writable: 'field',
  transform_not_for_type: 'field',
  unknown_option: 'choice',
  bad_format: 'values',
  bad_zone: 'list',
  unknown_currency: 'list',
  unknown_reference_object: 'table',
  reference_cycle: 'table',
  match_field_unknown: 'field',
  match_field_not_indexed: 'field',
  required_not_mapped: 'column',
  column_not_used: null,
  invalid_shape: 'reload',
  reference_type_mismatch: 'table',
  match_by_field_not_ready: 'field',
  // What the state of the import does not allow.
  project_closed: 'startNew',
  project_removing: 'startNew',
  run_active: 'wait',
  version: 'look',
  files_not_configured: 'administrator',
  nothing_to_collect: 'addFile',
  no_plan: 'matchAgain',
  object_staging: 'wait',
  object_stale: 'readFirst',
  // What a person gave.
  invalid_name: 'enter',
  too_many_projects: 'closeOne',
  invalid: 'enter',
  repeated: 'enter',
  invalid_cursor: 'reload',
  file_type: 'saveAs',
  file_size: 'split',
  too_many: 'removeOne',
  unknown_open: 'reload',
  // Why something the AI said came to nothing.
  unknown_table: 'yourself',
  not_asked: 'yourself',
  settled: null,
  no_type: 'yourself',
  reused_column: 'yourself',
  half_name: 'yourself',
  one_column: 'yourself',
  read_only: 'yourself',
  target_filled: 'yourself',
  owner_not_email: 'yourself',
  new_field_not_allowed: 'yourself',
  new_field_stands: null,
  no_header: 'yourself',
  wrong_transform: 'yourself',
  bad_currency: 'yourself',
  missing_part: 'values',
  no_rows: 'yourself',
  signs_unproven: 'values',
  order_unproven: 'values',
  short_year: 'yourself',
  value_not_shown: 'yourself',
  type_unclear: 'yourself',
  new_type_not_allowed: 'yourself',
  type_settled: null,
  bad_reference: 'yourself',
  not_finished: 'yourself',
  settled_by_person: null,
  table_kept: null,
  // What a person has to say before a column can be read.
  date_order: null,
  signs: null,
  currency: null,
  country: null,
  words: null,
  options: null,
  reference: null,
  // Why a column cannot fill a field.
  type_not_supported: 'field',
  too_many_values: 'field',
  not_readable: 'field',
};

const nextKey = (key: string | null) => (key === null ? null : `dataImports:next.${key}`);
const TABLE: ReadonlyMap<string, Refusal> = new Map(
  Object.entries(NEXT).map(([code, next]) => [
    code,
    { text: `dataImports:code.${code}`, next: nextKey(next) },
  ]),
);

/** For a code nobody here knows. */
export const GENERAL: Refusal = { text: 'dataImports:code.general', next: nextKey('later') };

export const refusalOf = (code: string): Refusal => TABLE.get(code) ?? GENERAL;

/** `dropped` of a turn of the AI. One of its words means the files of an import everywhere else. */
export const droppedOf = (code: string): Refusal =>
  code === 'too_many'
    ? { text: 'dataImports:dropped.too_many', next: nextKey('yourself') }
    : refusalOf(code);

/** What a failed call is told as. */
export function refusalFrom(error: unknown): Refusal {
  const code = issuesOf(error)[0]?.code ?? conflictReason(error);
  if (code !== undefined) return refusalOf(code);
  const limit = limitsRefusalOf(error);
  if (limit) return { text: limitsTextKey(limit), next: null };
  switch (errorCode(error)) {
    case 'NOT_FOUND':
      return { text: 'dataImports:error.notFound', next: null };
    case 'FORBIDDEN':
      return { text: 'dataImports:error.forbidden', next: nextKey('administrator') };
    case 'TENANT_READ_ONLY':
      return { text: 'billing:readOnly.refused', next: null };
    default:
      return { text: 'dataImports:error.general', next: nextKey('again') };
  }
}

/** The words of a refusal, with what to do next. */
export const said = ({ text, next }: Refusal, t: (key: string) => string): string =>
  next === null ? t(text) : `${t(text)} ${t(next)}`;
