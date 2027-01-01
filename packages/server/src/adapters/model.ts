// Model adapter (SPEC R60; design part 13, 2.15 and 4.2): one model turn, in one shape for every
// caller. Live mode is on when ANTHROPIC_API_KEY or any of the four AI_BEDROCK_* route settings is
// set; then the turn goes to the provider through the Vercel AI SDK (`generateText`), and a route
// without its settings throws `ModelUnavailableError('route')` before any request. The default route
// is Anthropic: the model id comes from the task's settings (`ai/tasks.ts`; `'default'` is AI_MODEL,
// required then, no default in code), with the task's effort and output limit, and the system text
// and the last tool marked for prompt caching. The `eu` route (T13CS08, design part 13, 2.18) is the
// same `generateText` call with the AI SDK's Bedrock provider instead of the Anthropic one: model
// AI_BEDROCK_MODEL in AI_BEDROCK_REGION, which must be an EU region, never a `global.`, `us.` or
// `apac.` inference profile, with the endpoint, the region and the credentials given explicitly so
// no AWS_* variable is ever read. An `eu` call never falls back to the default route. Without any
// of those settings a scripted stand-in answers: it replays tool calls and texts from fixtures, so
// tests and a local run need no account. The fixtures come from `setMockFixtures` (tests of this
// process) and, only where APP_ENV is `development` or `test`, from the JSON file AI_STAND_IN_FILE
// names, read anew at each turn: so a browser test scripts the server that runs beside it.
//
// A turn the model declines (stop `refusal`) is asked once more, same input and route, of the
// fallback model when the route has one (design part 13, 2.17): `AI_FALLBACK_MODEL` on the default
// route, `AI_BEDROCK_FALLBACK_MODEL` (a Bedrock id under the same rules) on `eu`. A provider that
// is overloaded or out of reach after the SDK's own retries becomes
// `ModelUnavailableError('provider')`; any other error stays what it is.
//
// A caller may ask for a structured answer (`output`, the AI SDK's `Output.object`), set the turn's
// output limit and pass an abort signal (TEVLS01b); the evaluation package (`@erp/ai-evals`) binds
// `askModel` as its `ModelPort` without a wrapper, so a turn may name no task and then runs with
// `UNTASKED_SETTINGS` (AI_MODEL, effort high, 1,024 output tokens), on either route.
//
// `askModel` runs ONE turn and never executes a tool: the tools are declared without an
// `execute`, the caller (ai/loop.ts) runs them through the record store and calls again.
// Optional bounds (a forced tool, the output cap, a signal, a timeout, the SDK's retries) go to
// `generateText` as given; the mock ignores them.
//
// `runModelSteps` (QINB.42; owner, 14 December 2026: no own AI harness) is the other way: one
// AI SDK `generateText` call with tools that carry their own `execute` and `stopWhen:
// stepCountIs(maxSteps)`, so the SDK runs the steps, the tool calls and the retries; the last
// step may not call a tool, so a turn always ends with text. Its model is `modelHooks.languageModel`
// when a test set it, the Anthropic model of `AI_MODEL` with a key, and with no AI setting at all a
// stand-in built with the SDK's `MockLanguageModelV4` that answers the text of the fixtures above
// (a live default turn without a key is `route`, as `askModel`'s). It takes the same optional
// bounds as `askModel` (the output cap, signals, a timeout, the SDK's retries), and the same
// `route`: on `eu` its model is the eu route's Bedrock model (`bedrockModel`, the same settings
// and checks as an `askModel` turn), never the default route's (third closing merge).
//
// `runModelSteps` may name a task (T13ES02a, builder help): then it runs with what `askModel` gives
// a task — the task's model, effort and output limit, the system text marked for caching, a run
// whose last step was declined run once more from the start on the route's fallback model (fresh
// tools from the factory, usage of both counted), provider failures as `ModelUnavailableError` —
// gives each step as a `ModelTurn` with the prompt it was sent to `onStep` and to the test step
// listener, and its stand-in is the same replay as `askModel`'s (`scriptedStep`, `mockTurn`), tool
// calls included, read from the SDK's prompt. Without a task it is unchanged.
//
// The assistant's turns (TAS1S02a) need more of the SDK's loop, each an option that sends nothing when
// absent: a time per step, tools of a step one after another, an asynchronous `stopWhen`, a refusal
// given back instead of run again, a run that begins on the fallback model, and the prompt of a step
// that was cut off. `isTimeout` tells a time limit from every other end.
//
// A user message of `askModel` may carry pictures (`files`, TIMPU3S01; `model-files.ts`): they are
// checked before the first ask, on the stand-in too, and go out before the text as the AI SDK's
// file parts, the same on both routes. What such a turn throws is made anew without the request,
// and the test listener sees the files without their bytes. Without files nothing is different.
import { readFileSync } from 'node:fs';
import { createAnthropic } from '@ai-sdk/anthropic';
import {
  APICallError,
  type FinishReason,
  generateText,
  jsonSchema,
  type LanguageModel,
  type LanguageModelUsage,
  NoObjectGeneratedError,
  Output,
  RetryError,
  type ModelMessage as SdkMessage,
  type SystemModelMessage,
  stepCountIs,
  type ToolSet,
  tool,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';
import { type AiTask, type AiTaskSettings, taskSettings } from '../ai/tasks.ts';
import { checkFiles, cleanError, fileTokens, type ModelFile, TOO_LARGE } from './model-files.ts';

export type { ModelFile } from './model-files.ts';

/** A tool the model may call: its description and the Zod schema of its input. */
export interface ModelToolSpec {
  description: string;
  inputSchema: z.ZodType;
}
export type ModelTools = Readonly<Record<string, ModelToolSpec>>;

export interface ModelToolCall {
  id: string;
  name: string;
  input: unknown;
}
export interface ModelToolResult {
  id: string;
  name: string;
  /** JSON: the tool's answer, or `{ error, message }` when `isError`. */
  output: unknown;
  isError: boolean;
}

/** The conversation as the caller keeps it, independent of the provider. */
export type ModelMessage =
  | {
      role: 'user';
      content: string;
      /** Pictures shown before the text (`askModel` only): at most `MAX_FILES`, checked by `checkFiles`. */
      files?: readonly ModelFile[];
    }
  | { role: 'assistant'; content: string; toolCalls?: ModelToolCall[] }
  | { role: 'tool'; results: ModelToolResult[] };

/** Where a request is processed: the default provider, or the EU (T13CS08). */
export type AiRoute = 'default' | 'eu';

export interface AskModelInput {
  /**
   * The task whose settings the turn runs with. A turn without one (the evaluation package's
   * `ModelPort`, which binds `askModel` as it is: TEVLS01b) runs with `UNTASKED_SETTINGS`.
   */
  task?: AiTask;
  system: string;
  messages: readonly ModelMessage[];
  tools: ModelTools;
  route?: AiRoute;
  /** Forces the model to call this one tool (structured output); the model chooses when absent. */
  toolChoice?: { tool: string };
  /** Asks for a structured answer: the turn's `object` matches this schema (AI SDK `Output.object`). */
  output?: z.ZodType;
  /**
   * The most tokens the turn may write, instead of the task's (`maxOutputTokens` of its settings;
   * 1,024 for a turn without a task); never more than `MAX_OUTPUT_TOKENS_CAP`.
   */
  maxOutputTokens?: number;
  /** Cancels the turn (the caller's job or request ending). */
  abortSignal?: AbortSignal;
  /** Cancels the live request; combined with `abortSignal` and `timeoutMs` when several are given. */
  signal?: AbortSignal;
  /** Cancels the turn after this many milliseconds, besides `abortSignal` and `signal`. */
  timeoutMs?: number;
  /** Retries of the AI SDK on a failed call; the SDK's default when absent. */
  maxRetries?: number;
}

/** The tokens of one turn. `input` includes the cache reads and writes. */
export interface ModelUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

/** Why a turn ended: an answer, tool calls, the output limit, or the model declined. */
export type ModelStop = 'end' | 'tool_use' | 'max_tokens' | 'refusal';

/** One model turn: a text, tool calls, or both; what it cost, which model answered and why it ended. */
export interface ModelTurn {
  text: string;
  toolCalls: ModelToolCall[];
  /** Always `usage.input + usage.output`. */
  tokens: number;
  usage: ModelUsage;
  model: string;
  stop: ModelStop;
  /** The structured answer when the input named an `output` schema (never on a refusal). */
  object?: unknown;
}

export interface AskTextInput {
  task: AiTask;
  system: string;
  user: string;
  /** Instead of the task's output limit. */
  maxOutputTokens?: number;
  route?: AiRoute;
  /** Cancels the turn (the caller's job ending), as `askModel`'s `abortSignal`. */
  abortSignal?: AbortSignal;
}
/** One text answer without tools. */
export interface TextAnswer {
  text: string;
  tokens: number;
  usage: ModelUsage;
  model: string;
  stop: ModelStop;
}

/**
 * The ceiling of `maxOutputTokens`: a caller may ask for more than the default, not without end.
 * It admits the largest limit a caller asks for (the evaluation judge of `@erp/ai-evals`, 16,000).
 */
const MAX_OUTPUT_TOKENS_CAP = 16_000;

const NO_USAGE: ModelUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** The tokens of two asks added up. */
function addUsage(a: ModelUsage, b: ModelUsage): ModelUsage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
  };
}

