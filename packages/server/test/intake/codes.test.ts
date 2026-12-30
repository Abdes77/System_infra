// The lists of codes at `@erp/api-contract/intake-codes` (TIMPSCS01; autobuild/SPEC.md Q40.739) are
// what the server really answers: held against its types where a code has one, else against the words
// in its sources. A code that is new in the server turns this file red: it goes into its list, and gets
// its text in the client, whose test walks the lists.
//
// Read are the files of the import itself: those of connected sources (`intake/sources`) and of
// documents (`intake/documents`) are in folders of their own and have lists of their own.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IntakePlanIssue } from '@erp/api-contract';
import {
  INTAKE_ASK_CODES,
  INTAKE_CANNOT_CODES,
  INTAKE_CONFLICT_REASONS,
  INTAKE_DROP_CODES,
  INTAKE_FILE_BYTES,
  INTAKE_FILE_EXTENSIONS,
  INTAKE_FILES_MAX,
  INTAKE_ISSUE_CODES,
  INTAKE_NOTICE_CODES,
  INTAKE_RUN_CODES,
  INTAKE_SOURCE_CODES,
  INTAKE_VALIDATION_CODES,
} from '@erp/api-contract/intake-codes';
import { INTAKE_LIMITS, intakeLimitsOf } from '@erp/config';
import type { PlanIssueCode } from '@erp/intake';
import type { ReadErrorCode, ReadNoticeCode } from '@erp/intake-files';
import { describe, expect, it } from 'vitest';
import type { DropCode } from '../../src/intake/ai-map-answer.ts';
import type { TurnDropped } from '../../src/intake/plan.ts';
import type { IntakeObject, ProjectState } from '../../src/intake/store.ts';
import type { SuggestAsk, SuggestCannot } from '../../src/intake/suggest.ts';
import { MAX_SOURCES, SOURCE_TYPES } from '../../src/intake/uploads.ts';

const SRC = join(import.meta.dirname, '../../src');
const read = (path: string) => readFileSync(join(SRC, path), 'utf8');
/** Without comments: they speak of codes too. */
const stripped = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'])\/\/.*$/gm, '$1');
const filesIn = (folder: string, name = /\.ts$/) =>
  readdirSync(join(SRC, folder))
    .filter((file) => name.test(file))
    .map((file) => `${folder}/${file}`);

const STORES = filesIn('intake');
const CALLS = filesIn('procedures/intake');
const JOBS = filesIn('jobs', /^intake-.*\.ts$/);
const textOf = (paths: readonly string[]) => paths.map((path) => stripped(read(path))).join('\n');

const found = (text: string, ...places: RegExp[]): string[] => [
  ...new Set(places.flatMap((place) => [...text.matchAll(place)].map((m) => m[1] ?? ''))),
];
/** Each code once, in no order. */
const same = (list: readonly string[], ...sources: readonly (readonly string[])[]) => {
  expect(new Set(list).size, 'a code stands twice').toBe(list.length);
  expect([...list].sort()).toEqual([...new Set(sources.flat())].sort());
};

// ---------- the words of the sources ----------

/** `(` of each `name(…)` in the text, with all that stands in the brackets. */
function callsOf(text: string, name: string): string[] {
  const out: string[] = [];
  for (let at = text.indexOf(`${name}(`); at >= 0; at = text.indexOf(`${name}(`, at + 1)) {
    const start = at + name.length;
    let depth = 0;
    let end = start;
    do {
      if (text[end] === '(') depth++;
      if (text[end] === ')') depth--;
      end++;
    } while (depth > 0 && end < text.length);
    out.push(text.slice(start + 1, end - 1).trim());
  }
  return out;
}

/** The reasons of the conflicts a text throws; a reason that is made of a state as `<what>_<state>`. */
const reasonsOf = (text: string): string[] =>
  callsOf(text, 'new IntakeConflictError').map((given) => {
    const said = /^'([a-z_]+)'$/.exec(given)?.[1];
    const made = /^`([a-z]+)_\$\{[\w.]+\}`$/.exec(given)?.[1];
    return said ?? (made ? `${made}_<state>` : `unread: ${given}`);
  });

