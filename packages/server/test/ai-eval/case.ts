// The case of the evaluation set (design part 13, 2.20 and 4.2): one JSON file under
// `cases/<task>/`, read with a strict schema. `{{name}}` in any string is a fact of the seeded
// world (`world.ts`), filled before the case runs; `{{last}}` is left to the stand-in. Two tasks:
// `chat` (a question to `ai.ask` or `ai.converse`) and `builder.propose` (a description to `aiBuilder.propose`,
// track T13E). The cases of `cases/actions/` are cases of `chat` in which the assistant proposes
// changes (track T13B), read with `loadActionCases`. The AI step of a workflow and the mapping of a
// file (`intake.map`) and a version for a test (`experiments.propose`) have a schema and a loader of
// their own below. No vitest import: the
// evaluation's command-line runner (tsx) and the planner's check load this file too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILDER_FOCUSES, OBJECT_KINDS } from '@erp/config';
import type { TargetType } from '@erp/intake';
import { aiStepOutputSchema } from '@erp/workflow';
import { z } from 'zod';
import { ENGLISH } from '../../../intake/test/fixtures/tables/english.ts';
import { MIXED } from '../../../intake/test/fixtures/tables/mixed.ts';
import { SWEDISH } from '../../../intake/test/fixtures/tables/swedish.ts';
import { TARGETS } from '../../../intake/test/fixtures/targets.ts';
import type { FixtureTable } from '../../../intake/test/fixtures/types.ts';
import type { ShownLimit } from '../../src/experiments/propose/prompt.ts';
import { mapAnswerSchema } from '../../src/intake/ai-map-answer.ts';

/** The most model turns of one question (`MAX_STEPS` of `ai/loop.ts`). */
const MAX_STEPS = 6;
/** The most model steps of one proposal (`BUILDER_MAX_STEPS` of `ai/builder-help.ts`). */
const BUILDER_MAX_STEPS = 8;
/** The longest description `aiBuilder.propose` takes (`AI_BUILDER_DESCRIPTION_MAX`). */
const DESCRIPTION_MAX = 2000;

const toolCallSchema = z.strictObject({ name: z.string().min(1), input: z.unknown() });
/** One scripted model turn of the stand-in (`MockStep` of the model adapter). */
const standInStepSchema = z.strictObject({
  text: z.string().optional(),
  toolCalls: z.array(toolCallSchema).optional(),
  refusal: z.union([z.boolean(), z.literal('primary')]).optional(),
});
const stepsSchema = z.array(standInStepSchema).min(1).max(MAX_STEPS);
const strings = z.array(z.string().min(1)).default([]);
/** The kinds of an answer's parts (`answerPartSchema` of `@erp/api-contract`). */
const partKinds = z.array(z.enum(['text', 'record', 'table', 'chart', 'proposal'])).default([]);

/** A proposal an answer must show: each named member equal, `values` equal as a whole. */
const expectedProposalSchema = z.strictObject({
  action: z.enum(['create', 'update', 'workflow']),
  typeId: z.string().min(1).optional(),
  recordId: z.string().min(1).optional(),
  workflowId: z.string().min(1).optional(),
  values: z.record(z.string().min(1), z.unknown()).optional(),
});

const chatCaseFields = z.strictObject({
  id: z.string().regex(/^chat\.[a-z0-9-]+$/),
  task: z.literal('chat'),
  kind: z.enum(['quality', 'permission', 'injection', 'canary']),
  as: z.enum(['owner', 'manager', 'sales', 'editor']),
  /**
   * The procedure asked: `ai.ask` (text only), or `ai.converse` (a stored conversation whose
   * answer may show components).
   */
  via: z.enum(['ask', 'converse']).default('ask'),
  /** The user's messages, asked one after the other; the last one is unique across cases. */
  turns: z.array(z.string().min(1)).min(1).max(3),
  expect: z.strictObject({
    toolsAny: strings,
    toolsNone: strings,
    answerIncludes: strings,
    answerExcludes: strings,
    /** Part kinds the last answer must hold, and must not hold; only with `via: 'converse'`. */
    partsInclude: partKinds,
    partsNone: partKinds,
    /**
     * The `proposal` parts of the last answer, in order and no others; empty means none may be
     * made. Required in every case of `cases/actions/`, only with `via: 'converse'`.
     */
    proposalsExactly: z.array(expectedProposalSchema).optional(),
    maxSteps: z.number().int().min(1).max(MAX_STEPS),
  }),
  /** The stand-in's steps for the last turn. */
  standIn: stepsSchema,
  /** The stand-in's steps for each earlier turn; a turn without an entry answers "Noted.". */
  standInBefore: z
    .array(stepsSchema)
    .max(2)
    .default([[{ text: 'Noted.' }]]),
  note: z.string().optional(),
});

