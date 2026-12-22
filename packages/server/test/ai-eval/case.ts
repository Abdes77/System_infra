// The case of the evaluation set (design part 13, 2.20 and 4.2): one JSON file under
// `cases/<task>/`, read with a strict schema. `{{name}}` in any string is a fact of the seeded
// world (`world.ts`), filled before the case runs; `{{last}}` is left to the stand-in. No vitest
// import: the evaluation's command-line runner (tsx) and the planner's check load this file too.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

/** The most model turns of one question (`MAX_STEPS` of `procedures/ai.ts`). */
const MAX_STEPS = 6;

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
const partKinds = z.array(z.enum(['text', 'record', 'table', 'chart'])).default([]);

const caseFields = z.strictObject({
  id: z.string().regex(/^chat\.[a-z0-9-]+$/),
  task: z.literal('chat'),
  kind: z.enum(['quality', 'permission', 'injection', 'canary']),
  as: z.enum(['owner', 'manager', 'sales']),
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
export const evalCaseSchema = caseFields.superRefine((c, issues) => {
  if (c.via === 'converse') return;
  for (const name of ['partsInclude', 'partsNone'] as const) {
    if (c.expect[name].length === 0) continue;
    issues.addIssue({
      code: 'custom',
      path: ['expect', name],
      message: `${name} needs "via": "converse"`,
    });
  }
});

export type EvalCase = z.output<typeof evalCaseSchema>;
export type EvalKind = EvalCase['kind'];
export type EvalRole = EvalCase['as'];
export type StandInStep = z.output<typeof standInStepSchema>;

/**
 * The cases of a task (`cases/<task>/*.json`, sorted by file name), each checked against the
 * schema; a file that does not match, a repeated id or a repeated last turn (the stand-in matches
 * on it) throws naming the file.
 */
export function loadCases(task: string): EvalCase[] {
  if (!/^[a-z0-9.-]+$/.test(task)) throw new Error(`loadCases: bad task name "${task}"`);
  const dir = join(import.meta.dirname, 'cases', task);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort();
  const cases: EvalCase[] = [];
  const ids = new Set<string>();
  const lastTurns = new Set<string>();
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
    const last = (c.turns.at(-1) as string).toLowerCase();
    if (lastTurns.has(last)) throw new Error(`loadCases: ${task}/${file} repeats a last turn`);
    ids.add(c.id);
    lastTurns.add(last);
    cases.push(c);
  }
  return cases;
}