/** The codes a text refuses an input with. */
const refusedIn = (text: string): string[] => [
  ...found(
    text,
    /\bpath: (?:`[^`]*`|[^{}`]*?),\s*code: '([a-z_]+)'/g,
    /\brefuse\('\w+', '([a-z_]+)'\)/g,
    /\brefusal\('[\w.]+', '([a-z_]+)'\)/g,
    // The options of a project: `check(member, holds, code = 'invalid')`.
    /\bcheck\('\w+', [^;]*?, '([a-z_]+)'\);/g,
    /\bok: boolean, code = '([a-z_]+)'/g,
  ),
];

/** The `code` beside one of the states, as it is written: a quoted word or an expression. */
const codesBeside = (text: string, states: string): string[] =>
  found(text, new RegExp(`\\bstate: '(?:${states})',\\s*code: ('[a-z_]+'|[\\w.]+)`, 'g'));
const quoted = (codes: readonly string[]) =>
  codes.flatMap((code) => /^'(.+)'$/.exec(code)?.[1] ?? []);
const unquoted = (codes: readonly string[]) => codes.filter((code) => !code.startsWith("'")).sort();

/** The codes of a run in the sources of the collect and of the jobs. */
const runCodesIn = (collect: string, jobs: string) => [
  ...codesBeside(collect, 'stopped|paused'),
  ...codesBeside(jobs, 'failed|stopped|paused'),
  ...found(jobs, /=== 'failed' \? ('[a-z_]+') : null/g),
];
/** The codes of a file in the sources of the collect. */
const sourceCodesIn = (collect: string) => [
  ...codesBeside(collect, 'failed'),
  ...found(collect, /\bfailSource\(ctx, source, ([^)]+)\)/g),
];

/** Words of the sources that no person is answered, each with the reason. */
const NOT_ANSWERED = {
  reasons: [
    // Only a job throws them, and it ends or goes on by them itself (`jobs/intake-run.ts`,
    // `jobs/intake-propose.ts`, `intake/collect.ts`).
    'run_ended',
    'run_cancelled',
    // Of `stagePage`, a job's too: a table that is `ready` cannot take more rows.
    'object_ready',
  ],
  refusals: [
    // `saveState` and `columnsOf` in a job: an error of ours, which ends the run as `internal`.
    'too_large',
    'columns_changed',
  ],
};
const answered = (codes: readonly string[], not: readonly string[]) => {
  // A word that is gone from the sources has no exception either.
  for (const code of not) expect(codes).toContain(code);
  return codes.filter((code) => !not.includes(code));
};

// ---------- the types ----------

const PROJECT: Record<ProjectState, true> = { open: true, closed: true, removing: true };
const OBJECT: Record<IntakeObject['state'], true> = { staging: true, ready: true, stale: true };
const NOTICE: Record<ReadNoticeCode, true> = {
  encoding_guessed: true,
  header_renamed: true,
  cell_cut: true,
  formula_without_value: true,
  entry_skipped: true,
  nested_archive_skipped: true,
  empty_table_dropped: true,
  ragged_rows: true,
};
const READ_ERROR: Record<ReadErrorCode, true> = {
  too_large: true,
  unknown_format: true,
  encrypted: true,
  corrupt: true,
  empty: true,
  too_many_entries: true,
  unpacked_too_large: true,
  too_many_tables: true,
  too_many_rows: true,
  too_many_columns: true,
  too_many_cells: true,
};
const ISSUE: Record<PlanIssueCode, true> = {
  unknown_source: true,
  duplicate_source: true,
  unknown_column: true,
  unknown_type: true,
  unknown_field: true,
  duplicate_target: true,
  field_not_writable: true,
  transform_not_for_type: true,
  unknown_option: true,
  bad_format: true,
  bad_zone: true,
  unknown_currency: true,
  unknown_reference_object: true,
  reference_cycle: true,
  match_field_unknown: true,
  match_field_not_indexed: true,
  too_large: true,
  required_not_mapped: true,
  column_not_used: true,
};
const ISSUE_OF_SERVER: Record<Exclude<IntakePlanIssue['code'], PlanIssueCode>, true> = {
  invalid_shape: true,
  reference_type_mismatch: true,
  match_by_field_not_ready: true,
};
const DROP: Record<DropCode, true> = {
  too_many: true,
  unknown_table: true,
  unknown_column: true,
  not_asked: true,
  settled: true,
  no_type: true,
  reused_column: true,
  half_name: true,
  one_column: true,
  unknown_field: true,
  read_only: true,
  target_filled: true,
  owner_not_email: true,
  new_field_not_allowed: true,
  new_field_stands: true,
  no_header: true,
  wrong_transform: true,
  bad_format: true,
  bad_currency: true,
  missing_part: true,
  no_rows: true,
  signs_unproven: true,
  order_unproven: true,
  short_year: true,
  value_not_shown: true,
  unknown_option: true,
  unknown_type: true,
  type_unclear: true,
  new_type_not_allowed: true,
  type_settled: true,
  bad_reference: true,
  reference_cycle: true,
  too_large: true,
  invalid_plan: true,
};
/** What a turn drops for other reasons than the answer itself. */
const DROP_OF_TURN: Record<Exclude<TurnDropped['code'], DropCode>, true> = {
  not_finished: true,
  settled_by_person: true,
  table_kept: true,
};
/** What `intake.plan.suggest` answers in the place of a field. */
const ASK: Record<SuggestAsk, true> = {
  date_order: true,
  signs: true,
  currency: true,
  country: true,
  words: true,
  options: true,
  reference: true,
};
const CANNOT: Record<SuggestCannot, true> = {
  type_not_supported: true,
  too_many_values: true,
  not_readable: true,
};
const keys = (record: object) => Object.keys(record);