/** The route cannot be used (not configured), or the provider is out of reach. */
export class ModelUnavailableError extends Error {
  readonly reason: 'route' | 'provider';
  /**
   * The usage spent before the failure: a declined first ask whose fallback ask then failed. Kept
   * split like a turn's, so the caller counts it as one (`countModelUsage`).
   */
  readonly usage: ModelUsage;
  /** Always `usage.input + usage.output`. */
  readonly tokens: number;
  /** The status the provider answered with; undefined when it gave none (out of reach). */
  readonly status: number | undefined;
  constructor(
    reason: 'route' | 'provider',
    message?: string,
    usage: ModelUsage = NO_USAGE,
    status?: number,
  ) {
    super(message ?? `model: the ${reason} is unavailable`);
    this.name = 'ModelUnavailableError';
    this.reason = reason;
    this.usage = usage;
    this.tokens = usage.input + usage.output;
    this.status = status;
  }
}

/** What a turn had spent when it failed with an error that has no `usage` of its own. */
const spentBefore = new WeakMap<object, ModelUsage>();

/**
 * The tokens known to be spent on a turn that failed: of a declined first ask whose fallback ask
 * then failed, whatever the failure was. Undefined when nothing is known; never an estimate.
 */
export function usageBefore(error: unknown): ModelUsage | undefined {
  if (error instanceof ModelUnavailableError) return error.tokens > 0 ? error.usage : undefined;
  return typeof error === 'object' && error !== null ? spentBefore.get(error) : undefined;
}

/**
 * Why the provider refused a request for what it is, so that the same request would fail again:
 * `too_large`, or `refused` for any other 4xx except a timeout, a conflict or a rate limit. Null for
 * every other error (an overloaded provider is `ModelUnavailableError`).
 */
export function requestRefusal(error: unknown): 'too_large' | 'refused' | null {
  if (!APICallError.isInstance(error)) return null;
  const status = error.statusCode;
  if (status === undefined || status < 400 || status > 499) return null;
  if (status === 408 || status === 409 || status === 429) return null;
  if (status === 413 || (status === 400 && TOO_LARGE.test(error.message))) return 'too_large';
  return 'refused';
}

/** One turn as the adapter runs it: `askModel`'s input, or `askText`'s as one user message. */
interface TurnRequest extends AskModelInput {
  /** `askText`: one text answer, no tools. */
  textOnly: boolean;
  /**
   * The end of `timeoutMs`, set once per turn by `runTurn`, so a refusal's fallback ask runs in what
   * is left of the turn's time rather than in a time of its own.
   */
  deadline?: AbortSignal;
  /**
   * A step of a `runModelSteps` run with a task (T13ES02a): without a matching fixture the stand-in
   * answers `STAND_IN_TEXT`, never the chat's default conversation (whose tools the run lacks).
   */
  steps?: boolean;
}

/**
 * The settings of a turn that names no task: the owner's rule for every task (`AI_MODEL`, effort
 * `high`) and the adapter's output limit of before the tasks (1,024). `AI_TASK_OVERRIDES` is per
 * task and does not reach it.
 */
const UNTASKED_SETTINGS: Readonly<AiTaskSettings> = {
  model: 'default',
  effort: 'high',
  maxOutputTokens: 1024,
};

/** The settings of a turn: its task's (with `AI_TASK_OVERRIDES`), or `UNTASKED_SETTINGS`. */
function turnSettings(task: AiTask | undefined): AiTaskSettings {
  return task === undefined ? UNTASKED_SETTINGS : taskSettings(task);
}

/** The files of a message; none for every message but a user's. */
const filesOf = (message: ModelMessage): readonly ModelFile[] =>
  message.role === 'user' ? (message.files ?? []) : [];

const hasFiles = (messages: readonly ModelMessage[]): boolean =>
  messages.some((message) => filesOf(message).length > 0);

// ---------- stand-in ----------

/**
 * One scripted turn: tool calls to make, or the final text. `{{last}}` is the last tool output.
 * `refusal: true` declines on every ask: no text, no tool calls, stop `refusal`. `refusal:
 * 'primary'` declines on the first ask only, so the fallback model answers the step's text or
 * tool calls.
 */
export interface MockStep {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
  refusal?: boolean | 'primary';
  /** The structured answer, returned as `object` when the input named an `output` schema. */
  object?: unknown;
}
/** A fixture: the steps replayed for a conversation whose last user message contains `match`. */
export interface MockFixture {
  match: string;
  steps: MockStep[];
}

let fixtures: readonly MockFixture[] = [];

/** Installs the fixtures the mock replays (tests); an empty list gives the default behaviour. */
export function setMockFixtures(list: readonly MockFixture[]): void {
  fixtures = list;
}

/** The environments that run only on a developer's machine or in CI (as `adapters/fx.ts`). */
const LOCAL_ENVS = new Set(['development', 'test']);

const fixtureFileSchema: z.ZodType<MockFixture[]> = z.array(
  z.strictObject({
    match: z.string(),
    steps: z.array(
      z.strictObject({
        text: z.string().optional(),
        toolCalls: z.array(z.strictObject({ name: z.string(), input: z.unknown() })).optional(),
        refusal: z.union([z.boolean(), z.literal('primary')]).optional(),
        object: z.unknown().optional(),
      }),
    ),
  }),
);

/**
 * The fixtures of the file AI_STAND_IN_FILE (relative to the working directory), read at each turn:
 * a test writes it while the server runs. Ignored outside `LOCAL_ENVS`, without a word, so that
 * nothing stops a hosted app; a missing file is no fixtures, any other one that cannot be used is
 * named in a warning, never with its content.
 */
function fileFixtures(): readonly MockFixture[] {
  const file = process.env.AI_STAND_IN_FILE;
  if (!file || !LOCAL_ENVS.has((process.env.APP_ENV ?? '').trim().toLowerCase())) return [];
  try {
    return fixtureFileSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.warn(`model: the stand-in file ${file} is not an array of fixtures; it is ignored`);
    }
    return [];
  }
}

/** The fixture of a question: one of `setMockFixtures` first, then one of the file. */
function fixtureFor(question: string): MockFixture | undefined {
  const asked = question.toLowerCase();
  const matches = (f: MockFixture) => asked.includes(f.match.toLowerCase());
  return fixtures.find(matches) ?? fileFixtures().find(matches);
}

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

/** The stand-in's tokens of a message: its text form without the files, and each file by its size. */
function messageTokens(message: ModelMessage): number {
  if (message.role !== 'user') return estimateTokens(JSON.stringify(message));
  const { files = [], ...rest } = message;
  return files.reduce((n, file) => n + fileTokens(file), estimateTokens(JSON.stringify(rest)));
}

