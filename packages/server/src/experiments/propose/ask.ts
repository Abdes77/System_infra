// Asking the model for one version of one subject (track TAB4): one `runModelSteps` call, at most two
// requests, and an answer that fits the kind's shape or a code. What was spent is said in every case.
// Nothing here writes a row, reports or logs: the provider's error holds the request, so only a code
// of ours leaves this file.
import { checkTest, type Json } from '@erp/experiments';
import { canonicalJson } from '@erp/workflow/canonical';
import { APICallError, jsonSchema, type ToolSet, tool } from 'ai';
import type { ZodType } from 'zod';
import {
  type AiRoute,
  type ModelTurn,
  ModelUnavailableError,
  type ModelUsage,
  runModelSteps,
  stepsModelReady,
} from '../../adapters/model.ts';
import { dataLine } from '../../ai/prompt-data.ts';
import { unstorableText } from '../../storable-text.ts';
import { ExperimentError } from '../errors.ts';
import {
  type PromptInput,
  type ProposePrompt,
  proposePrompt,
  REASON_MOST,
  wellFormed,
} from './prompt.ts';

export interface AskInput extends PromptInput {
  /** Where the question is processed. It has no default: a tenant's never leaves its own route. */
  route: AiRoute;
  /** For both requests together. */
  timeoutMs: number;
  signal?: AbortSignal;
}

interface AskSpent {
  /** The requests that went out, the one that failed among them. */
  requests: number;
  /** Of all of them together; null when that of one is not known, or two models answered. */
  usage: ModelUsage | null;
  /** The model that answered; null when none did, or two. */
  model: string | null;
}

type FailureCode = 'unavailable' | 'timed_out' | 'stopped' | 'failed';

export type AskAnswer = (
  | { kind: 'written'; content: Json; reason: string }
  /** `shape`: no answer fitted. `too_long`: the version in use does not fit into a prompt. */
  | { kind: 'refused'; codes: string[] }
  | { kind: 'failed'; code: FailureCode }
) & { spent: AskSpent };

/** The requests that may go out for one question. */
const MOST_REQUESTS = 2;
/** One more than that, because the adapter lets no tool be called in the last step. */
const MOST_STEPS = MOST_REQUESTS + 1;
const MOST_PROBLEMS = 20;

const LAST_STEP_NOTE = 'No tool can be called any more. Answer with the word: done.';

/** Thrown before a request that may not go out. */
class NoMoreRequests extends Error {}

// ---------- the answer ----------

interface Problem {
  path: readonly PropertyKey[];
  code: string;
}
type Version = { content: Json; reason: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The texts and keys the database cannot store. */
function unstorable(value: unknown, path: readonly PropertyKey[]): Problem[] {
  if (typeof value === 'string') return unstorableText(value) ? [{ path, code: 'characters' }] : [];
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, member]) => {
    const at = [...path, Array.isArray(value) ? Number(key) : key];
    return [
      ...(unstorableText(key) ? [{ path: at, code: 'characters' }] : []),
      ...unstorable(member, at),
    ];
  });
}

/** Where what the shape made of the content is not what was handed in. */
function changes(given: unknown, made: unknown, path: readonly PropertyKey[]): Problem[] {
  if (isRecord(given) && isRecord(made)) {
    return [...new Set([...Object.keys(given), ...Object.keys(made)])].flatMap((key) => {
      const at = [...path, key];
      if (!Object.hasOwn(made, key)) return [{ path: at, code: 'unknown_member' }];
      if (!Object.hasOwn(given, key)) {
        return made[key] === undefined ? [] : [{ path: at, code: 'required' }];
      }
      return changes(given[key], made[key], at);
    });
  }
  if (Array.isArray(given) && Array.isArray(made) && given.length === made.length) {
    return given.flatMap((entry, i) => changes(entry, made[i], [...path, i]));
  }
  return canonicalJson(given) === canonicalJson(made) ? [] : [{ path, code: 'other_value' }];
}

