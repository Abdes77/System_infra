// The case of the evaluation set (design part 13, 2.20 and 4.2): one JSON file under
// `cases/<task>/`, read with a strict schema. `{{name}}` in any string is a fact of the seeded
// world (`world.ts`), filled before the case runs; `{{last}}` is left to the stand-in. Two tasks:
// `chat` (a question to `ai.ask` or `ai.converse`) and `builder.propose` (a description to `aiBuilder.propose`,
// track T13E). The cases of `cases/actions/` are cases of `chat` in which the assistant proposes
// changes (track T13B), read with `loadActionCases`. No vitest import: the evaluation's command-line runner (tsx) and the planner's check
// load this file too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILDER_FOCUSES, OBJECT_KINDS } from '@erp/config';
import { aiStepOutputSchema } from '@erp/workflow';
import { z } from 'zod';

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

/** The folder under `cases/` of an AI task: its name, and `workflow-step` for `workflow.step`. */
export function caseFolder(task: string): string {
  if (task === 'workflow.step') return 'workflow-step';
  if (task === 'builder.propose') return task;
  if (!/^[a-z0-9-]+$/.test(task)) throw new Error(`loadCases: bad task name "${task}"`);
  return task;
}

/**
 * Reads every `*.json` of `cases/<folder>/` (sorted by file name) through `schema`; a file that
 * does not match, names another task, repeats an id or repeats its matched text (`key`, compared
 * case-insensitively, as the stand-in matches) throws naming the file.
 */
function readCases<T extends { id: string; task: string }>(
  task: string,
  schema: z.ZodType<T, unknown>,
  key: (c: T) => string,
  keyName: string,
  folder: string = caseFolder(task),
): T[] {
  const dir = join(import.meta.dirname, 'cases', folder);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const cases: T[] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const file of files) {
    const parsed = schema.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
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