/** The tool messages after the last user message: how many mock steps were already replayed. */
function stepIndex(messages: readonly ModelMessage[]): number {
  let count = 0;
  for (let at = messages.length - 1; at >= 0; at--) {
    const m = messages[at] as ModelMessage;
    if (m.role === 'user') break;
    if (m.role === 'tool') count += 1;
  }
  return count;
}

function lastUserText(messages: readonly ModelMessage[]): string {
  for (let at = messages.length - 1; at >= 0; at--) {
    const m = messages[at] as ModelMessage;
    if (m.role === 'user') return m.content;
  }
  return '';
}

function lastToolResults(messages: readonly ModelMessage[]): ModelToolResult[] {
  for (let at = messages.length - 1; at >= 0; at--) {
    const m = messages[at] as ModelMessage;
    if (m.role === 'tool') return m.results;
  }
  return [];
}

const callId = (step: number, at: number): string => `mock-${step}-${at}`;

/** Without a matching fixture: read the schema, count the first record type, report the count. */
function defaultStep(messages: readonly ModelMessage[], step: number): MockStep {
  if (step === 0) return { toolCalls: [{ name: 'describe_schema', input: {} }] };
  const results = lastToolResults(messages);
  const first = results[0];
  if (step === 1) {
    const types = (first?.output as { recordTypes?: { id: string }[] } | undefined)?.recordTypes;
    const typeId = types?.[0]?.id;
    if (!typeId) return { text: 'There is no record type to answer from.' };
    return {
      toolCalls: [{ name: 'totals', input: { typeId, measures: [{ fn: 'count' }] } }],
    };
  }
  return { text: 'The result is {{last}}.' };
}

/** The scripted step of a turn: the fixture's next one, else the default conversation. */
function scriptedStep(input: TurnRequest): { step: number; scripted: MockStep } {
  const user = lastUserText(input.messages);
  const fixture = fixtureFor(user);
  if (input.textOnly) {
    // One text answer: the fixture's first step without its tool calls, else an echo.
    const first = fixture?.steps[0];
    if (!fixture) return { step: 0, scripted: { text: `[mock] ${user.slice(0, 200)}` } };
    return {
      step: 0,
      scripted: first?.refusal
        ? { refusal: first.refusal, text: first.text ?? '' }
        : { text: first?.text ?? '' },
    };
  }
  const step = stepIndex(input.messages);
  const scripted = fixture
    ? (fixture.steps[step] ?? { text: '' })
    : input.steps
      ? { text: STAND_IN_TEXT }
      : defaultStep(input.messages, step);
  return { step, scripted };
}

/** Which ask of a turn this is: the route's model, or its fallback after a refusal. */
type Attempt = 'primary' | 'fallback';

function mockTurn(input: TurnRequest, route: AiRoute, attempt: Attempt): ModelTurn {
  const { step, scripted } = scriptedStep(input);
  const last = lastToolResults(input.messages)
    .map((r) => JSON.stringify(r.output))
    .join(' ');
  const refused =
    scripted.refusal === true || (scripted.refusal === 'primary' && attempt === 'primary');
  const text = refused ? '' : (scripted.text ?? '').replaceAll('{{last}}', last);
  const toolCalls = refused
    ? []
    : (scripted.toolCalls ?? []).map((c, at) => ({
        id: callId(step, at),
        name: c.name,
        input: c.input,
      }));
  const object = input.output && !refused ? scripted.object : undefined;
  const usage: ModelUsage = {
    input: estimateTokens(input.system) + input.messages.reduce((n, m) => n + messageTokens(m), 0),
    output:
      estimateTokens(text) +
      estimateTokens(JSON.stringify(toolCalls)) +
      (object === undefined ? 0 : estimateTokens(JSON.stringify(object))),
    cacheRead: 0,
    cacheWrite: 0,
  };
  return {
    text,
    toolCalls,
    tokens: usage.input + usage.output,
    usage,
    model: `${route === 'eu' ? 'mock-eu' : 'mock'}${attempt === 'fallback' ? '-fallback' : ''}`,
    stop: refused ? 'refusal' : toolCalls.length > 0 ? 'tool_use' : 'end',
    ...(object === undefined ? {} : { object }),
  };
}

// ---------- real model ----------

/** The messages in the form the AI SDK takes. */
export function toSdkMessages(messages: readonly ModelMessage[]): SdkMessage[] {
  return messages.map((m): SdkMessage => {
    if (m.role === 'user') {
      const files = filesOf(m);
      if (files.length === 0) return { role: 'user', content: m.content };
      return {
        role: 'user',
        content: [
          ...files.map((file) => ({
            type: 'file' as const,
            mediaType: file.mediaType,
            data: { type: 'data' as const, data: file.bytes },
          })),
          ...(m.content ? [{ type: 'text' as const, text: m.content }] : []),
        ],
      };
    }
    if (m.role === 'assistant') {
      return {
        role: 'assistant',
        content: [
          ...(m.content ? [{ type: 'text' as const, text: m.content }] : []),
          ...(m.toolCalls ?? []).map((c) => ({
            type: 'tool-call' as const,
            toolCallId: c.id,
            toolName: c.name,
            input: c.input,
          })),
        ],
      };
    }
    return {
      role: 'tool',
      content: m.results.map((r) => ({
        type: 'tool-result' as const,
        toolCallId: r.id,
        toolName: r.name,
        output: {
          type: r.isError ? ('error-json' as const) : ('json' as const),
          value: r.output as never,
        },
      })),
    };
  });
}

/** The output cap of a turn: the default when absent, at least 1, at most the ceiling. */
function outputCap(asked: number | undefined, fallback: number): number {
  const wanted = asked === undefined || !Number.isFinite(asked) ? fallback : asked;
  return Math.min(MAX_OUTPUT_TOKENS_CAP, Math.max(1, Math.floor(wanted)));
}

/** The cancelling bounds of a turn; `askModel` and `runModelSteps` take the same. */
type CallBounds = Pick<TurnRequest, 'abortSignal' | 'signal' | 'deadline'>;

/** The caller's signals, the turn's deadline, or all combined; nothing when the caller gave none. */
function callSignal(input: CallBounds): { abortSignal?: AbortSignal } {
  const signals: AbortSignal[] = [];
  if (input.abortSignal) signals.push(input.abortSignal);
  if (input.signal) signals.push(input.signal);
  if (input.deadline) signals.push(input.deadline);
  if (signals.length === 0) return {};
  return { abortSignal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) };
}

/** Marks a system text or a tool for Anthropic's prompt cache. */
const CACHED = { anthropic: { cacheControl: { type: 'ephemeral' as const } } };

/** The tools without an `execute`; the last one carries the cache mark (tools render first). */
function toSdkTools(tools: ModelTools): ToolSet | undefined {
  const entries = Object.entries(tools);
  if (entries.length === 0) return undefined;
  return Object.fromEntries(
    entries.map(([name, spec], at) => [
      name,
      // No `execute`: the model's call comes back to the caller, which checks and runs it.
      tool({
        description: spec.description,
        inputSchema: jsonSchema(z.toJSONSchema(spec.inputSchema) as never),
        ...(at === entries.length - 1 ? { providerOptions: CACHED } : {}),
      }),
    ]),
  );
}

/**
 * The SDK's usage as the adapter reports it; the SDK's `inputTokens` already counts the cache. A
 * provider that reports no `outputTokens` but a `totalTokens` has the rest of the total counted as
 * output, so the turn is never counted cheaper than the total it reported.
 */
export function usageOf(usage: LanguageModelUsage): ModelUsage {
  const input = usage.inputTokens ?? 0;
  return {
    input,
    output: usage.outputTokens ?? Math.max(0, (usage.totalTokens ?? 0) - input),
    cacheRead: usage.inputTokenDetails?.cacheReadTokens ?? 0,
    cacheWrite: usage.inputTokenDetails?.cacheWriteTokens ?? 0,
  };
}

/** The SDK's finish reason as the adapter's stop; only Anthropic's `refusal` is a refusal. */
function stopOf(finishReason: FinishReason, rawFinishReason: string | undefined): ModelStop {
  if (finishReason === 'tool-calls') return 'tool_use';
  if (finishReason === 'length') return 'max_tokens';
  if (finishReason === 'content-filter' && rawFinishReason === 'refusal') return 'refusal';
  return 'end';
}

