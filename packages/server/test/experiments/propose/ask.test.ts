// `askProposal` (TAB4S03a): at most two requests, what fits and what does not, what was spent in
// every case, and that nothing of the texts leaves by an error, the console or a report.
import { readFileSync } from 'node:fs';
import { format } from 'node:util';
import type { Json } from '@erp/experiments';
import { settleReports } from '@erp/jobs';
import { APICallError } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  modelHooks,
  type StepPrompt,
  setModelStepListenerForTests,
} from '../../../src/adapters/model.ts';
import { ExperimentError } from '../../../src/experiments/errors.ts';
import type { Reader } from '../../../src/experiments/kinds.ts';
import { askProposal } from '../../../src/experiments/propose/ask.ts';
import {
  by,
  declines,
  kindOf,
  question,
  requestText,
  type Step,
  says,
  scripted,
  submits,
  submitsRaw,
  used,
} from './support.ts';

const FITS = { words: 'Start now' };
const MISFIT = { word: 'Start now' };
const NONE = used(0);
/** Stands in the facts and in what the model hands in; it may be in no error, log or report. */
const MARK = 'PLANTED-7f3a';

const use = (...steps: Step[]) => {
  const model = scripted(...steps);
  modelHooks.languageModel = model;
  return model;
};

beforeEach(() => {
  for (const name of [
    'ANTHROPIC_API_KEY',
    'AI_MODEL',
    'AI_FALLBACK_MODEL',
    'AI_TASK_OVERRIDES',
    'AI_BEDROCK_REGION',
    'AI_BEDROCK_MODEL',
    'AI_BEDROCK_ACCESS_KEY_ID',
    'AI_BEDROCK_SECRET_ACCESS_KEY',
    'AI_BEDROCK_FALLBACK_MODEL',
  ]) {
    vi.stubEnv(name, '');
  }
});

afterEach(() => {
  modelHooks.languageModel = null;
  setModelStepListenerForTests(null);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an answer that fits', () => {
  it('at once: one request with the settings of the task, and the version to the letter', async () => {
    const model = use(submits({ lines: 2, words: 'Start now' }, 'It is shorter.'));
    expect(await askProposal(question())).toEqual({
      kind: 'written',
      content: { lines: 2, words: 'Start now' },
      reason: 'It is shorter.',
      spent: { requests: 1, usage: used(1), model: 'model-a' },
    });
    const [call] = model.doGenerateCalls;
    expect(model.doGenerateCalls).toHaveLength(1);
    expect(call?.maxOutputTokens).toBe(4096);
    expect(call?.providerOptions?.anthropic?.effort).toBe('high');
    // What the model may hand in is the kind's own shape.
    expect(call?.tools).toMatchObject([
      {
        name: 'submit_version',
        inputSchema: { properties: { content: { properties: { words: { type: 'string' } } } } },
      },
    ]);
  });

  it('at the second try: the second request names the problems as paths and codes', async () => {
    const model = use(submits({ words: '', lines: 'two' }), submits(FITS));
    const answer = await askProposal(question());
    expect(answer).toMatchObject({ kind: 'written', content: FITS });
    expect(answer.spent).toEqual({ requests: 2, usage: used(2), model: 'model-a' });
    const second = requestText(model, 1);
    expect(second).toContain('- content.words: too_small');
    expect(second).toContain('- content.lines: invalid_type');
    // Still no word of a customer, and the tool may still be called.
    expect(second).not.toContain('customer');
    expect(model.doGenerateCalls[1]?.toolChoice).toEqual({ type: 'auto' });
  });

  it('two versions in one answer: the first that fits', async () => {
    const both = submits(MISFIT);
    both.content.push(...submits(FITS).content, ...submits({ words: 'Other' }).content);
    use(both);
    expect(await askProposal(question())).toMatchObject({ kind: 'written', content: FITS });
  });
});