async function contentProblems(shape: ZodType, content: unknown): Promise<Problem[]> {
  const path = ['content'];
  // The engine's own rule for the content of a version, its greatest size included. It looks at the
  // content only in a list of two; what else is missing in this test is no matter here.
  const fault = checkTest({ versions: [{ content: null }, { content }] }).find(
    (p) => p.path === 'versions[1].content',
  );
  if (fault) return [{ path, code: fault.code }];
  const found = unstorable(content, path);
  const parsed = await shape.safeParseAsync(content);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const at = [...path, ...issue.path];
      if (issue.code !== 'unrecognized_keys') found.push({ path: at, code: issue.code });
      else for (const key of issue.keys) found.push({ path: [...at, key], code: 'unknown_member' });
    }
  } else if (canonicalJson(parsed.data) !== canonicalJson(content)) {
    const changed = changes(content, parsed.data, path);
    found.push(...(changed.length > 0 ? changed : [{ path, code: 'other_value' }]));
  }
  return found;
}

function reasonProblems(reason: unknown): Problem[] {
  const path = ['reason'];
  if (reason === undefined) return [{ path, code: 'required' }];
  if (typeof reason !== 'string') return [{ path, code: 'type' }];
  const found: Problem[] = unstorable(reason, path);
  if (reason.trim() === '' || [...reason].length > REASON_MOST)
    found.push({ path, code: 'length' });
  return found;
}

/** The version an input of the tool holds, or what is wrong with it. */
async function checked(
  shape: ZodType,
  input: Record<string, unknown>,
): Promise<Version | Problem[]> {
  const { content, reason, ...others } = input;
  const found = [
    ...Object.keys(others).map((key) => ({ path: [key], code: 'unknown_member' })),
    ...reasonProblems(reason),
  ];
  try {
    found.unshift(...(await contentProblems(shape, content)));
  } catch {
    // Nested too deep to be read, or a shape that throws. Its error may hold the content.
    found.unshift({ path: ['content'], code: 'unreadable' });
  }
  return found.length > 0 ? found : { content: content as Json, reason: reason as string };
}

function pathText(path: readonly PropertyKey[]): string {
  const text = path
    .map((key) => (typeof key === 'number' ? `[${key}]` : `.${String(key)}`))
    .join('')
    .slice(1);
  return wellFormed(dataLine(text).slice(0, 120));
}

/** What goes back to the model: paths and codes. */
const problemsText = (problems: readonly Problem[]): string =>
  [
    'The version does not fit. Correct these problems and hand in the whole version once more:',
    ...problems.slice(0, MOST_PROBLEMS).map(({ path, code }) => `- ${pathText(path)}: ${code}`),
    ...(problems.length > MOST_PROBLEMS ? ['- and more of the same'] : []),
  ].join('\n');

// ---------- the question ----------

interface Run {
  /** Requests that went out. */
  sent: number;
  /** Those that were answered, as finished steps. */
  turns: ModelTurn[];
  version: Version | null;
  /** Why no further request may go out, when time or the caller ended the question. */
  halted: 'stopped' | 'timed_out' | null;
}

const NOTHING: ModelUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** `lost`: a request went out whose cost nobody knows. */
function spentOf({ sent, turns }: Run, lost: boolean): AskSpent {
  const models = new Set(turns.map((turn) => turn.model));
  // The adapter turns a usage that is missing into zeros, and no request has an input of nothing.
  const isKnown = !lost && models.size <= 1 && turns.every((turn) => turn.usage.input > 0);
  const usage = turns.reduce(
    (sum, { usage: of }) => ({
      input: sum.input + of.input,
      output: sum.output + of.output,
      cacheRead: sum.cacheRead + of.cacheRead,
      cacheWrite: sum.cacheWrite + of.cacheWrite,
    }),
    NOTHING,
  );
  const [model = null] = models;
  return { requests: sent, usage: isKnown ? usage : null, model: models.size === 1 ? model : null };
}

/** The HTTP status of a provider's error, and nothing else of it. */
function statusOf(error: unknown): number | undefined {
  if (error instanceof ModelUnavailableError) return error.status;
  return APICallError.isInstance(error) ? error.statusCode : undefined;
}

