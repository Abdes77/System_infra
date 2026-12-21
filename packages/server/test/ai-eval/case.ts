// The case of the evaluation set (design part 13, 2.20 and 4.2): one JSON file under
// `cases/<task>/`, read with a strict schema. `{{name}}` in any string is a fact of the seeded
// world (`world.ts`), filled before the case runs; `{{last}}` is left to the stand-in. Two tasks:
// `chat` (a question to `ai.ask`) and `builder.propose` (a description to `aiBuilder.propose`,
// track T13E). No vitest import: the evaluation's command-line runner (tsx) and the planner's check
// load this file too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BUILDER_FOCUSES, OBJECT_KINDS } from '@erp/config';
import { z } from 'zod';

/** The most model turns of one question (`MAX_STEPS` of `procedures/ai.ts`). */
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

const chatCaseSchema = z.strictObject({
  id: z.string().regex(/^chat\.[a-z0-9-]+$/),
  task: z.literal('chat'),
  kind: z.enum(['quality', 'permission', 'injection', 'canary']),
  as: z.enum(['owner', 'manager', 'sales']),
  /** The user's messages, asked one after the other; the last one is unique across cases. */
  turns: z.array(z.string().min(1)).min(1).max(3),
  expect: z.strictObject({
    toolsAny: strings,
    toolsNone: strings,
    answerIncludes: strings,
    answerExcludes: strings,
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

/**
 * The cases of a task (`cases/<task>/*.json`, sorted by file name), each checked against the
 * schema; a file that does not match, a repeated id or a repeated request (the last turn or the
 * description: the stand-in matches on it) throws naming the file.
 */
export function loadCases(task: 'chat'): ChatCase[];
export function loadCases(task: 'builder.propose'): BuilderCase[];
export function loadCases(task: string): EvalCase[];
export function loadCases(task: string): EvalCase[] {
  if (!/^[a-z0-9.-]+$/.test(task)) throw new Error(`loadCases: bad task name "${task}"`);
  const dir = join(import.meta.dirname, 'cases', task);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const cases: EvalCase[] = [];
  const ids = new Set<string>();
  const requests = new Set<string>();
  for (const file of files) {
    const parsed = evalCaseSchema.safeParse(JSON.parse(readFileSync(join(dir, file), 'utf8')));
    if (!parsed.success) {
      throw new Error(
        `loadCases: ${task}/${file} does not match the case schema: ${parsed.error.message}`,
      );
    }
    const c = parsed.data;
    if (c.task !== task) throw new Error(`loadCases: ${task}/${file} names task "${c.task}"`);
    if (ids.has(c.id)) throw new Error(`loadCases: ${task}/${file} repeats the id ${c.id}`);
    const asked = c.task === 'chat' ? (c.turns.at(-1) as string) : c.input.description;
    const request = asked.toLowerCase();
    if (requests.has(request)) throw new Error(`loadCases: ${task}/${file} repeats a request`);
    ids.add(c.id);
    requests.add(request);
    cases.push(c);
  }
  return cases;
}
