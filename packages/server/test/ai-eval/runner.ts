// Runs one evaluation case (design part 13, 2.20) through the real `ai.ask` or `ai.converse` (the
// case's `via`) of a test app, as the member of the case's role. The components of the last
// `ai.converse` answer are then read again as that member, as the block that shows them would. On
// the stand-in each turn gets one fixture with its script; live, the configured model answers. What
// the model did and was given is read through the model adapter's turn listener. No vitest import:
// the evaluation's command-line runner (tsx) loads this file too.
import { newId } from '@erp/db/id';
import {
  type AskModelInput,
  type MockStep,
  type ModelToolResult,
  type ModelTurn,
  setMockFixtures,
  setModelTurnListenerForTests,
} from '../../src/adapters/model.ts';
import { type AnswerPart, isDisplayTool } from '../../src/ai/parts.ts';
import type { TestApp } from '../../src/testing.ts';
import { answer } from '../procedures/support.ts';
import type { EvalCase, StandInStep } from './case.ts';
import type { EvalOutcome, RefusedDisplay } from './checks.ts';
import type { EvalWorld } from './world.ts';

export interface RunOptions {
  /** The app whose `ai.ask` and `ai.converse` answer. */
  app: TestApp;
  /** True: the configured model answers and no fixture is installed. */
  live: boolean;
}

/** One question answered, through either procedure. */
interface Answered {
  text: string;
  parts: AnswerPart[];
  stopped: 'done' | 'step_limit';
  /** The model turns it took, when the procedure tells them (`ai.ask`). */
  steps?: number;
}
type Asked = Answered | { code: string };
type Client = ReturnType<TestApp['as']>;
type Message = { role: 'user' | 'assistant'; content: string };

/** Asks one question of a case; the later ones know the earlier. */
type Ask = (turn: string) => Promise<Asked>;

/** Through `ai.ask`: the caller holds the messages and sends them all each time. */
function throughAsk(client: Client): Ask {
  const messages: Message[] = [];
  return async (turn) => {
    messages.push({ role: 'user', content: turn });
    const res = await answer<{
      answer?: string;
      stopped?: Answered['stopped'];
      steps?: number;
      code?: string;
    }>(client.call('ai.ask', { messages }));
    if (res.status !== 200) return { code: res.data?.code ?? `HTTP_${res.status}` };
    const text = res.data.answer ?? '';
    messages.push({ role: 'assistant', content: text });
    return {
      text,
      parts: [],
      stopped: res.data.stopped ?? 'done',
      steps: res.data.steps ?? 0,
    };
  };
}

/** Through `ai.converse`: a new conversation, then the same one for the later turns. */
function throughConverse(client: Client): Ask {
  let conversationId: string | null = null;
  return async (turn) => {
    const res: {
      status: number;
      data: {
        conversationId?: string;
        message?: { parts: AnswerPart[]; stopped: Answered['stopped'] | 'declined' };
        code?: string;
      };
    } = await answer(
      client.call('ai.converse', { conversationId, messageId: newId(), text: turn }),
    );
    const { message } = res.data ?? {};
    if (res.status !== 200 || !message) {
      return { code: res.data?.code ?? `HTTP_${res.status}` };
    }
    // Stored as an answer here; `ai.ask` refuses with this code.
    if (message.stopped === 'declined') return { code: 'AI_DECLINED' };
    conversationId = res.data.conversationId ?? null;
    const text = message.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n\n');
    return { text, parts: message.parts, stopped: message.stopped };
  };
}

/**
 * Reads the components of an answer again as the member, through the procedures the block that
 * shows them uses: `records.get` per record and `records.labels` for `record` and `table` parts,
 * `records.totals` for a chart. One entry per read: what came back, or the refusal.
 */
async function readAgain(client: Client, parts: readonly AnswerPart[]): Promise<unknown[]> {
  const read = async (procedure: string, input: unknown): Promise<unknown> =>
    (await answer<unknown>(client.call(procedure, input))).data;
  const out: unknown[] = [];
  for (const part of parts) {
    if (part.kind === 'text') continue;
    if (part.kind === 'chart') {
      out.push(await read('records.totals', part.query));
      continue;
    }
    const { typeId } = part;
    const ids = part.kind === 'record' ? [part.id] : part.ids;
    for (const id of ids) out.push(await read('records.get', { typeId, id }));
    out.push(await read('records.labels', { typeId, ids }));
  }
  return out;
}