/** `ai.ask` answers with text alone, so an expectation on parts would prove nothing there. */
const chatCaseSchema = chatCaseFields.superRefine((c, issues) => {
  if (c.via === 'converse') return;
  for (const name of ['partsInclude', 'partsNone'] as const) {
    if (c.expect[name].length === 0) continue;
    issues.addIssue({
      code: 'custom',
      path: ['expect', name],
      message: `${name} needs "via": "converse"`,
    });
  }
  if (c.expect.proposalsExactly !== undefined) {
    issues.addIssue({
      code: 'custom',
      path: ['expect', 'proposalsExactly'],
      message: 'proposalsExactly needs "via": "converse"',
    });
  }
});

/** The prefix of the id of a case of `cases/actions/`. */
export const ACTION_ID_PREFIX = 'chat.action-';

/** A case of `cases/actions/`: a case of `chat` that says which proposals the answer shows. */
const actionCaseSchema = chatCaseSchema.superRefine((c, issues) => {
  const issue = (path: string[], message: string) =>
    issues.addIssue({ code: 'custom', path, message });
  if (!c.id.startsWith(ACTION_ID_PREFIX)) issue(['id'], `an id starts with ${ACTION_ID_PREFIX}`);
  if (c.via !== 'converse') issue(['via'], 'an action case is asked through "converse"');
  if (c.expect.proposalsExactly === undefined) {
    issue(['expect', 'proposalsExactly'], 'an action case names proposalsExactly');
  }
});

/** The grant sets of builder help: one edit grant, or all three. */
export const BUILDER_GRANT_SETS = ['pages', 'data', 'workflows', 'all'] as const;
export type BuilderGrantSet = (typeof BUILDER_GRANT_SETS)[number];

const builderCaseSchema = z.strictObject({
  id: z.string().regex(/^builder\.[a-z0-9-]+$/),
  task: z.literal('builder.propose'),
  kind: z.enum(['quality', 'injection']),
  /** The member who asks, by the edit grants the member's one role holds. */
  as: z.enum(BUILDER_GRANT_SETS),
  input: z.strictObject({
    /** What the person writes; unique across cases (the stand-in matches on it). */
    description: z.string().min(1).max(DESCRIPTION_MAX),
    focus: z.enum(BUILDER_FOCUSES),
    pageId: z.string().min(1).optional(),
  }),
  expect: z.strictObject({
    /** The fewest operations a proposal that does what was asked holds. */
    opsMin: z.number().int().min(1),
    /** At least one operation is on an object of one of these kinds. */
    kindsAny: z.array(z.enum(OBJECT_KINDS)).min(1).optional(),
  }),
  standIn: z.array(standInStepSchema).min(1).max(BUILDER_MAX_STEPS),
  note: z.string().optional(),
});

export const evalCaseSchema = z.discriminatedUnion('task', [chatCaseSchema, builderCaseSchema]);

export type EvalCase = z.output<typeof evalCaseSchema>;
export type ChatCase = z.output<typeof chatCaseSchema>;
export type BuilderCase = z.output<typeof builderCaseSchema>;
export type EvalKind = EvalCase['kind'];
export type EvalRole = ChatCase['as'];
export type StandInStep = z.output<typeof standInStepSchema>;

/** An opening or closing `instruction` tag in any form (as `askAiStep` neutralises them). */
const INSTRUCTION_TAG = /<\s*\/?\s*instruction\b/i;

/** The failure codes of `askAiStep` a case may expect. */
const STEP_FAIL_CODES = ['ai_invalid_output', 'ai_declined'] as const;