/** Whether the provider refused the request; one answered with 200 that broke off was paid for. */
const isRefused = (error: unknown): boolean => (statusOf(error) ?? 0) >= 400;

function failureCode(error: unknown, halted: Run['halted']): FailureCode {
  if (halted !== null && !isRefused(error)) return halted;
  if (error instanceof ModelUnavailableError) return 'unavailable';
  // An error of the call without a status: no answer came.
  return APICallError.isInstance(error) && error.statusCode === undefined
    ? 'unavailable'
    : 'failed';
}

function toolsOf(prompt: ProposePrompt, shape: ZodType, run: Run): ToolSet {
  return {
    submit_version: tool({
      description: prompt.toolDescription,
      // It takes any object, so that `execute` sees the faults and names them.
      inputSchema: jsonSchema<Record<string, unknown>>(prompt.toolSchema, {
        validate: (value) =>
          isRecord(value)
            ? { success: true, value }
            : { success: false, error: new Error('not an object') },
      }),
      execute: async (input) => {
        const answer = await checked(shape, input);
        if (Array.isArray(answer)) return problemsText(answer);
        run.version ??= answer;
        return 'Accepted.';
      },
    }),
  };
}

/**
 * Asks the model for one version of the subject and a reason, and once more when the answer does not
 * fit. Whatever the model or the provider does is an answer, never a throw. Only a kind without
 * `propose` throws, before anything is asked.
 */
export async function askProposal(input: AskInput): Promise<AskAnswer> {
  const { kind, route, signal } = input;
  if (!kind.propose) {
    throw new ExperimentError('invalid', { issues: [{ path: 'kind.propose', code: 'required' }] });
  }
  const { shape } = kind.propose;
  const run: Run = { sent: 0, turns: [], version: null, halted: null };
  const failed = (code: FailureCode, lost = false): AskAnswer => ({
    kind: 'failed',
    code,
    spent: spentOf(run, lost),
  });
  const refused = (code: string): AskAnswer => ({
    kind: 'refused',
    codes: [code],
    spent: spentOf(run, false),
  });

  if (signal?.aborted) return failed('stopped');
  if (!stepsModelReady(route)) return failed('unavailable');
  const prompt = proposePrompt(input);
  if (prompt === null) return refused('too_long');

  // Made here and not by the adapter's `timeoutMs`, so that it can be asked before each request.
  const deadline = AbortSignal.timeout(input.timeoutMs);
  const haltedNow = () =>
    signal?.aborted ? 'stopped' : deadline.aborted ? 'timed_out' : (null as Run['halted']);
  /** Asked before every request: whether it may go out. One that may is counted. */
  const mayAsk = (): boolean => {
    // First: after the last answer nothing was left to stop, so an end that comes then is no failure.
    if (run.turns.length >= MOST_REQUESTS) return false;
    run.halted = haltedNow();
    if (run.halted !== null) return false;
    run.sent += 1;
    return true;
  };

  try {
    await runModelSteps({
      task: 'experiments.propose',
      route,
      system: prompt.system,
      messages: [{ role: 'user', content: prompt.user }],
      // Called before the first request of each run: after a refusal the adapter begins another run
      // on the fallback model without asking `stopWhen`, and that could be a third request.
      tools: () => {
        if (!mayAsk()) throw new NoMoreRequests();
        return toolsOf(prompt, shape, run);
      },
      maxSteps: MOST_STEPS,
      // Finished steps are counted, not calls of `execute`: the SDK does not call it for an input
      // that misses the schema of the tool.
      stopWhen: () => run.version !== null || !mayAsk(),
      onStep: (turn) => void run.turns.push(turn),
      lastStepNote: LAST_STEP_NOTE,
      // A retry inside the SDK is a request nobody counts.
      maxRetries: 0,
      abortSignal: deadline,
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (!(error instanceof NoMoreRequests)) {
      const isOpen = run.sent > run.turns.length;
      return failed(failureCode(error, haltedNow()), isOpen && !isRefused(error));
    }
  }
  if (run.version !== null) return { kind: 'written', ...run.version, spent: spentOf(run, false) };
  return run.halted === null ? refused('shape') : failed(run.halted);
}