/** Network failures the SDK rethrows as they came (the messages fetch implementations use). */
const NETWORK_FAILURE = /^(fetch failed|failed to fetch|network ?error)/i;

/**
 * A provider that is overloaded (429, 5xx, 529) or out of reach, after the SDK's own retries, as
 * `ModelUnavailableError('provider')`; anything else (a programming error, a refused request) is
 * returned unchanged. The message names only the status or the kind: never the key, the URL or
 * the prompt the SDK's error may carry.
 */
function providerFailure(error: unknown): unknown {
  if (RetryError.isInstance(error)) {
    // Busy at first, then refused for its size: the refusal is what counts.
    if (requestRefusal(error.lastError) === 'too_large') return error.lastError;
    const status = APICallError.isInstance(error.lastError)
      ? error.lastError.statusCode
      : undefined;
    return new ModelUnavailableError(
      'provider',
      `model: the provider failed after retries (${error.reason}${status ? `, status ${status}` : ''})`,
      NO_USAGE,
      status,
    );
  }
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status !== undefined && (status === 429 || status >= 500)) {
      return new ModelUnavailableError(
        'provider',
        `model: the provider answered status ${status}`,
        NO_USAGE,
        status,
      );
    }
    return error;
  }
  if (error instanceof TypeError && NETWORK_FAILURE.test(error.message)) {
    return new ModelUnavailableError('provider', 'model: the provider is out of reach (network)');
  }
  return error;
}

/**
 * Whether a call ended at a time limit: `stepTimeoutMs` or `timeoutMs`, as the `DOMException` named
 * `TimeoutError` or as the `cause` of what the AI SDK throws. A caller's own abort, a
 * `ModelUnavailableError` and every other error are none; a caller's signal that is itself
 * `AbortSignal.timeout` cannot be told from a limit and is one.
 */
export function isTimeout(error: unknown): boolean {
  const seen = new Set<unknown>();
  let at = error;
  while (at instanceof Error && !(at instanceof ModelUnavailableError) && !seen.has(at)) {
    if (at instanceof DOMException && at.name === 'TimeoutError') return true;
    seen.add(at);
    at = at.cause;
  }
  return false;
}

/**
 * A structured turn the model declined after writing some text. The AI SDK parses any text of a
 * reply that did not end in tool calls, so such a refusal rejects with `NoObjectGeneratedError`
 * (finish reason `content-filter`, which the Anthropic and Bedrock providers give only for stop
 * reason `refusal`) instead of returning. Read as the refusal it is, with its usage and model, so
 * the fallback model is asked as for any declined turn; null for every other error.
 */
function declinedStructured(input: TurnRequest, error: unknown): ModelTurn | null {
  if (!input.output || !NoObjectGeneratedError.isInstance(error)) return null;
  if (error.finishReason !== 'content-filter' || !error.usage || !error.response) return null;
  const usage = usageOf(error.usage);
  return {
    text: error.text ?? '',
    toolCalls: [],
    tokens: usage.input + usage.output,
    usage,
    model: error.response.modelId,
    stop: 'refusal',
  };
}

/**
 * One live turn (`generatedTurn`). With files, whatever it throws, also while the result is read,
 * is made anew without the request (`cleanError`) before anybody sees it; without files every error
 * stays what it is.
 */
async function sdkTurn(input: TurnRequest, model: LanguageModel): Promise<ModelTurn> {
  if (!hasFiles(input.messages)) return generatedTurn(input, model);
  try {
    return await generatedTurn(input, model);
  } catch (error) {
    // The adapter's own error names a status or a kind only, and has no cause.
    throw error instanceof ModelUnavailableError ? error : cleanError(error);
  }
}

/**
 * One live turn through `generateText` with the route's provider model: the task's effort and
 * output limit, the system text and the last tool marked for caching. Both routes take the
 * Anthropic provider options (the Bedrock provider speaks the same Messages API).
 */
async function generatedTurn(input: TurnRequest, model: LanguageModel): Promise<ModelTurn> {
  const settings = turnSettings(input.task);
  const system: SystemModelMessage = {
    role: 'system',
    content: input.system,
    providerOptions: CACHED,
  };
  // The SDK's retries stay (its default, or the caller's `maxRetries`); what is still failing
  // after them is the provider's.
  let result: Awaited<ReturnType<typeof generateText>>;
  try {
    result = await generateText({
      model,
      instructions: system,
      messages: toSdkMessages(input.messages),
      tools: input.textOnly ? undefined : toSdkTools(input.tools),
      maxOutputTokens: outputCap(input.maxOutputTokens, settings.maxOutputTokens),
      ...(input.toolChoice && !input.textOnly
        ? { toolChoice: { type: 'tool' as const, toolName: input.toolChoice.tool } }
        : {}),
      // The provider sends it as `output_config.effort`. No `thinking`: the model always thinks.
      providerOptions: { anthropic: { effort: settings.effort } },
      ...(input.output ? { output: Output.object({ schema: input.output }) } : {}),
      ...callSignal(input),
      ...(input.maxRetries === undefined ? {} : { maxRetries: input.maxRetries }),
    });
  } catch (error) {
    const declined = declinedStructured(input, error);
    if (declined) return declined;
    throw providerFailure(error);
  }
  const usage = usageOf(result.usage);
  const stop = stopOf(result.finishReason, result.rawFinishReason);
  // A reply that does not match the schema makes `generateText` reject with
  // `NoObjectGeneratedError` (a declined one with text is read as the refusal above, in
  // `declinedStructured`). A turn that ends in tool calls has no structured answer yet, nor has
  // a refusal (`result.output` would throw `NoOutputGeneratedError`): the tool calls go back to the
  // caller, and a refusal is asked once more of the fallback model.
  const object =
    input.output && result.toolCalls.length === 0 && stop !== 'refusal'
      ? (result.output as unknown)
      : undefined;
  return {
    text: result.text,
    toolCalls: result.toolCalls.map((c) => ({
      id: c.toolCallId,
      name: c.toolName,
      input: c.input,
    })),
    tokens: usage.input + usage.output,
    usage,
    model: result.response.modelId,
    stop,
    ...(object === undefined ? {} : { object }),
  };
}

/** A live turn on the default route (Anthropic), of the task's model or of `modelOverride`. */
async function anthropicTurn(input: TurnRequest, modelOverride?: string): Promise<ModelTurn> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new ModelUnavailableError(
      'route',
      'model: ANTHROPIC_API_KEY is not set for the default route',
    );
  }
  const settings = turnSettings(input.task);
  const modelId =
    modelOverride ?? (settings.model === 'default' ? process.env.AI_MODEL : settings.model);
  return sdkTurn(input, anthropicModel(key, modelId));
}

/** An Anthropic model, `AI_MODEL` unless named; required as soon as a key is set, no default in code. */
function anthropicModel(key: string, modelId = process.env.AI_MODEL): LanguageModel {
  if (!modelId) throw new Error('model: AI_MODEL is required when ANTHROPIC_API_KEY is set');
  return createAnthropic({ apiKey: key })(modelId);
}

// ---------- the eu route (Amazon Bedrock) ----------

/** An AWS region in the EU, as a plain region name (it becomes part of the endpoint's host). */
const EU_REGION = /^eu-[a-z]+-\d{1,2}$/;
/** Inference profiles that may process outside the EU: never on the eu route. */
const OUTSIDE_EU_PROFILE = /^(global|us|apac)\./i;
/** A Bedrock ARN given as the model id, with its region (`arn:aws:bedrock:<region>:…`). */
const BEDROCK_ARN = /^arn:[^:]*:bedrock:([^:]*):/;

const notConfigured = (why: string) =>
  new ModelUnavailableError('route', `model: the eu route is not configured (${why})`);

/**
 * A Bedrock model id the eu route may use: set, and not a profile that leaves the EU. An ARN is
 * read too: its region must be an EU one, and the profile it names (after the last `/`, e.g.
 * `…:inference-profile/global.anthropic…`) is held to the same rule as a plain id.
 */
