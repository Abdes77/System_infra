// A kind, a question and a scripted model for the tests of `askProposal` and `proposePrompt`.
import { format } from 'node:util';
import type { Json } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { APICallError } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { vi } from 'vitest';
import { type ZodType, z } from 'zod';
import type { TestKind } from '../../../src/experiments/kinds.ts';
import type { AskInput } from '../../../src/experiments/propose/ask.ts';
import { standIns } from '../stand-in-kinds.ts';

export type Result = Awaited<ReturnType<MockLanguageModelV4['doGenerate']>>;
type Options = MockLanguageModelV4['doGenerateCalls'][number];
/** One request: what the model answers, or what happens instead. */
export type Step = Result | ((options: Options) => Result | Promise<Result>);

/** `z.object` drops a member it does not know in silence. */
export const wordsShape = z.object({ words: z.string().min(1), lines: z.number().optional() });

export const kindOf = (
  shape: ZodType = wordsShape,
  about = 'The words on a button.',
): TestKind => ({
  ...standIns().platform,
  key: 'propose_test.words',
  propose: {
    about,
    subjects: async () => ['signup'],
    facts: async () => ({ shown: 1200 }),
    shape,
    prepare: async (_read, _content, id) => ({ ref: `made:${id}` }),
  },
});

export const question = (over: Partial<AskInput> = {}): AskInput => ({
  kind: kindOf(),
  subject: 'signup',
  inUse: { words: 'Sign up' },
  facts: { shown: 1200, chosen: 60 },
  limits: [],
  earlier: [],
  forecast: null,
  route: 'default',
  timeoutMs: 20_000,
  ...over,
});

/** 100 tokens in (30 read from the cache, 10 written to it) and 20 out. */
const USAGE: Result['usage'] = {
  inputTokens: { total: 100, noCache: 60, cacheRead: 30, cacheWrite: 10 },
  outputTokens: { total: 20, text: 20, reasoning: 0 },
};
/** The usage of so many answers together. */
export const used = (answers: number) => ({
  input: 100 * answers,
  output: 20 * answers,
  cacheRead: 30 * answers,
  cacheWrite: 10 * answers,
});

const answer = (content: Result['content'], unified: 'stop' | 'tool-calls'): Result => ({
  content,
  finishReason: { unified, raw: unified === 'stop' ? 'end_turn' : 'tool_use' },
  usage: USAGE,
  warnings: [],
  response: { modelId: 'model-a' },
});
export const says = (text: string): Result => answer([{ type: 'text', text }], 'stop');
export const declines = (): Result => ({
  ...answer([], 'stop'),
  finishReason: { unified: 'content-filter', raw: 'refusal' },
});
let calls = 0;
/** A call of the tool with this input, letter by letter. */
export const submitsRaw = (input: string): Result => {
  calls += 1;
  return answer(
    [{ type: 'tool-call', toolCallId: `call-${calls}`, toolName: 'submit_version', input }],
    'tool-calls',
  );
};
export const submits = (content: Json, reason: Json = 'Shorter words are read by more.'): Result =>
  submitsRaw(JSON.stringify({ content, reason }));
export const by = (modelId: string, result: Result): Result => ({
  ...result,
  response: { modelId },
});

/** A model that answers with these steps; one request more than there are is an error of the test. */
export function scripted(...steps: Step[]): MockLanguageModelV4 {
  let next = 0;
  return new MockLanguageModelV4({
    modelId: 'model-a',
    doGenerate: async (options) => {
      const step = steps[next];
      next += 1;
      if (step === undefined) throw new Error('the script has no such request');
      return typeof step === 'function' ? step(options) : step;
    },
  });
}

/** Everything a request held, as one text: the instructions, the messages and the tool. */
export const requestText = (model: MockLanguageModelV4, at: number): string => {
  const { prompt, tools } = model.doGenerateCalls[at] as Options;
  return JSON.stringify({ prompt, tools });
};

// ---------- failures ----------

/** Stands in the facts and in what the model hands in; it may be in no error, log or report. */
export const MARK = 'PLANTED-7f3a';

export const refusedBy =
  (statusCode?: number): Step =>
  () => {
    throw new APICallError({
      message: `refused ${MARK}`,
      url: 'https://provider.invalid',
      requestBodyValues: { facts: MARK },
      responseBody: MARK,
      ...(statusCode === undefined ? {} : { statusCode }),
    });
  };
/** Never answers; ends as a request does when its signal ends. */
export const hangs: Step = ({ abortSignal }) =>
  new Promise((_resolve, reject) => {
    const end = () => reject(abortSignal?.reason);
    if (abortSignal?.aborted) end();
    abortSignal?.addEventListener('abort', end);
  });

/** Everything written to the console and sent to the error reporter while `work` runs. */
export async function heard<T>(work: () => Promise<T>): Promise<{ result: T; said: string }> {
  const said: string[] = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation((...args) => void said.push(format(...args)));
  }
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.invalid/1');
  const before = globalThis.fetch;
  vi.stubGlobal('fetch', async (url: unknown, init?: { body?: string }) => {
    if (!String(url).includes('sentry')) return before(url as string, init as RequestInit);
    said.push(String(init?.body));
    return new Response();
  });
  const result = await work();
  await settleReports();
  return { result, said: said.join('\n') };
}