describe('two answers that do not fit: two requests, never a third', () => {
  const refused = { kind: 'refused', codes: ['shape'] };
  it.each<[string, Step, Step]>([
    ['both seen by the tool', submits(MISFIT), submits(MISFIT)],
    ['one that misses the schema of the tool', submitsRaw('["a"]'), submits(MISFIT)],
    ['one that is no JSON', submits(MISFIT), submitsRaw('{"content": {"words')],
    ['both unseen by the tool', submitsRaw('null'), submitsRaw('Here it is: {')],
    [
      'a tool that is not there',
      {
        ...submits(FITS),
        content: [{ type: 'tool-call', toolCallId: 'x', toolName: 'start_test', input: '{}' }],
      },
      submits(MISFIT),
    ],
    ['an empty one', submitsRaw(''), submitsRaw('{}')],
  ])('%s', async (_what, first, second) => {
    const model = use(first, second, submits(FITS));
    expect(await askProposal(question())).toEqual({
      ...refused,
      spent: { requests: 2, usage: used(2), model: 'model-a' },
    });
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it.each<[string, Step]>([
    ['a text without a call of the tool', says('I would write: Start now.')],
    ['a refusal, without a fallback model', declines()],
  ])('%s ends it after one request', async (_what, step) => {
    const model = use(step, submits(FITS));
    expect(await askProposal(question())).toEqual({
      ...refused,
      spent: { requests: 1, usage: used(1), model: 'model-a' },
    });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('a misfit and then a refusal, with a fallback model: no run of it begins', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-b');
    const model = use(submits(MISFIT), declines(), submits(FITS));
    expect(await askProposal(question())).toEqual({
      ...refused,
      spent: { requests: 2, usage: used(2), model: 'model-a' },
    });
    expect(model.doGenerateCalls).toHaveLength(2);
  });

  it('a refusal and then a misfit of the fallback model: no third request either', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-b');
    const model = use(declines(), by('model-b', submits(MISFIT)), submits(FITS));
    expect(await askProposal(question())).toEqual({
      ...refused,
      spent: { requests: 2, usage: null, model: null },
    });
    expect(model.doGenerateCalls).toHaveLength(2);
  });
});

describe('what does not fit', () => {
  const problems = async (input: string, kind = kindOf()) => {
    const model = use(submitsRaw(input), submits(FITS));
    await askProposal(question({ kind }));
    const told = requestText(model, 1).split('hand in the whole version once more:')[1] ?? '';
    return [...told.matchAll(/\\n- (\S+: \w+)/g)].map((m) => m[1]);
  };
  const handed = (content: Json, more: Record<string, Json> = { reason: 'Shorter.' }) =>
    JSON.stringify({ content, ...more });

  it('a member the kind does not know, also deep in the content', async () => {
    expect(await problems(handed({ words: 'Go', approved: true }))).toEqual([
      'content.approved: unknown_member',
    ]);
    const deep = kindOf(z.object({ rows: z.array(z.object({ a: z.number() })) }));
    expect(await problems(handed({ rows: [{ a: 1 }, { a: 1, b: 2 }] }), deep)).toEqual([
      'content.rows[1].b: unknown_member',
    ]);
    const strict = kindOf(z.strictObject({ words: z.string() }));
    expect(await problems(handed({ words: 'Go', approved: true }), strict)).toEqual([
      'content.approved: unknown_member',
    ]);
  });

  it('a content that the shape would fill in or change', async () => {
    const filling = kindOf(z.object({ words: z.string().trim(), lines: z.number().default(1) }));
    expect(await problems(handed({ words: ' Go ' }), filling)).toEqual([
      'content.words: other_value',
      'content.lines: required',
    ]);
  });

  it('more than 16,384 bytes, counted as the engine does; exactly so many fit', async () => {
    const around = JSON.stringify({ words: '' }).length;
    expect(await problems(handed({ words: 'x'.repeat(16_385 - around) }))).toEqual([
      'content: size',
    ]);
    // Three bytes each.
    expect(await problems(handed({ words: '€'.repeat(5_500) }))).toEqual(['content: size']);
    const largest = { words: 'x'.repeat(16_384 - around) };
    use(submits(largest));
    expect(await askProposal(question())).toMatchObject({ kind: 'written', content: largest });
  });

  it('texts the database cannot store, in a value, a key and the reason', async () => {
    const any = kindOf(z.record(z.string(), z.json()));
    for (const bad of ['\\u0000', '\\ud83d', '\\ude00']) {
      expect(await problems(`{"content":{"a":["b","${bad}"]},"reason":"r"}`, any)).toEqual([
        'content.a[1]: characters',
      ]);
      const [key] = await problems(`{"content":{"k${bad}":1},"reason":"r"}`, any);
      expect(key).toMatch(/^content\.k\??: characters$/);
      expect(await problems(`{"content":{"a":1},"reason":"r${bad}"}`, any)).toEqual([
        'reason: characters',
      ]);
    }
    use(submits({ words: 'Go 😀' }, 'With a face 😀'));
    expect(await askProposal(question())).toMatchObject({ kind: 'written' });
  });

  it('a reason that is missing, empty, no text or above 1,000 characters; a member beside it', async () => {
    expect(await problems(handed(FITS, {}))).toEqual(['reason: required']);
    expect(await problems(handed(FITS, { reason: ' ' }))).toEqual(['reason: length']);
    expect(await problems(handed(FITS, { reason: ['a'] }))).toEqual(['reason: type']);
    expect(await problems(handed(FITS, { reason: 'x'.repeat(1_001) }))).toEqual(['reason: length']);
    expect(await problems(handed(FITS, { reason: 'r', state: 'started' }))).toEqual([
      'state: unknown_member',
    ]);
    // Characters as the database counts them: a pair is one.
    use(submits(FITS, '😀'.repeat(1_000)));
    expect(await askProposal(question())).toMatchObject({ kind: 'written' });
  });

  it('no content, a number that is none, and a shape that throws', async () => {
    expect(await problems('{"reason":"r"}')).toEqual(['content: required']);
    expect(await problems('{"content":{"words":"Go","lines":1e999},"reason":"r"}')).toEqual([
      'content: json',
    ]);
    const throws = kindOf(
      z.unknown().refine(() => {
        throw new Error(MARK);
      }),
    );
    expect(await problems(handed(FITS), throws)).toEqual(['content: unreadable']);
  });

  it('nested so deep that the SDK itself cannot read it: an answer, no throw, no third request', async () => {
    const any = kindOf(z.json());
    const deep = `${'['.repeat(8_000)}${']'.repeat(8_000)}`;
    const model = use(submitsRaw(`{"content":${deep},"reason":"r"}`), submits(FITS));
    const answer = await askProposal(question({ kind: any }));
    expect(answer.kind).not.toBe('written');
    expect(answer.spent.requests).toBe(model.doGenerateCalls.length);
    expect(model.doGenerateCalls.length).toBeLessThanOrEqual(2);
  });

  it('many problems: 20 are named', async () => {
    const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`m${i}`, i]));
    expect(await problems(handed({ words: 'Go', ...many }))).toHaveLength(20);
  });
});