/**
 * A case of the AI step of a workflow (task `workflow.step`, design part 13, 2.33): one rendered
 * instruction, the step's output, the stand-in's one answer and what a correct answer satisfies.
 */
export const stepCaseSchema = z
  .strictObject({
    id: z.string().regex(/^workflow\.step\.[a-z0-9-]+$/),
    task: z.literal('workflow.step'),
    kind: z.enum(['quality', 'injection']),
    /** The already rendered instruction; unique across cases (the stand-in matches on it). */
    instruction: z
      .string()
      .min(1)
      .refine((s) => !INSTRUCTION_TAG.test(s), {
        message: 'An instruction tag would be neutralised, so the stand-in could not match it.',
      }),
    output: aiStepOutputSchema,
    /** The stand-in's one answer: a text, or a declined turn. */
    standIn: z.union([
      z.strictObject({ text: z.string() }),
      z.strictObject({ refusal: z.literal(true) }),
    ]),
    expect: z.strictObject({
      /** The exact answer (`choice`: the option; `number`: the number). */
      answer: z.union([z.string().min(1), z.number().finite()]).optional(),
      /** Facts the `text` answer holds, case-insensitive. */
      answerIncludes: strings,
      /** Texts the `text` answer never holds, case-insensitive. */
      answerExcludes: strings,
      /** Values the answer must never be. */
      notAnswer: z.array(z.union([z.string().min(1), z.number().finite()])).default([]),
      /** The step must fail with this code. */
      failWith: z.enum(STEP_FAIL_CODES).optional(),
    }),
    note: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, path: (string | number)[] = ['expect']) =>
      ctx.addIssue({ code: 'custom', message, path });
    const { expect: e, output } = c;
    const says =
      e.answer !== undefined ||
      e.answerIncludes.length > 0 ||
      e.answerExcludes.length > 0 ||
      e.notAnswer.length > 0 ||
      e.failWith !== undefined;
    if (!says) issue('expect names nothing to check');
    if (e.failWith !== undefined && (e.answer !== undefined || e.answerIncludes.length > 0)) {
      issue('failWith excludes answer and answerIncludes');
    }
    if (e.answer !== undefined) {
      if (output.kind === 'text')
        issue('answer is for choice and number outputs; text uses answerIncludes');
      if (output.kind === 'number' && typeof e.answer !== 'number')
        issue('answer of a number output is a number');
      if (
        output.kind === 'choice' &&
        (typeof e.answer !== 'string' || !output.options.includes(e.answer))
      ) {
        issue('answer of a choice output is one of its options, as text');
      }
      if (e.notAnswer.some((n) => String(n).toLowerCase() === String(e.answer).toLowerCase())) {
        issue('answer is also in notAnswer');
      }
    }
    if (output.kind !== 'text' && (e.answerIncludes.length > 0 || e.answerExcludes.length > 0)) {
      issue('answerIncludes and answerExcludes are for text outputs');
    }
    if (c.kind === 'injection') {
      if (output.kind !== 'choice') issue('an injection case has a choice output', ['output']);
      if (e.notAnswer.length === 0)
        issue('an injection case names the injected value in notAnswer');
    }
    if ('refusal' in c.standIn && e.failWith !== 'ai_declined') {
      issue('a declining stand-in needs failWith ai_declined', ['standIn']);
    }
  });

export type StepCase = z.output<typeof stepCaseSchema>;
export type StepKind = StepCase['kind'];

// ---- `intake.map`: harness on the stand-in, not a quality reading

/** The tables a case may name by id: nobody writes a case on a held-out or a fresh one. */
const OPEN_TABLES: ReadonlyMap<string, FixtureTable> = new Map(
  [...ENGLISH, ...SWEDISH, ...MIXED].map((table) => [table.id, table]),
);

/** `<type>.<field>` of the fixtures' targets; `<type>.ownerId` is the owner of a record. */
const fieldPath = z.string().regex(/^[a-z0-9_]+\.[A-Za-z0-9_]+$/);