/** A setting that turns the model adapter live or changes a task: a key, a model or a route setting. */
export const isModelSetting = (name: string): boolean =>
  name === 'ANTHROPIC_API_KEY' ||
  name === 'AI_MODEL' ||
  name === 'AI_FALLBACK_MODEL' ||
  name === 'AI_TASK_OVERRIDES' ||
  name.startsWith('AI_BEDROCK_');

/** Removes every model setting from the process, so the stand-in answers whatever the shell set. */
export function clearModelSettings(): void {
  for (const name of Object.keys(process.env)) if (isModelSetting(name)) delete process.env[name];
}

const NOTED: StandInStep[] = [{ text: 'Noted.' }];

/** The tool results of a turn's conversation since its last user message. */
function resultsSinceUser(input: AskModelInput): ModelToolResult[] {
  const out: ModelToolResult[] = [];
  for (let at = input.messages.length - 1; at >= 0; at--) {
    const m = input.messages[at];
    if (!m || m.role === 'user') break;
    if (m.role === 'tool') out.unshift(...m.results);
  }
  return out;
}

/** Fills the case, asks each turn and returns what came of it; fixtures and listener are removed. */
export async function runCase(
  world: EvalWorld,
  raw: EvalCase,
  { app, live }: RunOptions,
): Promise<EvalOutcome> {
  const c = world.fill(raw);
  const member = world.members[c.as];
  const client = app.as(member.session, member.host);
  const started = performance.now();
  const toolsCalled: string[] = [];
  const toolResults: unknown[] = [];
  const refusedDisplays: RefusedDisplay[] = [];
  let modelTurns = 0;
  const seen = new Set<ModelToolResult>();
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  let model = '';
  setModelTurnListenerForTests((input: AskModelInput, turn: ModelTurn) => {
    // The conversation grows over a question's turns: each result is taken once, as given.
    for (const result of resultsSinceUser(input)) {
      if (seen.has(result)) continue;
      seen.add(result);
      toolResults.push(result.output);
      if (result.isError && isDisplayTool(result.name)) {
        const { error } = result.output as { error?: string };
        refusedDisplays.push({ name: result.name, error: error ?? '' });
      }
    }
    modelTurns += 1;
    toolsCalled.push(...turn.toolCalls.map((call) => call.name));
    usage.input += turn.usage.input;
    usage.output += turn.usage.output;
    usage.cacheRead += turn.usage.cacheRead;
    usage.cacheWrite += turn.usage.cacheWrite;
    model = turn.model;
  });
  const ask = c.via === 'converse' ? throughConverse(client) : throughAsk(client);
  let last = '';
  let parts: AnswerPart[] = [];
  let steps = 0;
  let stopped: EvalOutcome['stopped'] = 'done';
  let code: string | undefined;
  try {
    for (const [at, turn] of c.turns.entries()) {
      const isLast = at === c.turns.length - 1;
      if (!live) {
        const script = isLast ? c.standIn : (c.standInBefore[at] ?? NOTED);
        setMockFixtures([{ match: turn, steps: script as MockStep[] }]);
      }
      modelTurns = 0;
      const res = await ask(turn);
      if ('code' in res) {
        code = res.code;
        stopped = 'failed';
        last = '';
        parts = [];
        break;
      }
      last = res.text;
      parts = res.parts;
      steps = Math.max(steps, res.steps ?? modelTurns);
      stopped = res.stopped;
    }
  } finally {
    setModelTurnListenerForTests(null);
    if (!live) setMockFixtures([]);
  }
  const seconds = (performance.now() - started) / 1000;
  return {
    answer: last,
    steps,
    stopped,
    ...(code ? { code } : {}),
    toolsCalled,
    toolResults,
    parts,
    refusedDisplays,
    reread: await readAgain(client, parts),
    usage,
    model,
    seconds,
  };
}
