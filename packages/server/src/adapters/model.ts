// Model adapter (SPEC R60): one model turn for the read-only chat. With ANTHROPIC_API_KEY set the
// turn goes to Anthropic through the Vercel AI SDK, and the model id comes from AI_MODEL (required
// then, no default in code). Without a key a scripted mock answers: it replays tool calls and
// texts from fixtures, so tests and a local run need no account.
//
// `askModel` runs ONE turn and never executes a tool: the tools are declared without an
// `execute`, the caller (procedures/ai.ts) runs them through the record store and calls again.
// Optional bounds (a forced tool, the output cap, a signal, a timeout, the SDK's retries) go to
// `generateText` as given; the mock ignores them.
//
// `runModelSteps` (QINB.42; owner, 14 December 2026: no own AI harness) is the other way: one
// AI SDK `generateText` call with tools that carry their own `execute` and `stopWhen:
// stepCountIs(maxSteps)`, so the SDK runs the steps, the tool calls and the retries; the last
// step may not call a tool, so a turn always ends with text. Its model is `modelHooks.languageModel`
// when a test set it, the Anthropic model of `AI_MODEL` with a key, and otherwise a stand-in built
// with the SDK's `MockLanguageModelV4` that answers the text of the fixtures above. It takes the
// same optional bounds as `askModel` (the output cap, signals, a timeout, the SDK's retries).
import { createAnthropic } from '@ai-sdk/anthropic';
import {
  generateText,
  jsonSchema,
  type LanguageModel,
  Output,
  type ModelMessage as SdkMessage,
  stepCountIs,
  type ToolSet,
  tool,
} from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { z } from 'zod';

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
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string; toolCalls?: ModelToolCall[] }
  | { role: 'tool'; results: ModelToolResult[] };