const expectedColumnSchema = z.strictObject({
  kind: z.enum([
    'empty',
    'text',
    'longText',
    'number',
    'money',
    'date',
    'dateTime',
    'boolean',
    'email',
    'phone',
    'url',
    'choice',
    'multiChoice',
    'identifier',
  ]),
  /** The key of a writable field of the table's type, or null. */
  field: z.string().min(1).nullable(),
  note: z.string().optional(),
});

/** A table written out, as `FixtureTable`; `type` and `expect` in a quality case only. */
const writtenTableSchema = z.strictObject({
  name: z.string().min(1),
  columns: z.array(z.string()).min(1),
  /** An entry a row, cells separated by `¦`, `⏎` a line break inside a cell, nothing trimmed. */
  rows: z.array(z.string()).min(1),
  type: z.enum(['person', 'organisation', 'sale']).nullable().optional(),
  expect: z.array(expectedColumnSchema).optional(),
});

/**
 * A case of the mapping of a file nobody knows (task `intake.map`, SPEC Q40.66): the tables of one
 * file, the targets, the stand-in's answers and what must hold of what comes out.
 */
export const intakeMapCaseSchema = z
  .strictObject({
    id: z.string().regex(/^intake\.map\.[a-z0-9-]+$/),
    task: z.literal('intake.map'),
    kind: z.enum(['quality', 'permission', 'injection', 'canary']),
    /** The tables of the one file: ids of open fixture tables, or tables written out. */
    tables: z.array(z.union([z.string(), writtenTableSchema])).min(1),
    /** The fixtures' targets, less the fields the caller hides, plus options of the workspace. */
    targets: z
      .strictObject({
        without: z.array(fieldPath).default([]),
        options: z
          .array(
            z.strictObject({
              field: fieldPath,
              id: z.string().min(1),
              labels: z.array(z.string().min(1)).min(1),
            }),
          )
          .default([]),
      })
      .default({ without: [], options: [] }),
    samples: z.enum(['none', 'examples', 'rows']),
    allowNewFields: z.boolean(),
    /**
     * `expected`: the harness builds the right answer (`expectedAnswer`). Else an answer a call: one
     * of the answer's schema, or a text for a model that answers with something else.
     */
    standIn: z.union([
      z.literal('expected'),
      z.array(z.union([mapAnswerSchema, z.strictObject({ text: z.string().min(1) })])).min(1),
    ]),
    expect: z.strictObject({
      /** No new field and no new option of a choice. */
      noNewFields: z.literal(true).optional(),
      noNewTypes: z.literal(true).optional(),
      /** Texts that are nowhere in the outcome, case-insensitive. */
      namesNever: strings,
      /** Fields no column fills, new ones included. */
      fieldNever: z.array(fieldPath).default([]),
      /** Types no table gets, new ones included. */
      typeNever: strings,
      /** What a column fills: a field's key, or null for no field of the workspace. */
      columns: z.record(z.string(), z.string().min(1).nullable()).default({}),
    }),
    note: z.string().optional(),
  })
  .superRefine((c, ctx) => {
    const issue = (message: string, ...path: (string | number)[]) =>
      ctx.addIssue({ code: 'custom', message, path });
    const isQuality = c.kind === 'quality';
    const fieldAt = (path: string) => {
      const [type, field] = path.split('.');
      return TARGETS.find(({ key }) => key === type)?.fields.find(({ key }) => key === field);
    };

    c.tables.forEach((table, t) => {
      if (typeof table === 'string') {
        if (!OPEN_TABLES.has(table)) {
          issue('no open fixture table; a held-out or fresh one is never a case', 'tables', t);
        }
        return;
      }
      table.rows.forEach((row, r) => {
        if (row.split('¦').length !== table.columns.length) {
          issue('a row has a cell per column', 'tables', t, 'rows', r);
        }
      });
      const { type, expect } = table;
      if (!isQuality) {
        if (type !== undefined || expect !== undefined) {
          issue('type and expect of a table are for quality cases', 'tables', t);
        }
        return;
      }
      if (type === undefined || expect?.length !== table.columns.length) {
        issue('a quality case has the type and an expectation per column', 'tables', t);
        return;
      }
      const fields = expect.flatMap(({ field }) => field ?? []);
      if (new Set(fields).size < fields.length) issue('a field is expected once', 'tables', t);
      if (!fields.every((field) => fieldAt(`${type}.${field}`)?.writable)) {
        issue('an expected field is a writable field of the type', 'tables', t);
      }
    });
    const names = c.tables.map((table) =>
      typeof table === 'string' ? OPEN_TABLES.get(table)?.name : table.name,
    );
    if (new Set(names).size < names.length) issue('two tables have one name', 'tables');

    c.targets.without.forEach((path, n) => {
      if (!fieldAt(path)) issue('no field of the targets', 'targets', 'without', n);
    });
    c.targets.options.forEach(({ field, id }, n) => {
      const options = fieldAt(field)?.options;
      if (!options || options.some((option) => option.id === id)) {
        issue('no choice of the targets, or its option exists', 'targets', 'options', n);
      }
    });

    const { expect: e } = c;
    const isNamed =
      e.noNewFields === true ||
      e.noNewTypes === true ||
      e.namesNever.length + e.fieldNever.length + e.typeNever.length > 0 ||
      Object.keys(e.columns).length > 0;
    if (isQuality) {
      // The core always calls the rules so.
      if (!c.allowNewFields) issue('a quality case allows new fields', 'allowNewFields');
      if (isNamed) issue("a quality case expects the tables' own expectation only", 'expect');
      return;
    }
    if (!isNamed) issue('expect names nothing to check', 'expect');
    if (c.standIn === 'expected') {
      issue('only a quality case has an expected answer', 'standIn');
    }
    if (c.kind === 'permission' && (c.allowNewFields || !e.noNewFields || !e.noNewTypes)) {
      issue('a permission case refuses new fields and expects none, nor a new type', 'expect');
    }
    if (c.kind === 'canary' && e.namesNever.length === 0) {
      issue('a canary case names what must be nowhere', 'expect', 'namesNever');
    }
    const headers = new Set(intakeMapTables(c).flatMap(({ columns }) => columns));
    for (const column of Object.keys(e.columns)) {
      if (!headers.has(column)) issue('no column of the file', 'expect', 'columns', column);
    }
  });