function euModel(id: string | undefined, name: string): string {
  if (!id) throw notConfigured(`${name} is not set`);
  const arn = BEDROCK_ARN.exec(id);
  if (arn && !EU_REGION.test(arn[1] ?? '')) throw notConfigured(`${name} is an ARN outside the EU`);
  if (OUTSIDE_EU_PROFILE.test(id.slice(id.lastIndexOf('/') + 1))) {
    throw notConfigured(`${name} names a profile outside the EU`);
  }
  return id;
}

type BedrockAnthropic = typeof import('@ai-sdk/amazon-bedrock/anthropic');
let bedrockProvider: Promise<BedrockAnthropic | null> | undefined;

/** The AI SDK's Bedrock provider, loaded once; null when the package is not installed. */
function loadBedrock(): Promise<BedrockAnthropic | null> {
  bedrockProvider ??= import('@ai-sdk/amazon-bedrock/anthropic').catch(() => null);
  return bedrockProvider;
}

/** The eu route's settings, every one checked; a missing or non-EU one is `route`. */
interface EuSettings {
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  primary: string;
  fallback: string | undefined;
}

/**
 * The eu route's settings: AI_BEDROCK_MODEL (and AI_BEDROCK_FALLBACK_MODEL when set) in
 * AI_BEDROCK_REGION with AI_BEDROCK_ACCESS_KEY_ID and AI_BEDROCK_SECRET_ACCESS_KEY. Every setting,
 * the fallback model too when it is set, is checked before any request; a missing or non-EU one
 * throws `route`.
 */
function euSettings(): EuSettings {
  const region = process.env.AI_BEDROCK_REGION;
  const accessKeyId = process.env.AI_BEDROCK_ACCESS_KEY_ID;
  const secretAccessKey = process.env.AI_BEDROCK_SECRET_ACCESS_KEY;
  if (!region) throw notConfigured('AI_BEDROCK_REGION is not set');
  if (!accessKeyId) throw notConfigured('AI_BEDROCK_ACCESS_KEY_ID is not set');
  if (!secretAccessKey) throw notConfigured('AI_BEDROCK_SECRET_ACCESS_KEY is not set');
  if (!EU_REGION.test(region)) throw notConfigured('AI_BEDROCK_REGION is not an EU region');
  const primary = euModel(process.env.AI_BEDROCK_MODEL, 'AI_BEDROCK_MODEL');
  // A fallback that is set is checked on every ask, so a non-EU one refuses before any request
  // rather than after a refusal (T13CS09).
  const fallbackId = process.env.AI_BEDROCK_FALLBACK_MODEL;
  const fallback = fallbackId ? euModel(fallbackId, 'AI_BEDROCK_FALLBACK_MODEL') : undefined;
  return { region, accessKeyId, secretAccessKey, primary, fallback };
}

/**
 * The eu route's Bedrock model for an ask: the primary, or the fallback after a refusal. The
 * region, the endpoint, an empty API key and the credentials are all given, so the provider reads
 * no AWS_* variable (no AWS_REGION, AWS_ENDPOINT_URL*, AWS_BEARER_TOKEN_BEDROCK or
 * AWS_SESSION_TOKEN). `askModel`'s turns and `runModelSteps` take their eu model from here.
 */
async function bedrockModel(attempt: Attempt): Promise<LanguageModel> {
  const { region, accessKeyId, secretAccessKey, primary, fallback } = euSettings();
  const modelId = attempt === 'fallback' ? fallback : primary;
  if (!modelId) throw notConfigured('AI_BEDROCK_FALLBACK_MODEL is not set');
  const provider = await loadBedrock();
  if (!provider) throw notConfigured('@ai-sdk/amazon-bedrock is not installed');
  const bedrock = provider.createAmazonBedrockAnthropic({
    region,
    baseURL: `https://bedrock-runtime.${region}.amazonaws.com`,
    apiKey: '',
    credentialProvider: async () => ({ accessKeyId, secretAccessKey }),
  });
  return bedrock(modelId);
}

/** A live turn on the eu route, of `bedrockModel`; never the default route. */
async function bedrockTurn(input: TurnRequest, attempt: Attempt): Promise<ModelTurn> {
  return sdkTurn(input, await bedrockModel(attempt));
}

/** Live when a key or any route setting is set; the stand-in only when none is. */
function liveMode(): boolean {
  return Boolean(
    process.env.ANTHROPIC_API_KEY ||
      process.env.AI_BEDROCK_REGION ||
      process.env.AI_BEDROCK_MODEL ||
      process.env.AI_BEDROCK_ACCESS_KEY_ID ||
      process.env.AI_BEDROCK_SECRET_ACCESS_KEY,
  );
}

/**
 * The model a declined turn is asked of once more: `AI_FALLBACK_MODEL` on the default route,
 * `AI_BEDROCK_FALLBACK_MODEL` on eu (so the fallback stays on Bedrock; `AI_FALLBACK_MODEL` never
 * serves eu). Not the API's server-side `fallbacks`: Bedrock has none, and one rule serves both
 * routes. Undefined when the route has none: `runModelSteps` with `attempt: 'fallback'` refuses then.
 */
export function fallbackModel(route: AiRoute): string | undefined {
  const model =
    route === 'eu' ? process.env.AI_BEDROCK_FALLBACK_MODEL : process.env.AI_FALLBACK_MODEL;
  return model || undefined;
}

/** The second ask after a refusal: its answer, model and stop, with the tokens of both asks. */
function afterFallback(first: ModelTurn, second: ModelTurn): ModelTurn {
  const usage = addUsage(first.usage, second.usage);
  return { ...second, usage, tokens: usage.input + usage.output };
}

/** One ask of a turn on its route: the stand-in, or the live provider. */
async function askOnce(input: TurnRequest, route: AiRoute, attempt: Attempt): Promise<ModelTurn> {
  if (!liveMode()) return mockTurn(input, route, attempt);
  // Never the default route for an eu call: its own settings, or `route`.
  if (route === 'eu') return bedrockTurn(input, attempt);
  return anthropicTurn(input, attempt === 'fallback' ? fallbackModel(route) : undefined);
}

/**
 * The one path of every turn: the task's settings, then the live route or the stand-in; a
 * refusal is asked once more of the route's fallback model when it has one.
 */
async function runTurn(asked: TurnRequest): Promise<ModelTurn> {
  const route = asked.route ?? 'default';
  // `timeoutMs` bounds the whole turn, a fallback ask included.
  const input: TurnRequest =
    asked.timeoutMs === undefined
      ? asked
      : { ...asked, deadline: AbortSignal.timeout(asked.timeoutMs) };
  // Read on every turn, so a malformed AI_TASK_OVERRIDES fails the stand-in as it fails live.
  turnSettings(input.task);
  // Before the first ask, and with no `await` before the stand-in's answer: the evaluation sets its
  // fixture and calls `askModel` in the same tick for turns side by side.
  for (const message of input.messages) checkFiles(filesOf(message));
  const first = await askOnce(input, route, 'primary');
  if (first.stop !== 'refusal' || !fallbackModel(route)) return first;
  try {
    return afterFallback(first, await askOnce(input, route, 'fallback'));
  } catch (error) {
    // The declined first ask was spent: a failing fallback carries its tokens to the count.
    if (error instanceof ModelUnavailableError) {
      throw new ModelUnavailableError(
        error.reason,
        error.message,
        addUsage(error.usage, first.usage),
        error.status,
      );
    }
    // An error of another kind (the turn's end time, a refused request) is not changed.
    if (typeof error === 'object' && error !== null) spentBefore.set(error, first.usage);
    throw error;
  }
}

/** Observes every `askModel` turn: its input, the turn and its milliseconds (tests only). */
export type ModelTurnListener = (input: AskModelInput, turn: ModelTurn, ms: number) => void;
let turnListener: ModelTurnListener | null = null;

/**
 * Installs (or with null removes) the listener called after every `askModel` turn, live or
 * stand-in. It observes only; production never sets one. The evaluation runner
 * (`test/ai-eval/runner.ts`) reads tool calls, tool results, usage and model through it.
 */
