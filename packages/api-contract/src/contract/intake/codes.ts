// Every code an import of files can answer, as constant lists (autobuild/SPEC.md Q40.739). A path of
// its own (`@erp/api-contract/intake-codes`) without an import, so that the client can take a value
// without the whole contract, as it does with `./schedule`. `packages/server/test/intake/codes.test.ts`
// holds each list equal to the types and words of the server: a code that is new there belongs here too,
// and needs its text in the client. Codes of connected sources and of documents belong to their tracks.

/** The files a project takes, by extension. */
export const INTAKE_FILE_EXTENSIONS = ['csv', 'tsv', 'txt', 'xlsx', 'vcf', 'json', 'zip'] as const;
/** The most files of a project. */
export const INTAKE_FILES_MAX = 20;
/** The most bytes of a file; the limit `intake.file_bytes` of a workspace may only be lower. */
export const INTAKE_FILE_BYTES = 26_214_400;

/** `notices` of a file: what its reading has to say, none of it a refusal. */
export const INTAKE_NOTICE_CODES = [
  'encoding_guessed',
  'header_renamed',
  'cell_cut',
  'formula_without_value',
  'entry_skipped',
  'nested_archive_skipped',
  'empty_table_dropped',
  'ragged_rows',
  'characters_removed',
  'more_notices',
] as const;

/** `errorCode` of a file: why it was not read. */
export const INTAKE_SOURCE_CODES = [
  'file_content',
  'file_gone',
  'infected',
  'scan_failed',
  'reader_missing',
  'too_large',
  'unknown_format',
  'encrypted',
  'corrupt',
  'empty',
  'too_many_entries',
  'unpacked_too_large',
  'too_many_tables',
  'too_many_rows',
  'too_many_columns',
  'too_many_cells',
  'row_too_large',
  'too_many_bytes',
] as const;

/** `errorCode` of a run: why it did not finish. */
export const INTAKE_RUN_CODES = [
  'no_access',
  'internal',
  'stalled',
  'source_not_available',
  'no_source_read',
  'nothing_staged',
  'too_wide',
  'invalid_plan',
] as const;

/** `issues` of a plan, and the codes of `VALIDATION` when a plan that has one is saved. */
export const INTAKE_ISSUE_CODES = [
  'unknown_source',
  'duplicate_source',
  'unknown_column',
  'unknown_type',
  'unknown_field',
  'duplicate_target',
  'field_not_writable',
  'transform_not_for_type',
  'unknown_option',
  'bad_format',
  'bad_zone',
  'unknown_currency',
  'unknown_reference_object',
  'reference_cycle',
  'match_field_unknown',
  'match_field_not_indexed',
  'too_large',
  'required_not_mapped',
  'column_not_used',
  'invalid_shape',
  'reference_type_mismatch',
  'match_by_field_not_ready',
] as const;

/** `reason` of a `CONFLICT`: the state that does not allow the call. */
export const INTAKE_CONFLICT_REASONS = [
  'project_closed',
  'project_removing',
  'run_active',
  'version',
  'files_not_configured',
  'nothing_to_collect',
  'nothing_staged',
  'no_plan',
  'object_staging',
  'object_stale',
] as const;

/**
 * The codes of `VALIDATION` for what a person gives, but those of a plan that is saved
 * (`INTAKE_ISSUE_CODES`): `intake.plan.suggest` has some of the same words.
 */
export const INTAKE_VALIDATION_CODES = [
  'invalid_name',
  'too_many_projects',
  'invalid',
  'repeated',
  'invalid_cursor',
  'file_type',
  'file_size',
  'too_many',
  'file_content',
  'unknown_open',
  'unknown_column',
  'unknown_type',
  'unknown_field',
  'field_not_writable',
  'too_wide',
] as const;

/** `dropped` of a turn of the model: why something of its answer, or of the question, came to nothing. */
export const INTAKE_DROP_CODES = [
  'too_many',
  'unknown_table',
  'unknown_column',
  'not_asked',
  'settled',
  'no_type',
  'reused_column',
  'half_name',
  'one_column',
  'unknown_field',
  'read_only',
  'target_filled',
  'owner_not_email',
  'new_field_not_allowed',
  'new_field_stands',
  'no_header',
  'wrong_transform',
  'bad_format',
  'bad_currency',
  'missing_part',
  'no_rows',
  'signs_unproven',
  'order_unproven',
  'short_year',
  'value_not_shown',
  'unknown_option',
  'unknown_type',
  'type_unclear',
  'new_type_not_allowed',
  'type_settled',
  'bad_reference',
  'reference_cycle',
  'too_large',
  'invalid_plan',
  'not_finished',
  'settled_by_person',
  'table_kept',
] as const;

/** `ask` of `intake.plan.suggest`: what the person has to say before the column can be read. */
export const INTAKE_ASK_CODES = [
  'date_order',
  'signs',
  'currency',
  'country',
  'words',
  'options',
  'reference',
] as const;

/** `cannot` of `intake.plan.suggest`: why the column cannot fill the field. */
export const INTAKE_CANNOT_CODES = [
  'type_not_supported',
  'too_many_values',
  'not_readable',
] as const;