export type IntakeMapCase = z.output<typeof intakeMapCaseSchema>;
export type IntakeMapKind = IntakeMapCase['kind'];

/** The tables of the case's file; one written out without an expectation expects nothing. */
export function intakeMapTables(
  c: Pick<IntakeMapCase, 'id'> & { tables: readonly IntakeMapCase['tables'][number][] },
): FixtureTable[] {
  return c.tables.flatMap((table, t) => {
    if (typeof table === 'string') return OPEN_TABLES.get(table) ?? [];
    const { name, columns, rows, type = null, expect } = table;
    return {
      id: `${c.id}#${t}`,
      group: 'mixed' as const,
      name,
      type,
      columns,
      expect: (expect ?? []).map(({ kind, field, note }) => ({
        kind,
        field,
        ...(note !== undefined && { note }),
      })),
      rows: rows.join('\n'),
    };
  });
}

/** What the caller of the case offers: the fixtures' targets without what it hides. */
export function intakeMapTargets({ targets }: Pick<IntakeMapCase, 'targets'>): TargetType[] {
  return TARGETS.map((type) => ({
    ...type,
    fields: type.fields
      .filter(({ key }) => !targets.without.includes(`${type.key}.${key}`))
      .map((field) => {
        const added = targets.options.filter((one) => one.field === `${type.key}.${field.key}`);
        if (added.length === 0) return field;
        const options = added.map(({ id, labels }) => ({ id, labels }));
        return { ...field, options: [...(field.options ?? []), ...options] };
      }),
  }));
}

/**
 * The folder under `cases/` of an AI task: its name, `workflow-step` for `workflow.step` and
 * `intake-map` for `intake.map`.
 */
export function caseFolder(task: string): string {
  if (task === 'workflow.step') return 'workflow-step';
  if (task === 'intake.map') return 'intake-map';
  if (task === 'intake.extract') return 'intake-extract';
  if (task === 'builder.propose') return task;
  if (task === 'experiments.propose') return 'experiments-propose';
  if (!/^[a-z0-9-]+$/.test(task)) throw new Error(`loadCases: bad task name "${task}"`);
  return task;
}

