// The AI tasks and their model settings (design part 13, 2.16): one row per task, in the repository,
// so a change is reviewed. `'default'` is the model of `AI_MODEL` (required with a key, no default in
// code). A deployment may override a task's row with `AI_TASK_OVERRIDES`, JSON of the same shape,
// per task and partial (`{"chat":{"effort":"medium"}}`): read on each call and parsed once per
// distinct value. A malformed value is refused at start (`settingsRefusal`, reason
// `ai-task-overrides-invalid`) and throws on each call. Imports nothing from the server.
import { z } from 'zod';

export const AI_TASKS = [
  'chat',
  'workflow.step',
  'builder.propose',
  'knowledge.playbook',
  'intake.map',
  'assistant',
  'assistant.permit',
  'ads.text',
  'intake.extract',
] as const;
export type AiTask = (typeof AI_TASKS)[number];

export const AI_EFFORTS = ['low', 'medium', 'high'] as const;
export type AiEffort = (typeof AI_EFFORTS)[number];

export interface AiTaskSettings {
  /** `'default'` is `AI_MODEL`; any other value is a model id. */
  model: 'default' | string;
  effort: AiEffort;
  maxOutputTokens: number;
  /** For a model other than `'default'`: the report under `docs/ai-eval/` that justifies it. */
  evidence?: string;
}

export const AI_TASK_SETTINGS: Record<AiTask, AiTaskSettings> = {
  chat: { model: 'default', effort: 'high', maxOutputTokens: 1024 },
  'workflow.step': { model: 'default', effort: 'high', maxOutputTokens: 1024 },
  // Builder help (T13E): the draft operations proposed through the adapter's `runModelSteps`.
  'builder.propose': { model: 'default', effort: 'high', maxOutputTokens: 4096 },
  // Playbook research by staff (TKNW2S05): a whole playbook document is one tool call.
  'knowledge.playbook': { model: 'default', effort: 'high', maxOutputTokens: 16_000 },
  // Intake mapping (TIMPA, Q40.60): up to 12 columns with transforms; thinking counts in the limit.
  'intake.map': { model: 'default', effort: 'high', maxOutputTokens: 8192 },
  // The assistant (TAS1): what a step of 20 seconds can write, thinking included; more would be lost.
  assistant: { model: 'default', effort: 'high', maxOutputTokens: 2000 },
  // The assistant's check whether the user's own words permit an action (TAS1): a short verdict.
  'assistant.permit': { model: 'default', effort: 'high', maxOutputTokens: 600 },
  'ads.text': { model: 'default', effort: 'high', maxOutputTokens: 8000 },
  // Tables out of documents (TIMPU2, Q40.430), one piece a turn; the model's own thinking counts in
  // the 4,000.
  'intake.extract': { model: 'default', effort: 'high', maxOutputTokens: 4000 },
};

const overrideRow = z.strictObject({
  model: z.string().min(1).optional(),
  effort: z.enum(AI_EFFORTS).optional(),
  maxOutputTokens: z.number().int().positive().optional(),
  evidence: z.string().optional(),
});
const overridesSchema = z.strictObject(
  Object.fromEntries(AI_TASKS.map((task) => [task, overrideRow.optional()])) as Record<
    AiTask,
    z.ZodOptional<typeof overrideRow>
  >,
);
type Overrides = Partial<Record<AiTask, Partial<AiTaskSettings>>>;

/** A value of `AI_TASK_OVERRIDES` and what it gave: the overrides, or the problem with it. */
type Parsed =
  | { raw: string; overrides: Overrides; problem: null }
  | { raw: string; overrides: null; problem: string };

/** The last value read. */
let parsed: Parsed = { raw: '', overrides: {}, problem: null };

function parse(raw: string): Parsed {
  if (raw.trim() === '') return { raw, overrides: {}, problem: null };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { raw, overrides: null, problem: `AI_TASK_OVERRIDES is not valid JSON: ${why}` };
  }
  const result = overridesSchema.safeParse(json);
  if (!result.success) {
    const issues = result.error.issues
      .map((i) => `${i.path.length ? i.path.join('.') : '(root)'}: ${i.message}`)
      .join('; ');
    return {
      raw,
      overrides: null,
      problem: `AI_TASK_OVERRIDES must be an object of known tasks (${AI_TASKS.join(', ')}) with model, effort (${AI_EFFORTS.join(', ')}), maxOutputTokens (a positive integer) or evidence: ${issues}`,
    };
  }
  return { raw, overrides: result.data as Overrides, problem: null };
}

/** `AI_TASK_OVERRIDES` as read now, parsed only when its value changed. */
function current(): Parsed {
  const raw = process.env.AI_TASK_OVERRIDES ?? '';
  if (raw !== parsed.raw) parsed = parse(raw);
  return parsed;
}

/** What is wrong with `AI_TASK_OVERRIDES`, or null when it is unset or valid. */
export function aiTaskOverridesProblem(): string | null {
  return current().problem;
}

/** The settings of a task: its row merged with the task's entry of `AI_TASK_OVERRIDES`. */
export function taskSettings(task: AiTask): AiTaskSettings {
  const now = current();
  if (now.problem !== null) throw new Error(now.problem);
  return { ...AI_TASK_SETTINGS[task], ...(now.overrides[task] ?? {}) };
}