export function setModelTurnListenerForTests(listener: ModelTurnListener | null): void {
  turnListener = listener;
}

/** The input as the listener sees it: the files without their bytes, else the very same object. */
function withoutBytes(input: AskModelInput): AskModelInput {
  if (!hasFiles(input.messages)) return input;
  const messages = input.messages.map((message): ModelMessage => {
    if (message.role !== 'user' || !message.files) return message;
    const files = message.files.map((file) => ({ ...file, bytes: new Uint8Array(0) }));
    return { ...message, files };
  });
  return { ...input, messages };
}

/** One model turn of a task, with tools. */
export async function askModel(input: AskModelInput): Promise<ModelTurn> {
  const started = performance.now();
  const turn = await runTurn({ ...input, textOnly: false });
  turnListener?.(withoutBytes(input), turn, performance.now() - started);
  return turn;
}

/** One text answer for one system text and one user message, without tools. */
export async function askText(input: AskTextInput): Promise<TextAnswer> {
  const turn = await runTurn({
    task: input.task,
    system: input.system,
    messages: [{ role: 'user', content: input.user }],
    tools: {},
    ...(input.route ? { route: input.route } : {}),
    ...(input.maxOutputTokens !== undefined ? { maxOutputTokens: input.maxOutputTokens } : {}),
    ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
    textOnly: true,
  });
  return {
    text: turn.text,
    tokens: turn.tokens,
    usage: turn.usage,
    model: turn.model,
    stop: turn.stop,
  };
}

// ---------- several steps through the AI SDK ----------

/** The seam of the tests: the language model of `runModelSteps`; null outside tests. */
export const modelHooks: { languageModel: LanguageModel | null } = { languageModel: null };

/**
 * The note of the last step (the source engine's `LAST_STEP_NOTE`), added to the instructions of
 * the step that may not call a tool any more.
 */
export const LAST_STEP_NOTE =
  'You have used every step available for this reply. Write the reply to the customer now. No tool can be called any more.';

/** The stand-in's answer when no fixture matches the last customer text. */
const STAND_IN_TEXT = 'Thank you for your message.';

export type { SdkMessage as StepsMessage };

/** What the model was shown in one step: its system text and the SDK messages, tool results included. */
export interface StepPrompt {
  system: string;
  messages: SdkMessage[];
}

export interface ModelStepsInput {
  /**
   * The task whose settings the run takes (T13ES02a): its model, effort and output limit, the system
   * text marked for caching, the refusal fallback, provider failures as `ModelUnavailableError`, and
   * on the stand-in the scripted fixtures with their tool calls. Without one the run is as before:
   * `UNTASKED_SETTINGS`' output limit, no effort or cache mark, a text-only stand-in, no fallback.
   */
  task?: AiTask;
  system: string;
  /** The conversation in the AI SDK's form. */
  messages: SdkMessage[];
  /**
   * AI SDK tools, each with its `execute`; the SDK runs them between the steps. A factory is called
   * once per run, so a fallback run after a refusal starts with fresh tool state.
   */
  tools: ToolSet | (() => ToolSet);
  /** The most model steps; the last one may not call a tool (`toolChoice: 'none'`). */
  maxSteps: number;
  /**
   * As `askModel`: forces the model to call this one tool (structured output). The run is then one
   * step, whatever `maxSteps` says, and that step carries the choice instead of the last-step note.
   * An answer without that call is the SDK's `ToolChoiceViolationError` (its tokens in `spent`).
   * To a model that takes no forced choice the provider sends `auto`, so the caller's prompt has to
   * ask for the tool too.
   */
  toolChoice?: { tool: string };
  /**
   * Checked after each step that called tools, besides `maxSteps`: true ends the run. A promise is
   * waited for before the next request.
   */
  stopWhen?: () => boolean | Promise<boolean>;
  /** Replaces `LAST_STEP_NOTE` in the instructions of the last step. */
  lastStepNote?: string;
  /** Called after each step with the step as a turn (its own usage) and the prompt it was sent. */
  onStep?: (turn: ModelTurn, prompt: StepPrompt) => void;
  /**
   * As `askModel`: the most tokens a step may write, the task's (1,024 without a task) when absent,
   * capped at `MAX_OUTPUT_TOKENS_CAP`.
   */
  maxOutputTokens?: number;
  /** As `askModel`: cancels the turn; combined with `signal` and `timeoutMs` when several are given. */
  abortSignal?: AbortSignal;
  signal?: AbortSignal;
  /** Bounds the whole turn, a fallback run included. */
  timeoutMs?: number;
  /**
   * The most time one step may take, in the first and in the fallback run: the request, the SDK's
   * retries with their waits and the tools of the step. A step over it ends the run with an error
   * `isTimeout` knows. It does not stop a running tool: the SDK waits for it, and a `stopWhen` that
   * is true then still ends the run without an error. No limit per step when absent.
   */
  stepTimeoutMs?: number;
  /** How many tools of one step may run beside each other (1: in their order); all when absent. */
  toolCallConcurrency?: number;
  /**
   * What a refusal does in a run with a task: `fallback` (when absent) runs once more from the start
   * on the route's fallback model; `return` gives the result back with `stop: 'refusal'`, for a run
   * whose tools have saved something and must not run twice.
   */
  onRefusal?: 'fallback' | 'return';
  /**
   * The model a run with a task begins on: the task's (`primary`, when absent) or the route's
   * fallback model, which is then the only one asked. Without a task, or on a route without a
   * fallback model (`fallbackModel`), `fallback` is `ModelUnavailableError('route')`.
   */
  attempt?: Attempt;
  /**
   * Called once with the prompt of the step under way when the run ends by an error: such a step
   * never reaches `onStep`, so its tokens are in no usage. Not called when no step was under way (no
   * model to ask, or a time limit noticed after the step had reached `onStep`).
   */
  onCutStep?: (prompt: StepPrompt) => void;
  /** As `askModel`: retries of the AI SDK on a failed call; the SDK's default when absent. */
  maxRetries?: number;
  /** Tokens spent so far, added to after every step, so a failed call still reports them. */
  spent?: { tokens: number };
  /**
   * As `askModel`: where the turn is processed, the tenant's route (`routeOf` of its features).
   * `eu` is the eu route's Bedrock model or `ModelUnavailableError('route')`, never the default
   * route. The default route when absent.
   */
  route?: AiRoute;
}

export interface ModelStepsResult {
  /** The text of the last step. */
  text: string;
  /** How many model steps ran (of the run that answered). */
  steps: number;
  /** Every tool call of every step of the run that answered, in order. */
  toolCalls: ModelToolCall[];
  tokens: number;
  /**
   * Without a task the language model's id; with a task the model that answered the last step
   * (`mock`, `mock-eu`, `-fallback` on the stand-in).
   */
  modelId: string;
  /** The tokens of every step, a declined run before a fallback run included. */
  usage: ModelUsage;
  /** Why the last step ended. */
  stop: ModelStop;
}

/** Observes every step of `runModelSteps`: the step as a turn, its prompt and the task (tests only). */
export type ModelStepListener = (
  turn: ModelTurn,
  prompt: StepPrompt,
  task: AiTask | undefined,
) => void;
let stepListener: ModelStepListener | null = null;

/**
 * Installs (or with null removes) the listener called after every step of `runModelSteps`, live or
 * stand-in, beside the `askModel` turn listener. It observes only; production never sets one.
 */
export function setModelStepListenerForTests(listener: ModelStepListener | null): void {
  stepListener = listener;
}

type StandInResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type StandInPrompt = Parameters<MockLanguageModelV4['doGenerate']>[0]['prompt'];
type StandInContent = StandInResult['content'][number];

/** The text parts of a prompt message, joined. */
function promptText(content: readonly { type: string; text?: string }[], gap: string): string {
  return content.map((part) => (part.type === 'text' ? (part.text ?? '') : '')).join(gap);
}

/** The text of the last user message of a prompt in the SDK's provider form. */
function lastPromptUserText(prompt: StandInPrompt): string {
  for (let at = prompt.length - 1; at >= 0; at--) {
    const message = prompt[at];
    if (message?.role !== 'user') continue;
    return promptText(message.content, ' ');
  }
  return '';
}