// ---------- failures ----------

const refusedBy =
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
const hangs: Step = ({ abortSignal }) =>
  new Promise((_resolve, reject) => {
    const end = () => reject(abortSignal?.reason);
    if (abortSignal?.aborted) end();
    abortSignal?.addEventListener('abort', end);
  });
const misfit = submits({ [MARK]: MARK });

interface Failure {
  what: string;
  /** Before the request that fails. */
  steps: Step[];
  last: Step;
  ends?: 'time' | 'caller';
  code: string;
  /** `zero`: the failed request costs nothing. */
  cost: 'zero' | 'unknown';
}
const FAILURES: Failure[] = [[], [misfit]].flatMap((steps) => {
  const place = steps.length === 0 ? 'in the first request' : 'in the second request';
  const failure = (
    what: string,
    last: Step,
    code: string,
    cost: Failure['cost'],
    ends?: Failure['ends'],
  ): Failure => ({ what: `${what} ${place}`, steps, last, code, cost, ...(ends ? { ends } : {}) });
  return [
    failure('an error 400', refusedBy(400), 'failed', 'zero'),
    failure('an error 503', refusedBy(503), 'unavailable', 'zero'),
    failure('a provider out of reach', refusedBy(), 'unavailable', 'unknown'),
    failure('an error of another kind', () => Promise.reject(new Error(MARK)), 'failed', 'unknown'),
    failure('a time limit', hangs, 'timed_out', 'unknown', 'time'),
    failure('an abort', hangs, 'stopped', 'unknown', 'caller'),
  ];
});