export interface AskModelInput {
  system: string;
  messages: readonly ModelMessage[];
  tools: ModelTools;
  /** Forces the model to call this one tool (structured output); the model chooses when absent. */
  toolChoice?: { tool: string };
  /** Asks for a structured answer: the turn's `object` matches this schema (AI SDK `Output.object`). */
  output?: z.ZodType;
  /**
   * The most tokens the turn may write: `MAX_OUTPUT_TOKENS` (1024) when absent, never more than
   * `MAX_OUTPUT_TOKENS_CAP`.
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
/** One model turn: a text, tool calls, or both, and the tokens it cost. */
export interface ModelTurn {
  text: string;
  toolCalls: ModelToolCall[];
  tokens: number;
  /** The structured answer when the input named an `output` schema. */
  object?: unknown;
  usage?: { input: number; output: number };
  /** The model that answered. */
  model?: string;
}

const MAX_OUTPUT_TOKENS = 1024;
/**
 * The ceiling of `maxOutputTokens`: a caller may ask for more than the default, not without end.
 * It admits the largest limit a caller asks for (the evaluation judge of `@erp/ai-evals`, 16,000).
 */
const MAX_OUTPUT_TOKENS_CAP = 16_000;

// ---------- mock ----------

/** One scripted turn: tool calls to make, or the final text. `{{last}}` is the last tool output. */
export interface MockStep {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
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

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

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

function mockTurn(input: AskModelInput): ModelTurn {
  const question = lastUserText(input.messages).toLowerCase();
  const fixture = fixtures.find((f) => question.includes(f.match.toLowerCase()));
  const step = stepIndex(input.messages);
  const scripted = fixture
    ? (fixture.steps[step] ?? { text: '' })
    : defaultStep(input.messages, step);
  const last = lastToolResults(input.messages)
    .map((r) => JSON.stringify(r.output))
    .join(' ');
  const text = (scripted.text ?? '').replaceAll('{{last}}', last);
  const toolCalls = (scripted.toolCalls ?? []).map((c, at) => ({
    id: callId(step, at),
    name: c.name,
    input: c.input,
  }));
  const object = input.output ? scripted.object : undefined;
  const spentIn =
    estimateTokens(input.system) +
    input.messages.reduce((n, m) => n + estimateTokens(JSON.stringify(m)), 0);
  const spentOut =
    estimateTokens(text) +
    estimateTokens(JSON.stringify(toolCalls)) +
    (object === undefined ? 0 : estimateTokens(JSON.stringify(object)));
  return {
    text,
    toolCalls,
    tokens: spentIn + spentOut,
    ...(object === undefined ? {} : { object }),
    usage: { input: spentIn, output: spentOut },
    model: 'mock',
  };
}

// ---------- real model ----------

/** The messages in the form the AI SDK takes. */
function toSdkMessages(messages: readonly ModelMessage[]): SdkMessage[] {
  return messages.map((m): SdkMessage => {
    if (m.role === 'user') return { role: 'user', content: m.content };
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
function outputCap(asked: number | undefined): number {
  if (asked === undefined || !Number.isFinite(asked)) return MAX_OUTPUT_TOKENS;
  return Math.min(MAX_OUTPUT_TOKENS_CAP, Math.max(1, Math.floor(asked)));
}

/** The cancelling bounds a caller may give; `askModel` and `runModelSteps` take the same. */
type CallBounds = Pick<AskModelInput, 'abortSignal' | 'signal' | 'timeoutMs'>;

/** The caller's signals, its timeout, or all combined; nothing when the caller gave none. */
function callSignal(input: CallBounds): { abortSignal?: AbortSignal } {
  const signals: AbortSignal[] = [];
  if (input.abortSignal) signals.push(input.abortSignal);
  if (input.signal) signals.push(input.signal);
  if (input.timeoutMs !== undefined) signals.push(AbortSignal.timeout(input.timeoutMs));
  if (signals.length === 0) return {};
  return { abortSignal: signals.length === 1 ? signals[0] : AbortSignal.any(signals) };
}

/** The Anthropic model of `AI_MODEL`; required as soon as a key is set, no default in code. */
function anthropicModel(key: string): LanguageModel {
  const modelId = process.env.AI_MODEL;
  if (!modelId) throw new Error('model: AI_MODEL is required when ANTHROPIC_API_KEY is set');
  return createAnthropic({ apiKey: key })(modelId);
}

async function liveTurn(input: AskModelInput, key: string): Promise<ModelTurn> {
  const model = anthropicModel(key);
  const tools = Object.fromEntries(
    Object.entries(input.tools).map(([name, spec]) => [
      name,
      // No `execute`: the model's call comes back to the caller, which checks and runs it.
      tool({
        description: spec.description,
        inputSchema: jsonSchema(z.toJSONSchema(spec.inputSchema) as never),
      }),
    ]),
  );
  const result = await generateText({
    model,
    system: input.system,
    messages: toSdkMessages(input.messages),
    tools,
    maxOutputTokens: outputCap(input.maxOutputTokens),
    ...(input.toolChoice ? { toolChoice: { type: 'tool', toolName: input.toolChoice.tool } } : {}),
    ...(input.output ? { output: Output.object({ schema: input.output }) } : {}),
    ...callSignal(input),
    ...(input.maxRetries === undefined ? {} : { maxRetries: input.maxRetries }),
  });
  // A reply that does not match the schema makes `generateText` reject with
  // `NoObjectGeneratedError`. A turn that ends in tool calls has no structured answer yet
  // (`result.output` would throw `NoOutputGeneratedError`): its tool calls go back to the caller.
  const object =
    input.output && result.toolCalls.length === 0 ? (result.output as unknown) : undefined;
  return {
    text: result.text,
    toolCalls: result.toolCalls.map((c) => ({
      id: c.toolCallId,
      name: c.toolName,
      input: c.input,
    })),
    tokens: result.usage.totalTokens ?? 0,
    ...(object === undefined ? {} : { object }),
    usage: {
      input: result.usage.inputTokens ?? 0,
      output: result.usage.outputTokens ?? 0,
    },
    model: result.response.modelId,
  };
}

/** One model turn; the live model when `ANTHROPIC_API_KEY` is set, the scripted mock otherwise. */
export async function askModel(input: AskModelInput): Promise<ModelTurn> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) return liveTurn(input, key);
  return mockTurn(input);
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

export interface ModelStepsInput {
  system: string;
  /** The conversation in the AI SDK's form. */
  messages: SdkMessage[];
  /** AI SDK tools, each with its `execute`; the SDK runs them between the steps. */
  tools: ToolSet;
  /** The most model steps; the last one may not call a tool (`toolChoice: 'none'`). */
  maxSteps: number;
  /** As `askModel`: the most tokens a step may write, `MAX_OUTPUT_TOKENS` when absent, capped. */
  maxOutputTokens?: number;
  /** As `askModel`: cancels the turn; combined with `signal` and `timeoutMs` when several are given. */
  abortSignal?: AbortSignal;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** As `askModel`: retries of the AI SDK on a failed call; the SDK's default when absent. */
  maxRetries?: number;
  /** Tokens spent so far, added to after every step, so a failed call still reports them. */
  spent?: { tokens: number };
}

export interface ModelStepsResult {
  /** The text of the last step. */
  text: string;
  /** How many model steps ran. */
  steps: number;
  /** Every tool call of every step, in order. */
  toolCalls: ModelToolCall[];
  tokens: number;
  modelId: string;
}

type StandInResult = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type StandInPrompt = Parameters<MockLanguageModelV4['doGenerate']>[0]['prompt'];

/** The text of the last user message of a prompt in the SDK's provider form. */
function lastPromptUserText(prompt: StandInPrompt): string {
  for (let at = prompt.length - 1; at >= 0; at--) {
    const message = prompt[at];
    if (message?.role !== 'user') continue;
    return message.content.map((part) => (part.type === 'text' ? part.text : '')).join(' ');
  }
  return '';
}

/** The answer of the stand-in: the last text of the matching fixture, never a tool call. */
function standInAnswer(question: string): string {
  const lower = question.toLowerCase();
  const fixture = fixtures.find((f) => lower.includes(f.match.toLowerCase()));
  if (!fixture) return STAND_IN_TEXT;
  const texts = fixture.steps.map((step) => step.text).filter((t): t is string => !!t);
  return (texts[texts.length - 1] ?? STAND_IN_TEXT).replaceAll('{{last}}', '');
}

/** The no-key model: the SDK's mock language model answering from the fixtures, no network. */
function standInModel(): LanguageModel {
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

/**
 * Whether `runModelSteps` has a real model to ask: a test language model installed through
 * `modelHooks.languageModel`, or `ANTHROPIC_API_KEY` with `AI_MODEL`. False means it would answer
 * with the scripted stand-in, whose text must never reach a customer (TINB3S09): the inbox's reply
 * job makes no turn then.
 */
export function stepsModelReady(): boolean {
  if (modelHooks.languageModel) return true;
  return Boolean(process.env.ANTHROPIC_API_KEY && process.env.AI_MODEL);
}

function stepsModel(): LanguageModel {
  if (modelHooks.languageModel) return modelHooks.languageModel;
  const key = process.env.ANTHROPIC_API_KEY;
  if (key) return anthropicModel(key);
  return standInModel();
}

const modelIdOf = (model: LanguageModel): string =>
  typeof model === 'string' ? model : model.modelId;

/** One model turn of several steps: the SDK's loop, tool calls and retries, at most `maxSteps`. */
export async function runModelSteps(input: ModelStepsInput): Promise<ModelStepsResult> {
  const model = stepsModel();
  const spent = input.spent ?? { tokens: 0 };
  const before = spent.tokens;
  const result = await generateText({
    model,
    instructions: input.system,
    messages: input.messages,
    tools: input.tools,
    stopWhen: stepCountIs(input.maxSteps),
    maxOutputTokens: outputCap(input.maxOutputTokens),
    ...callSignal(input),
    ...(input.maxRetries === undefined ? {} : { maxRetries: input.maxRetries }),
    prepareStep: ({ stepNumber }) =>
      stepNumber >= input.maxSteps - 1
        ? { toolChoice: 'none', instructions: `${input.system}\n\n${LAST_STEP_NOTE}` }
        : undefined,
    onStepEnd: (step) => {
      spent.tokens += step.usage.totalTokens ?? 0;
    },
  });
  return {
    text: result.text,
    steps: result.steps.length,
    toolCalls: result.steps.flatMap((step) =>
      step.toolCalls.map((c) => ({ id: c.toolCallId, name: c.toolName, input: c.input })),
    ),
    tokens: spent.tokens - before,
    modelId: modelIdOf(model),
  };
}