/**
 * A prompt in the SDK's provider form as the conversation the replay reads (`scriptedStep`,
 * `mockTurn`): the system text, the user texts, the assistant's tool calls and the tool results (an
 * invalid input or a failed `execute` as an error result).
 */
function promptConversation(prompt: StandInPrompt): { system: string; messages: ModelMessage[] } {
  const system: string[] = [];
  const messages: ModelMessage[] = [];
  for (const message of prompt) {
    if (message.role === 'system') system.push(message.content);
    else if (message.role === 'user') {
      messages.push({ role: 'user', content: promptText(message.content, ' ') });
    } else if (message.role === 'assistant') {
      const toolCalls = message.content.flatMap((part) =>
        part.type === 'tool-call'
          ? [{ id: part.toolCallId, name: part.toolName, input: part.input }]
          : [],
      );
      messages.push({ role: 'assistant', content: promptText(message.content, ''), toolCalls });
    } else {
      const results = message.content.flatMap((part): ModelToolResult[] => {
        if (part.type !== 'tool-result') return [];
        const output = part.output;
        return [
          {
            id: part.toolCallId,
            name: part.toolName,
            output: 'value' in output ? output.value : output.type,
            isError: output.type !== 'json' && output.type !== 'text' && output.type !== 'content',
          },
        ];
      });
      messages.push({ role: 'tool', results });
    }
  }
  return { system: system.join('\n'), messages };
}

/** A replayed turn as the provider's answer: text and tool-call parts, finish, usage and model. */
function standInResult(turn: ModelTurn): StandInResult {
  const content: StandInContent[] = [
    ...(turn.text ? [{ type: 'text' as const, text: turn.text }] : []),
    ...turn.toolCalls.map((c) => ({
      type: 'tool-call' as const,
      toolCallId: c.id,
      toolName: c.name,
      input: JSON.stringify(c.input ?? {}),
    })),
  ];
  const finishReason: StandInResult['finishReason'] =
    turn.stop === 'refusal'
      ? { unified: 'content-filter', raw: 'refusal' }
      : turn.stop === 'tool_use'
        ? { unified: 'tool-calls', raw: 'tool_use' }
        : { unified: 'stop', raw: 'end_turn' };
  const { input, output } = turn.usage;
  return {
    content,
    finishReason,
    usage: {
      inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: output, text: output, reasoning: 0 },
    },
    response: { modelId: turn.model },
    warnings: [],
  };
}

/** A replayed turn on a step that may not call a tool: its text only, its output re-estimated. */
function withoutToolCalls(turn: ModelTurn): ModelTurn {
  if (turn.toolCalls.length === 0) return turn;
  const usage: ModelUsage = { ...turn.usage, output: estimateTokens(turn.text) };
  return {
    ...turn,
    toolCalls: [],
    usage,
    tokens: usage.input + usage.output,
    stop: 'end',
  };
}

/**
 * The no-key model: the SDK's mock language model, no network. Without `scripted` (a run without a
 * task) it answers the last text of the matching fixture and never calls a tool. With it (a run of
 * a task) it is the same replay as `askModel`'s stand-in: the n-th step of the matching fixture
 * answers the n-th step, tool calls as tool-call parts the SDK validates and executes, a refusal
 * (`true`, or `'primary'` on the first run only) as a declined finish, with `mockTurn`'s estimate.
 */
function standInModel(scripted?: { route: AiRoute; attempt: Attempt }): LanguageModel {
  if (scripted) {
    return new MockLanguageModelV4({
      provider: 'stand-in',
      modelId: `${scripted.route === 'eu' ? 'mock-eu' : 'mock'}${scripted.attempt === 'fallback' ? '-fallback' : ''}`,
      doGenerate: async (options): Promise<StandInResult> => {
        const { system, messages } = promptConversation(options.prompt);
        const request: TurnRequest = { system, messages, tools: {}, textOnly: false, steps: true };
        const turn = mockTurn(request, scripted.route, scripted.attempt);
        // The last step may not call a tool (`toolChoice: 'none'`): as a live model, the stand-in
        // then answers the step's text only, never a tool call the SDK would reject.
        return standInResult(options.toolChoice?.type === 'none' ? withoutToolCalls(turn) : turn);
      },
    });
  }
  return new MockLanguageModelV4({
    provider: 'stand-in',
    modelId: 'stand-in',
    doGenerate: async (options): Promise<StandInResult> => {
      const text = standInAnswer(lastPromptUserText(options.prompt));
      const input = estimateTokens(JSON.stringify(options.prompt));
      const output = estimateTokens(text);
      return {
        content: [{ type: 'text', text }],
        finishReason: { unified: 'stop', raw: 'stop' },
        usage: {
          inputTokens: { total: input, noCache: input, cacheRead: 0, cacheWrite: 0 },
          outputTokens: { total: output, text: output, reasoning: 0 },
        },
        warnings: [],
      };
    },
  });
}

/** The answer of the stand-in: the last text of the matching fixture, never a tool call. */
function standInAnswer(question: string): string {
  const fixture = fixtureFor(question);
  if (!fixture) return STAND_IN_TEXT;
  const texts = fixture.steps.map((step) => step.text).filter((t): t is string => !!t);
  return (texts[texts.length - 1] ?? STAND_IN_TEXT).replaceAll('{{last}}', '');
}

/** Whether the eu route's settings are all set and all in the EU (no request is made). */
function euConfigured(): boolean {
  try {
    euSettings();
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether `runModelSteps` has a real model to ask on `route`: a test language model installed
 * through `modelHooks.languageModel`, or on the default route `ANTHROPIC_API_KEY` with `AI_MODEL`,
 * on `eu` the eu route's settings (never the default route's key). False means it would answer
 * with the scripted stand-in, whose text must never reach a customer (TINB3S09), or that an eu
 * turn would be refused: the inbox's reply job makes no turn then.
 */
export function stepsModelReady(route: AiRoute = 'default'): boolean {
  if (modelHooks.languageModel) return true;
  if (route === 'eu') return euConfigured();
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL);
}

/** The run of a task: its settings and which run it is (the route's model or its fallback). */
interface StepsTask {
  settings: AiTaskSettings;
  attempt: Attempt;
}

/**
 * Whether `askText` has a real model to ask on `route` for `task` (no request is made): false on
 * the stand-in (no AI setting at all), whose echo must never become an answer that is kept (a
 * workflow's AI step: T13FS02a); on `eu` the eu route's settings; on the default route
 * `ANTHROPIC_API_KEY` and a model id, `AI_MODEL` or the task's own model when its row (with
 * `AI_TASK_OVERRIDES`) names one. A malformed `AI_TASK_OVERRIDES` throws, as the turn would.
 */
export function textModelReady(route: AiRoute = 'default', task?: AiTask): boolean {
  if (!liveMode()) return false;
  if (route === 'eu') return euConfigured();
  if (!process.env.ANTHROPIC_API_KEY) return false;
  const settings = turnSettings(task);
  return Boolean(settings.model === 'default' ? process.env.AI_MODEL : settings.model);
}

/**
 * The model of a `runModelSteps` run: the test's, else the route's. As `askModel`, the stand-in
 * answers only when no AI setting is set at all; in live mode an eu run takes the eu route's
 * Bedrock model (its fallback on a fallback run) or throws `route` (it never uses
 * `ANTHROPIC_API_KEY`), and a default run without `ANTHROPIC_API_KEY` throws `route` rather than
 * answer with the stand-in (inbox route review). A run of a task takes the task's model, or
 * `AI_FALLBACK_MODEL` on a fallback run, as `anthropicTurn`.
 */
async function stepsModel(route: AiRoute, task?: StepsTask): Promise<LanguageModel> {
  if (modelHooks.languageModel) return modelHooks.languageModel;
  if (!liveMode()) return task ? standInModel({ route, attempt: task.attempt }) : standInModel();
  if (route === 'eu') return bedrockModel(task?.attempt ?? 'primary');
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new ModelUnavailableError(
      'route',
      'model: ANTHROPIC_API_KEY is not set for the default route',
    );
  }
  if (!task) return anthropicModel(key);
  const modelId =
    task.attempt === 'fallback'
      ? fallbackModel(route)
      : task.settings.model === 'default'
        ? process.env.AI_MODEL
        : task.settings.model;
  return anthropicModel(key, modelId);
}