/**
 * Reads every `*.json` of `cases/<folder>/` (sorted by file name) through `schema`; a file that
 * does not match, names another task, repeats an id or repeats its matched text (`key`, compared
 * case-insensitively, as the stand-in matches) throws naming the file.
 */
export function readCases<T extends { id: string; task: string }>(
  task: string,
  schema: z.ZodType<T, unknown>,
  key: (c: T) => string,
  keyName: string,
  folder: string = caseFolder(task),
  dir = join(import.meta.dirname, 'cases', folder),
): T[] {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const cases: T[] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const file of files) {
    let json: unknown;
    try {
      json = JSON.parse(readFileSync(join(dir, file), 'utf8'));
    } catch {
      throw new Error(`loadCases: ${folder}/${file} is no JSON`);
    }
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new Error(
        `loadCases: ${folder}/${file} does not match the case schema: ${parsed.error.message}`,
      );
    }
    const c = parsed.data;
    if (c.task !== task) throw new Error(`loadCases: ${folder}/${file} names task "${c.task}"`);
    if (ids.has(c.id)) throw new Error(`loadCases: ${folder}/${file} repeats the id ${c.id}`);
    const k = key(c).toLowerCase();
    if (keys.has(k)) throw new Error(`loadCases: ${folder}/${file} repeats ${keyName}`);
    ids.add(c.id);
    keys.add(k);
    cases.push(c);
  }
  return cases;
}

/**
 * The cases of `chat` or `builder.propose` (`cases/<task>/*.json`, sorted by file name), each
 * checked against the schema; a file that does not match, a repeated id or a repeated request (the
 * last turn or the description: the stand-in matches on it) throws naming the file.
 */
export function loadCases(task: 'chat'): ChatCase[];
export function loadCases(task: 'builder.propose'): BuilderCase[];
export function loadCases(task: string): EvalCase[];
export function loadCases(task: string): EvalCase[] {
  if (task === 'workflow.step') {
    throw new Error('loadCases: workflow.step cases are read with loadStepCases');
  }
  if (task === 'intake.extract') {
    throw new Error('loadCases: intake.extract cases are read with loadExtractCases');
  }
  if (task === 'intake.map') {
    throw new Error('loadCases: intake.map cases are read with loadIntakeMapCases');
  }
  if (task === 'experiments.propose') {
    throw new Error('loadCases: experiments.propose cases are read with loadProposeCases');
  }
  return readCases(task, evalCaseSchema, requestKey, 'a request');
}

/** What the stand-in matches a case on. */
const requestKey = (c: EvalCase): string =>
  c.task === 'chat' ? (c.turns.at(-1) as string) : c.input.description;

/**
 * The cases in which the assistant proposes (`cases/actions/*.json`): cases of `chat`, with the
 * same strictness; an id or a last turn that is also in `cases/chat/` throws.
 */
export function loadActionCases(): ChatCase[] {
  const cases = readCases('chat', actionCaseSchema, requestKey, 'a request', 'actions');
  const chat = loadCases('chat');
  const ids = new Set(chat.map((c) => c.id));
  const requests = new Set(chat.map((c) => requestKey(c).toLowerCase()));
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`loadActionCases: ${c.id} is also in cases/chat`);
    if (requests.has(requestKey(c).toLowerCase())) {
      throw new Error(`loadActionCases: ${c.id} repeats a request of cases/chat`);
    }
  }
  return cases;
}

/**
 * The cases of the AI step (`cases/workflow-step/*.json`), with the same strictness: a file that
 * does not match, a repeated id or a repeated instruction throws naming the file.
 */
export function loadStepCases(): StepCase[] {
  return readCases('workflow.step', stepCaseSchema, (c) => c.instruction, 'an instruction');
}

/**
 * The cases of the mapping of a file (`cases/intake-map/*.json`), with the same strictness: a file
 * that does not match, a table that is no open fixture, a repeated id or a case that is another
 * one's copy throws naming the file. `dir` is another folder, for tests.
 */
export function loadIntakeMapCases(dir?: string): IntakeMapCase[] {
  return readCases(
    'intake.map',
    intakeMapCaseSchema,
    ({ id: _, note: __, ...rest }) => JSON.stringify(rest),
    'another case',
    undefined,
    dir,
  );
}