// ---------- the lists ----------

describe('the lists of codes', () => {
  it('stand alone, so that the client takes a value of them without the whole contract', () => {
    const path = join(SRC, '../../api-contract/src/contract/intake/codes.ts');
    expect(stripped(readFileSync(path, 'utf8'))).not.toMatch(/\bimport\b|\bfrom '/);
  });

  it('the files: extensions, how many and how large', () => {
    same(INTAKE_FILE_EXTENSIONS, keys(SOURCE_TYPES));
    expect(INTAKE_FILES_MAX).toBe(MAX_SOURCES);
    expect(INTAKE_FILE_BYTES).toBe(intakeLimitsOf({}).fileBytes);
    const more = { [INTAKE_LIMITS.fileBytes.key]: INTAKE_FILE_BYTES + 1 };
    expect(intakeLimitsOf(more).fileBytes).toBe(INTAKE_FILE_BYTES);
  });

  it('the notices: those of the reader, and those the collect adds', () => {
    const own = found(
      textOf(['intake/collect.ts']),
      /\badd\('([a-z_]+)'/g,
      /\.\.\.kept, \{ code: '([a-z_]+)'/g,
    );
    expect(own.sort()).toEqual(['characters_removed', 'more_notices']);
    same(INTAKE_NOTICE_CODES, keys(NOTICE), own);
  });

  it('the refusals of a file', () => {
    const codes = sourceCodesIn(textOf(['intake/collect.ts']));
    // Passed on: the reader's own, the limits of a page, and what another reader answered.
    expect(unquoted(codes)).toEqual(['answer.code', 'error.message', 'result.code']);
    const page = textOf(['intake/stage.ts']).match(/\brefused: ('[a-z_]+'(?: \| '[a-z_]+')*)/)?.[1];
    const ofPage = quoted((page ?? '').split(' | '));
    expect(ofPage).toHaveLength(2);
    const upload = found(textOf(['intake/uploads.ts']), /\bmismatch \? '([a-z_]+)' : null/g);
    expect(upload).toHaveLength(1);
    same(INTAKE_SOURCE_CODES, quoted(codes), ofPage, upload, keys(READ_ERROR));
    // Nothing else writes the column.
    const writers = [...STORES, ...CALLS, ...JOBS].filter((path) =>
      /update tenant\.intake_sources[^`]*error_code/.test(stripped(read(path))),
    );
    expect(writers).toEqual(['intake/collect.ts', 'intake/uploads.ts']);
  });

  it('the refusals of a run', () => {
    const codes = runCodesIn(textOf(['intake/collect.ts']), textOf(JOBS));
    // Passed on: what the collector answered.
    expect([...new Set(unquoted(codes))]).toEqual(['answer.code']);
    same(INTAKE_RUN_CODES, quoted(codes));
  });

  it('the issues of a plan', () => {
    same(INTAKE_ISSUE_CODES, keys(ISSUE), keys(ISSUE_OF_SERVER));
  });

  it('the reasons of a conflict, those made of a state by the values of the state', () => {
    const all = [...new Set(reasonsOf(textOf([...STORES, ...CALLS, ...JOBS])))];
    const made = all.filter((reason) => reason.endsWith('_<state>'));
    expect(made.sort()).toEqual(['object_<state>', 'project_<state>']);
    const states = [
      ...keys(PROJECT)
        .filter((state) => state !== 'open')
        .map((state) => `project_${state}`),
      ...keys(OBJECT).map((state) => `object_${state}`),
    ];
    const words = [...all.filter((reason) => !made.includes(reason)), ...states];
    same(INTAKE_CONFLICT_REASONS, answered(words, NOT_ANSWERED.reasons));
  });

  it('the refusals of an input', () => {
    const text = textOf([...STORES, ...CALLS, ...JOBS]);
    same(INTAKE_VALIDATION_CODES, answered(refusedIn(text), NOT_ANSWERED.refusals));
    // Every other refusal takes its code from a list read above, or is a plan's.
    const others = callsOf(text, 'new ValidationError').filter((given) => !/code: '/.test(given));
    expect([...new Set(others)].sort()).toEqual([
      '[{ path, code }]',
      'issues',
      'wrong.map(({ path, code }) => ({ path, code }))',
    ]);
  });

  it('what a turn of the model dropped', () => {
    same(INTAKE_DROP_CODES, keys(DROP), keys(DROP_OF_TURN));
  });

  it('what `intake.plan.suggest` asks and cannot', () => {
    same(INTAKE_ASK_CODES, keys(ASK));
    same(INTAKE_CANNOT_CODES, keys(CANNOT));
    // `suggest.ts` passes on what `proposeField` says, and there each of them is really said.
    expect(textOf(['intake/suggest.ts'])).toMatch(/\bproposeField\(/);
    const rules = stripped(
      readFileSync(join(SRC, '../../intake/src/propose.ts'), 'utf8').split(
        'export function newFieldKey',
      )[1] as string,
    );
    // `none` is `ask('options')` or `cannot` of its argument; `isLong` picks one of two words.
    same(INTAKE_ASK_CODES, found(rules, /\bask\('([a-z_]+)'\)/g));
    same(INTAKE_CANNOT_CODES, found(rules, /\bcannot\('([a-z_]+)'\)/g, /\bnone\('([a-z_]+)'\)/g));
  });
});

describe('a new word in the server', () => {
  it('is seen in every place where one stands', () => {
    expect(reasonsOf("throw new IntakeConflictError('brand_new');")).toEqual(['brand_new']);
    expect(reasonsOf('throw new IntakeConflictError(`run_$' + '{run.state}`);')).toEqual([
      'run_<state>',
    ]);
    expect(reasonsOf('throw new IntakeConflictError(reason);')).toEqual(['unread: reason']);
    const refusals = [
      "throw new ValidationError([{ path: 'name', code: 'new_a' }]);",
      'return [{ path: `open.$' + "{n}`, code: 'new_b' }];",
      "if (!ok) throw refuse('size', 'new_c');",
      "if (!ok) throw refusal('to.fieldKey', 'new_i');",
      "check('setsOff', new Set(setsOff).size === setsOff.length, 'new_d');",
    ];
    expect(refusedIn(refusals.join('\n')).sort()).toEqual([
      'new_a',
      'new_b',
      'new_c',
      'new_d',
      'new_i',
    ]);
    const jobs = "return endRun(ctx, run, {\n  state: 'failed',\n  code: 'new_e',\n});";
    const collect =
      "return failSource(ctx, source, 'new_f');\nreturn { state: 'failed', code: 'new_g' };";
    expect(quoted(runCodesIn("return { state: 'stopped', code: 'new_h' };", jobs))).toEqual([
      'new_h',
      'new_e',
    ]);
    expect(quoted(sourceCodesIn(collect)).sort()).toEqual(['new_f', 'new_g']);
  });
});