const modelIdOf = (model: LanguageModel): string =>
  typeof model === 'string' ? model : model.modelId;

type StepsStep = Parameters<NonNullable<Parameters<typeof generateText>[0]['onStepEnd']>>[0];

/** One step of a run as a turn: its text, tool calls, own usage, the model that answered and why it ended. */
function stepTurn(step: StepsStep): ModelTurn {
  const usage = usageOf(step.usage);
  return {
    text: step.text,
    toolCalls: step.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, input: c.input })),
    tokens: usage.input + usage.output,
    usage,
    model: step.response.modelId,
    stop: stopOf(step.finishReason, step.rawFinishReason),
  };
}

/**
 * The error of a run with `stepTimeoutMs`, as the time limit when one ended it. The SDK throws the
 * limit itself except while it waits before a retry: there any abort is one bare `AbortError`, which
 * reads like the caller's own. When no signal of the caller is aborted it was a limit.
 */
function limitOf(
  error: unknown,
  input: ModelStepsInput,
  deadline: AbortSignal | undefined,
): unknown {
  if (input.stepTimeoutMs === undefined) return error;
  if (!(error instanceof DOMException) || error.name !== 'AbortError') return error;
  if (input.abortSignal?.aborted || input.signal?.aborted) return error;
  if (deadline?.aborted) return deadline.reason;
  return new DOMException(`Step timeout of ${input.stepTimeoutMs}ms exceeded`, 'TimeoutError');
}

/**
 * One `generateText` run of `runModelSteps`: the SDK's loop, tool calls and retries, at most
 * `maxSteps` steps. With a task, a failure of the provider is `ModelUnavailableError('provider')`
 * carrying the usage of `before` (a declined first run) and of the steps this run spent.
 */
async function stepsRun(
  input: ModelStepsInput,
  route: AiRoute,
  attempt: Attempt,
  deadline: AbortSignal | undefined,
  before: ModelUsage,
): Promise<ModelStepsResult> {
  const tasked = input.task !== undefined;
  const settings = turnSettings(input.task);
  const spent = input.spent ?? { tokens: 0 };
  const spentBefore = spent.tokens;
  const turns: ModelTurn[] = [];
  const prompts: StepPrompt[] = [];
  const forced = input.toolChoice;
  const maxSteps = forced ? 1 : input.maxSteps;
  const lastSystem = `${input.system}\n\n${input.lastStepNote ?? LAST_STEP_NOTE}`;
  // A task's system text carries the cache mark, as `sdkTurn`'s; a run without one sends it plain.
  const instructions = (content: string): string | SystemModelMessage =>
    tasked ? { role: 'system', content, providerOptions: CACHED } : content;
  try {
    const model = await stepsModel(route, tasked ? { settings, attempt } : undefined);
    const tools = typeof input.tools === 'function' ? input.tools() : input.tools;
    const { stopWhen, onCutStep } = input;
    const promptOf = (stepNumber: number): StepPrompt =>
      prompts[stepNumber] ?? { system: input.system, messages: [...input.messages] };
    const result = await generateText({
      model,
      instructions: instructions(input.system),
      messages: input.messages,
      tools,
      stopWhen: stopWhen ? [stepCountIs(maxSteps), () => stopWhen()] : stepCountIs(maxSteps),
      ...(forced ? { toolChoice: { type: 'tool', toolName: forced.tool } } : {}),
      maxOutputTokens: outputCap(input.maxOutputTokens, settings.maxOutputTokens),
      // The provider sends it as `output_config.effort`, as for an `askModel` turn of a task.
      ...(tasked ? { providerOptions: { anthropic: { effort: settings.effort } } } : {}),
      ...callSignal({
        ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
        ...(deadline ? { deadline } : {}),
      }),
      ...(input.maxRetries === undefined ? {} : { maxRetries: input.maxRetries }),
      ...(input.stepTimeoutMs === undefined ? {} : { timeout: { stepMs: input.stepTimeoutMs } }),
      ...(input.toolCallConcurrency === undefined
        ? {}
        : { toolCallConcurrency: input.toolCallConcurrency }),
      ...(onCutStep ? { onStepError: (step) => onCutStep(promptOf(step.stepNumber)) } : {}),
      prepareStep: ({ stepNumber, messages }) => {
        const last = !forced && stepNumber >= maxSteps - 1;
        prompts[stepNumber] = { system: last ? lastSystem : input.system, messages: [...messages] };
        return last ? { toolChoice: 'none', instructions: instructions(lastSystem) } : undefined;
      },
      // An answer without the forced call throws before its step ends (`ToolChoiceViolationError`),
      // so the tokens of a forced step are counted when the call returns.
      ...(forced
        ? {
            onLanguageModelCallEnd: (call) => {
              spent.tokens += call.usage.totalTokens ?? 0;
            },
          }
        : {}),
      onStepEnd: (step) => {
        const turn = stepTurn(step);
        turns.push(turn);
        if (!forced) spent.tokens += tasked ? turn.tokens : (step.usage.totalTokens ?? 0);
        const prompt = promptOf(step.stepNumber);
        input.onStep?.(turn, prompt);
        stepListener?.(turn, prompt, input.task);
      },
    });
    const usage = turns.reduce((sum, turn) => addUsage(sum, turn.usage), NO_USAGE);
    const lastTurn = turns[turns.length - 1];
    return {
      text: result.text,
      steps: result.steps.length,
      toolCalls: result.steps.flatMap((step) =>
        step.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, input: c.input })),
      ),
      tokens: spent.tokens - spentBefore,
      modelId: tasked && lastTurn ? lastTurn.model : modelIdOf(model),
      usage,
      stop: lastTurn?.stop ?? 'end',
    };
  } catch (thrown) {
    const error = limitOf(thrown, input, deadline);
    if (!tasked) throw error;
    const failure = providerFailure(error);
    if (failure instanceof ModelUnavailableError) {
      const spentHere = turns.reduce((sum, turn) => addUsage(sum, turn.usage), NO_USAGE);
      throw new ModelUnavailableError(
        failure.reason,
        failure.message,
        addUsage(addUsage(before, failure.usage), spentHere),
        failure.status,
      );
    }
    throw failure;
  }
}

/**
 * One model turn of several steps: the SDK's loop, tool calls and retries, at most `maxSteps`. With
 * a task, a run whose last step the model declined runs once more from the start on the route's
 * fallback model when it has one (`fallbackModel`, as `runTurn`), with a fresh tools object from
 * the factory; the usage of both runs is counted, the rest is the fallback run's. `onRefusal:
 * 'return'` leaves that second run out, `attempt: 'fallback'` the first.
 */
export async function runModelSteps(input: ModelStepsInput): Promise<ModelStepsResult> {
  const route = input.route ?? 'default';
  // `timeoutMs` bounds the whole turn, a fallback run included.
  const deadline = input.timeoutMs === undefined ? undefined : AbortSignal.timeout(input.timeoutMs);
  const attempt = input.attempt ?? 'primary';
  // Read before any request, so a malformed AI_TASK_OVERRIDES fails the stand-in as it fails live.
  turnSettings(input.task);
  // Never the primary model in the place of the fallback the caller asked for.
  if (attempt === 'fallback' && (input.task === undefined || !fallbackModel(route))) {
    throw new ModelUnavailableError('route', 'model: there is no fallback model to begin on');
  }
  const first = await stepsRun(input, route, attempt, deadline, NO_USAGE);
  if (input.task === undefined || attempt === 'fallback') return first;
  if (first.stop !== 'refusal' || input.onRefusal === 'return' || !fallbackModel(route)) {
    return first;
  }
  const second = await stepsRun(input, route, 'fallback', deadline, first.usage);
  const usage = addUsage(first.usage, second.usage);
  return { ...second, usage, tokens: usage.input + usage.output };
}