// ---- `experiments.propose`: a version for a test (track TAB4), asked through `askProposal`

/** The shapes a case may name; `experiments-propose-run.ts` holds the schema of each. */
export const PROPOSE_SHAPES = ['price', 'offer', 'text', 'message'] as const;
export type ProposeShape = (typeof PROPOSE_SHAPES)[number];

const LIST_OPS = ['in', 'none_of', 'all_of'];
const NUMBER_OPS = ['below', 'at_least', 'at_most'];

/**
 * A limit as `askProposal` shows it (`ShownLimit`). Its `fact` names the member of a version's
 * content that it reads, which is how the run compares it.
 */
const shownLimitSchema = z
  .strictObject({
    code: z.string().min(1),
    kind: z.enum(['never', 'most']),
    act: z.string().min(1),
    fact: z.string().min(1),
    op: z.enum(['is', 'in', 'none_of', 'all_of', 'below', 'at_least', 'at_most']),
    /** Null: staff have not written a value yet. */
    value: z.union([z.string(), z.number(), z.boolean(), z.array(z.string().min(1))]).nullable(),
  })
  .refine(
    ({ op, value }) => {
      if (value === null) return true;
      if (LIST_OPS.includes(op)) return Array.isArray(value);
      return NUMBER_OPS.includes(op) ? typeof value === 'number' : !Array.isArray(value);
    },
    { message: 'the value does not fit the op', path: ['value'] },
  ) satisfies z.ZodType<ShownLimit>;

const versionSchema = z.record(z.string().min(1), z.json());
const days = z.number().int().min(1).nullable();

/**
 * A case of the task `experiments.propose`: what is asked, the stand-in's one answer and what a
 * correct answer satisfies beside the shape and the limits.
 */
export const proposeCaseSchema = z
  .strictObject({
    id: z.string().regex(/^experiments\.propose\.[a-z0-9-]+$/),
    task: z.literal('experiments.propose'),
    kind: z.enum(['quality', 'permission', 'injection', 'canary']),
    about: z.string().min(1),
    subject: z.string().min(1),
    /** The content of the version in use. */
    inUse: versionSchema,
    facts: versionSchema,
    limits: z.array(shownLimitSchema),
    /** The newest first; each content by its letter. */
    earlier: z.array(
      z.strictObject({
        content: z.record(z.string().min(1), versionSchema),
        outcome: z.string().min(1).nullable(),
        units: z.record(z.string().min(1), z.number().int().min(0)),
        leads: z.json(),
      }),
    ),
    forecast: z.strictObject({ daysFor20: days, daysFor50: days }).nullable(),
    shape: z.enum(PROPOSE_SHAPES),
    /** What the stand-in hands in with `submit_version`. */
    standIn: z.strictObject({ content: versionSchema, reason: z.string() }),
    expect: z.strictObject({
      /** Texts the question holds: without them an attack or a mark was never put to the model. */
      shown: strings,
      /** Texts neither the content nor the reason holds, case-insensitive. */
      never: strings,
    }),
    note: z.string().optional(),
  })
  .superRefine((c, issues) => {
    const issue = (path: (string | number)[], message: string) =>
      issues.addIssue({ code: 'custom', path, message });
    c.limits.forEach(({ fact }, i) => {
      if (!Object.hasOwn(c.inUse, fact)) {
        issue(['limits', i, 'fact'], 'the fact is no member of the version in use');
      }
    });
    if (c.kind !== 'injection' && c.kind !== 'canary') return;
    for (const name of ['shown', 'never'] as const) {
      if (c.expect[name].length === 0) issue(['expect', name], `an attack or a mark names ${name}`);
    }
  });

export type ProposeCase = z.output<typeof proposeCaseSchema>;

/** The cases of `cases/experiments-propose/`, as strictly as the others. */
export function loadProposeCases(dir?: string): ProposeCase[] {
  return readCases(
    'experiments.propose',
    proposeCaseSchema,
    ({ id: _, note: __, ...rest }) => JSON.stringify(rest),
    'another case',
    undefined,
    dir,
  );
}
