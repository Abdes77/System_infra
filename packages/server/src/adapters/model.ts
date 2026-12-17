// Model adapter (SPEC R60; design part 13, 2.15 and 4.2): one model turn, in one shape for every
// caller. Live mode is on when ANTHROPIC_API_KEY or any of the four AI_BEDROCK_* route settings is
// set; then the turn goes to the provider through the Vercel AI SDK (`generateText`), and a route
// without its settings throws `ModelUnavailableError('route')` before any request. The default route
// is Anthropic: the model id comes from the task's settings (`ai/tasks.ts`; `'default'` is AI_MODEL,
// required then, no default in code), with the task's effort and output limit, and the system text
// and the last tool marked for prompt caching. The `eu` route arrives with T13CS08. Without any of
// those settings a scripted stand-in answers: it replays tool calls and texts from fixtures, so tests
// and a local run need no account.
//
// The adapter runs ONE turn and never executes a tool: the tools are declared without an
// `execute`, the caller (procedures/ai.ts) runs them through the record store and calls again.
import { createAnthropic } from '@ai-sdk/anthropic';
import {
  type FinishReason,
  generateText,
  jsonSchema,
  type LanguageModelUsage,
  type ModelMessage as SdkMessage,
  type SystemModelMessage,
  type ToolSet,
  tool,
} from 'ai';
import { z } from 'zod';
import { type AiTask, taskSettings } from '../ai/tasks.ts';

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

/** Where a request is processed: the default provider, or the EU (T13CS08). */
export type AiRoute = 'default' | 'eu';

export interface AskModelInput {
  task: AiTask;
  system: string;
  messages: readonly ModelMessage[];
  tools: ModelTools;
  route?: AiRoute;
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
}

export interface AskTextInput {
  task: AiTask;
  system: string;
  user: string;
  /** Instead of the task's output limit. */
  maxOutputTokens?: number;
  route?: AiRoute;
}
/** One text answer without tools. */
export interface TextAnswer {
  text: string;
  tokens: number;
  usage: ModelUsage;
  model: string;
  stop: ModelStop;
}

/** The route cannot be used (not configured), or the provider is out of reach. */
export class ModelUnavailableError extends Error {
  readonly reason: 'route' | 'provider';
  constructor(reason: 'route' | 'provider', message?: string) {
    super(message ?? `model: the ${reason} is unavailable`);
    this.name = 'ModelUnavailableError';
    this.reason = reason;
  }
}

/** One turn as the adapter runs it: `askModel`'s input, or `askText`'s as one user message. */
interface TurnRequest extends AskModelInput {
  /** `askText`: one text answer, no tools. */
  textOnly: boolean;
  maxOutputTokens?: number;
}

// ---------- stand-in ----------

/**
 * One scripted turn: tool calls to make, or the final text. `{{last}}` is the last tool output.
 * `refusal: true` declines: no text, no tool calls, stop `refusal`.
 */
export interface MockStep {
  text?: string;
  toolCalls?: { name: string; input: unknown }[];
  refusal?: boolean;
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

/** The scripted step of a turn: the fixture's next one, else the default conversation. */
function scriptedStep(input: TurnRequest): { step: number; scripted: MockStep } {
  const user = lastUserText(input.messages);
  const fixture = fixtures.find((f) => user.toLowerCase().includes(f.match.toLowerCase()));
  if (input.textOnly) {
    // One text answer: the fixture's first step without its tool calls, else an echo.
    const first = fixture?.steps[0];
    if (!fixture) return { step: 0, scripted: { text: `[mock] ${user.slice(0, 200)}` } };
    return {
      step: 0,
      scripted: first?.refusal ? { refusal: true } : { text: first?.text ?? '' },
    };
  }
  const step = stepIndex(input.messages);
  const scripted = fixture
    ? (fixture.steps[step] ?? { text: '' })
    : defaultStep(input.messages, step);
  return { step, scripted };
}

function mockTurn(input: TurnRequest, route: AiRoute): ModelTurn {
  const { step, scripted } = scriptedStep(input);
  const last = lastToolResults(input.messages)
    .map((r) => JSON.stringify(r.output))
    .join(' ');
  const refused = scripted.refusal === true;
  const text = refused ? '' : (scripted.text ?? '').replaceAll('{{last}}', last);
  const toolCalls = refused
    ? []
    : (scripted.toolCalls ?? []).map((c, at) => ({
        id: callId(step, at),
        name: c.name,
        input: c.input,
      }));
  const usage: ModelUsage = {
    input:
      estimateTokens(input.system) +
      input.messages.reduce((n, m) => n + estimateTokens(JSON.stringify(m)), 0),
    output: estimateTokens(text) + estimateTokens(JSON.stringify(toolCalls)),
    cacheRead: 0,
    cacheWrite: 0,
  };
  return {
    text,
    toolCalls,
    tokens: usage.input + usage.output,
    usage,
    model: route === 'eu' ? 'mock-eu' : 'mock',
    stop: refused ? 'refusal' : toolCalls.length > 0 ? 'tool_use' : 'end',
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

/** The SDK's usage as the adapter reports it; the SDK's `inputTokens` already counts the cache. */
function usageOf(usage: LanguageModelUsage): ModelUsage {
  return {
    input: usage.inputTokens ?? 0,
    output: usage.outputTokens ?? 0,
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

/** A live turn on the default route (Anthropic). */
async function anthropicTurn(input: TurnRequest): Promise<ModelTurn> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    throw new ModelUnavailableError(
      'route',
      'model: ANTHROPIC_API_KEY is not set for the default route',
    );
  }
  const settings = taskSettings(input.task);
  const modelId = settings.model === 'default' ? process.env.AI_MODEL : settings.model;
  if (!modelId) throw new Error('model: AI_MODEL is required when ANTHROPIC_API_KEY is set');
  const anthropic = createAnthropic({ apiKey: key });
  const system: SystemModelMessage = {
    role: 'system',
    content: input.system,
    providerOptions: CACHED,
  };
  const result = await generateText({
    model: anthropic(modelId),
    instructions: system,
    messages: toSdkMessages(input.messages),
    tools: input.textOnly ? undefined : toSdkTools(input.tools),
    maxOutputTokens: input.maxOutputTokens ?? settings.maxOutputTokens,
    // The provider sends it as `output_config.effort`. No `thinking`: the model always thinks.
    providerOptions: { anthropic: { effort: settings.effort } },
  });
  const usage = usageOf(result.usage);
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
    stop: stopOf(result.finishReason, result.rawFinishReason),
  };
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

/** The one path of every turn: the task's settings, then the live route or the stand-in. */
async function runTurn(input: TurnRequest): Promise<ModelTurn> {
  const route = input.route ?? 'default';
  // Read on every turn, so a malformed AI_TASK_OVERRIDES fails the stand-in as it fails live.
  taskSettings(input.task);
  if (!liveMode()) return mockTurn(input, route);
  if (route === 'eu') {
    throw new ModelUnavailableError('route', 'model: the eu route is not configured');
  }
  return anthropicTurn(input);
}

/** One model turn of a task, with tools. */
export async function askModel(input: AskModelInput): Promise<ModelTurn> {
  return runTurn({ ...input, textOnly: false });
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