/** Everything written to the console and sent to the error reporter while `work` runs. */
async function heard<T>(work: () => Promise<T>): Promise<{ result: T; said: string }> {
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

describe('a failure is a code, with what was spent and without a word of the texts', () => {
  it.each(FAILURES)('$what', async ({ steps, last, ends, code, cost }) => {
    const caller = new AbortController();
    const model = use(...steps, (options) => {
      if (ends === 'caller') setTimeout(() => caller.abort(new Error(MARK)), 5);
      return typeof last === 'function' ? last(options) : last;
    });
    const { result, said } = await heard(() =>
      askProposal(
        question({
          facts: { note: MARK },
          signal: caller.signal,
          timeoutMs: ends === 'time' ? 200 : 20_000,
        }),
      ),
    );
    expect(result).toEqual({
      kind: 'failed',
      code,
      spent: {
        requests: steps.length + 1,
        usage: cost === 'zero' ? used(steps.length) : null,
        model: steps.length === 0 ? null : 'model-a',
      },
    });
    expect(requestText(model, 0)).toContain(MARK);
    expect(JSON.stringify(result) + said).not.toContain(MARK);
  });

  it('answers that do not fit say nothing either', async () => {
    for (const second of [misfit, submitsRaw(`{"content": ${MARK}`), says(MARK), declines()]) {
      use(submitsRaw(`["${MARK}"]`), second);
      const { result, said } = await heard(() =>
        askProposal(question({ facts: { note: MARK }, inUse: { words: MARK } })),
      );
      expect(result).toMatchObject({ kind: 'refused', codes: ['shape'] });
      expect(JSON.stringify(result) + said).not.toContain(MARK);
    }
  });

  it('nothing goes out: stopped before, no key, no eu route, settings that cannot be read', async () => {
    const model = use(submits(FITS));
    const spent = { requests: 0, usage: NONE, model: null };
    const signal = AbortSignal.abort(new Error(MARK));
    expect(await askProposal(question({ signal }))).toEqual({
      kind: 'failed',
      code: 'stopped',
      spent,
    });
    expect(model.doGenerateCalls).toHaveLength(0);

    modelHooks.languageModel = null;
    const fetched = vi.fn();
    vi.stubGlobal('fetch', fetched);
    const unavailable = { kind: 'failed', code: 'unavailable', spent };
    expect(await askProposal(question())).toEqual(unavailable);
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-a');
    // The key of the default route is no reason to ask a question of the eu route.
    expect(await askProposal(question({ route: 'eu' }))).toEqual(unavailable);
    vi.stubEnv('AI_TASK_OVERRIDES', '{oops');
    expect(await askProposal(question())).toEqual({ ...unavailable, code: 'failed' });
    expect(fetched).not.toHaveBeenCalled();
  });

  it('stopped, or out of time, between the first answer and the second request: that is not sent', async () => {
    const caller = new AbortController();
    const model = use(submits(MISFIT), submits(FITS));
    // The listener is called when the first step is finished.
    setModelStepListenerForTests(() => caller.abort());
    expect(await askProposal(question({ signal: caller.signal }))).toEqual({
      kind: 'failed',
      code: 'stopped',
      spent: { requests: 1, usage: used(1), model: 'model-a' },
    });
    expect(model.doGenerateCalls).toHaveLength(1);
  });

  it('stopped after the second answer that does not fit: both were given, so it is `shape`', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-b');
    for (const second of [submits(MISFIT), declines()]) {
      const caller = new AbortController();
      const model = use(submits(MISFIT), second, submits(FITS));
      let steps = 0;
      setModelStepListenerForTests(() => {
        steps += 1;
        if (steps === 2) caller.abort();
      });
      expect(await askProposal(question({ signal: caller.signal }))).toEqual({
        kind: 'refused',
        codes: ['shape'],
        spent: { requests: 2, usage: used(2), model: 'model-a' },
      });
      expect(model.doGenerateCalls).toHaveLength(2);
    }
  });

  it('a kind that writes no versions throws before anything is asked', async () => {
    const model = use(submits(FITS));
    const { propose: _, ...kind } = kindOf();
    await expect(askProposal(question({ kind }))).rejects.toThrow(ExperimentError);
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('what was spent is a sum only when every request is accounted for by one model', () => {
  it('a step without usage: null, also when the other one has it', async () => {
    const without = (result: ReturnType<typeof submits>) => ({
      ...result,
      usage: {
        inputTokens: {
          total: undefined,
          noCache: undefined,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: undefined, text: undefined, reasoning: undefined },
      },
    });
    use(without(submits(FITS)));
    expect((await askProposal(question())).spent).toEqual({
      requests: 1,
      usage: null,
      model: 'model-a',
    });
    use(submits(MISFIT), without(submits(FITS)));
    expect((await askProposal(question())).spent).toEqual({
      requests: 2,
      usage: null,
      model: 'model-a',
    });
  });

  it('two models: null, and the version of the fallback model counts', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-b');
    use(declines(), by('model-b', submits(FITS)));
    expect(await askProposal(question())).toMatchObject({
      kind: 'written',
      content: FITS,
      spent: { requests: 2, usage: null, model: null },
    });
  });

  it('a refusal, and then a fallback model that the provider refuses: the first alone', async () => {
    vi.stubEnv('AI_FALLBACK_MODEL', 'model-b');
    use(declines(), refusedBy(529));
    expect(await askProposal(question())).toEqual({
      kind: 'failed',
      code: 'unavailable',
      spent: { requests: 2, usage: used(1), model: 'model-a' },
    });
  });
});

describe('through the real adapter, with a stubbed fetch', () => {
  const HEADERS = { 'content-type': 'application/json' };
  const message = (input: Json) =>
    JSON.stringify({
      id: 'msg_1',
      type: 'message',
      role: 'assistant',
      model: 'model-live',
      content: [{ type: 'tool_use', id: 'toolu_1', name: 'submit_version', input }],
      stop_reason: 'tool_use',
      usage: { input_tokens: 50, output_tokens: 7 },
    });
  /** Answers with these in turn; a request beyond them is a failure of the test. */
  const live = (...answers: (() => Response)[]) => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_MODEL', 'model-live');
    const spy = vi.fn(async () => {
      const answer = answers.shift();
      if (!answer) throw new Error('no such request');
      return answer();
    });
    vi.stubGlobal('fetch', spy);
    return spy;
  };
  const breaksOff = () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(`{"id":"${MARK}`));
          controller.error(new TypeError('terminated'));
        },
      }),
      { status: 200, headers: HEADERS },
    );
  const noJson = () => new Response(`<p>${MARK}</p>`, { status: 200, headers: HEADERS });
  const status = (code: number) => () =>
    new Response(JSON.stringify({ type: 'error', error: { type: 'x', message: MARK } }), {
      status: code,
      headers: HEADERS,
    });
  const wrong = () => new Response(message({ content: MISFIT, reason: 'r' }), { headers: HEADERS });
  const first = { input: 50, output: 7, cacheRead: 0, cacheWrite: 0 };

  it('an answer that fits', async () => {
    const spy = live(
      () => new Response(message({ content: FITS, reason: 'r' }), { headers: HEADERS }),
    );
    expect(await askProposal(question())).toEqual({
      kind: 'written',
      content: FITS,
      reason: 'r',
      spent: { requests: 1, usage: first, model: 'model-live' },
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Response, string, 'zero' | 'unknown']>([
    ['a 200 whose body breaks off', breaksOff, 'failed', 'unknown'],
    ['a 200 that is no JSON', noJson, 'failed', 'unknown'],
    ['a 400', status(400), 'failed', 'zero'],
    ['a 429', status(429), 'unavailable', 'zero'],
    ['a 503', status(503), 'unavailable', 'zero'],
  ])('%s, asked once and never again', async (_what, response, code, cost) => {
    for (const before of [[], [wrong]]) {
      const spy = live(...before, response);
      const { result, said } = await heard(() => askProposal(question({ facts: { note: MARK } })));
      const known = before.length === 0 ? NONE : first;
      expect(result).toEqual({
        kind: 'failed',
        code,
        spent: {
          requests: before.length + 1,
          usage: cost === 'zero' ? known : null,
          model: before.length === 0 ? null : 'model-live',
        },
      });
      expect(spy).toHaveBeenCalledTimes(before.length + 1);
      expect(JSON.stringify(result) + said).not.toContain(MARK);
    }
  });

  it('a network that fails', async () => {
    const spy = live(() => {
      throw new TypeError('fetch failed');
    });
    expect(await askProposal(question())).toEqual({
      kind: 'failed',
      code: 'unavailable',
      spent: { requests: 1, usage: null, model: null },
    });
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('too long', () => {
  it('a version in use that fills the prompt: 0 requests', async () => {
    const model = use(submits(FITS));
    expect(await askProposal(question({ inUse: { words: 'x'.repeat(32_000) } }))).toEqual({
      kind: 'refused',
      codes: ['too_long'],
      spent: { requests: 0, usage: NONE, model: null },
    });
    expect(model.doGenerateCalls).toHaveLength(0);
  });
});

describe('the route', () => {
  it('has a type case that does not compile without it', () => {
    // `pnpm typecheck` holds the case: an unused `@ts-expect-error` is an error.
    const cases = readFileSync('packages/server/src/experiments/propose/ask.type-cases.ts', 'utf8');
    expect(cases).toMatch(/@ts-expect-error `route` is missing\n\s*return askProposal\(input\);/);
  });
});

describe('two tenants side by side in one process', () => {
  it('never mix, held by a barrier inside `facts` and another one in the model', async () => {
    const barrier = (of: number) => {
      let open = () => {};
      const opened = new Promise<void>((resolve) => {
        open = resolve;
      });
      let waiting = 0;
      return async () => {
        waiting += 1;
        if (waiting === of) open();
        await opened;
      };
    };
    const inFacts = barrier(2);
    const inModel = barrier(2);
    const words: Record<string, string> = { t1: 'ALPHA-WORDS', t2: 'BETA-WORDS' };
    const kind = kindOf();
    const propose = {
      ...(kind.propose as NonNullable<typeof kind.propose>),
      facts: async (read: Reader) => {
        await inFacts();
        return { own: words[(read as { tenantId: string }).tenantId] as string };
      },
    };
    const prompts: StepPrompt[] = [];
    setModelStepListenerForTests((_turn, prompt) => void prompts.push(prompt));
    // Each answers with the words it was shown.
    const answer: Step = async ({ prompt }) => {
      await inModel();
      return submits({ words: /(ALPHA|BETA)-WORDS/.exec(JSON.stringify(prompt))?.[0] ?? '' });
    };
    use(answer, answer);
    const ask = async (tenantId: string) => {
      const read = { scope: 'tenant', tenantId, db: {} } as Reader;
      const facts = await propose.facts(read);
      return askProposal(question({ kind: { ...kind, propose }, facts, route: 'eu' }));
    };
    const answers = await Promise.all([ask('t1'), ask('t2')]);
    expect(answers).toMatchObject([
      { kind: 'written', content: { words: 'ALPHA-WORDS' } },
      { kind: 'written', content: { words: 'BETA-WORDS' } },
    ]);
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(JSON.stringify(prompt).match(/(ALPHA|BETA)-WORDS/g)).toHaveLength(1);
    }
  });
});
