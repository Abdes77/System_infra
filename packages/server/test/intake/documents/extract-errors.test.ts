// Turns that fail (TIMPU2S04): what each failure does to its piece, what it costs, and that no word
// of the document gets out through an error. The first part runs through the real adapter and the AI
// SDK with a stubbed `fetch`, the rest through the hook `ask`.
import { getEventListeners } from 'node:events';
import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from 'ai';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { askModel, ModelUnavailableError, setMockFixtures } from '../../../src/adapters/model.ts';
import { requestTokens } from '../../../src/intake/documents/estimate.ts';
import { intakeExtractHooks } from '../../../src/intake/documents/extract.ts';
import { buildExtractRequest } from '../../../src/intake/documents/request.ts';
import type { ExtractState } from '../../../src/intake/documents/types.ts';
import {
  type Asked,
  askedPieces,
  clear,
  dishes,
  dishNames,
  freshState,
  lineOf,
  type Model,
  names,
  openedState,
  read,
  readRequest,
  rightAnswer,
  rightModel,
  START,
  sumOf,
  turnOf,
  world,
} from './extract-support.ts';

afterEach(() => {
  clear();
  setMockFixtures([]);
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const piece = (from: number, to: number) => ({
  id: `l${from}-${to}`,
  page: 1,
  kind: 'lines' as const,
  from,
  to,
});

/** The worst cost of the piece of lines 1 to 20 of `dishes(20)`. */
const worst = (() => {
  const lines = dishes(20);
  const { tables } = openedState();
  return (
    requestTokens(buildExtractRequest({ piece: piece(1, 20), lines, tables }), 'piece') + 4_000
  );
})();

/** The answer of the provider's API for each request, by its index. */
interface Reply {
  status?: number;
  text?: string;
  stop?: string;
  throws?: Error;
  never?: true;
}

/** The real adapter with a key and a stubbed `fetch`; the first `replies` in turn, then right ones. */
function live(...replies: Reply[]): {
  asked: Asked[];
  written: ReturnType<typeof world>['written'];
} {
  const made = world();
  intakeExtractHooks.ask = (input) => {
    made.asked.push(readRequest(input));
    return askModel(input);
  };
  intakeExtractHooks.ready = null;
  for (const name of ['AI_TASK_OVERRIDES', 'AI_FALLBACK_MODEL', 'AI_BEDROCK_REGION']) {
    vi.stubEnv(name, '');
  }
  vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
  vi.stubEnv('AI_MODEL', 'claude-opus-5-5');
  let index = 0;
  vi.stubGlobal('fetch', async (_url: unknown, init: { body: string; signal?: AbortSignal }) => {
    const reply = replies[index];
    index += 1;
    if (reply?.throws) throw reply.throws;
    if (reply?.never) {
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    }
    const body = JSON.parse(init.body) as { messages: { content: { text: string }[] }[] };
    const user = body.messages[0]?.content[0]?.text as string;
    const right = rightAnswer(
      readRequest({ system: '', tools: {}, messages: [{ role: 'user', content: user }] }),
    );
    const status = reply?.status ?? 200;
    const text = reply?.text ?? JSON.stringify(right);
    return new Response(
      JSON.stringify(
        status === 200
          ? {
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              model: 'answering-model',
              content: text === '' ? [] : [{ type: 'text', text }],
              stop_reason: reply?.stop ?? 'end_turn',
              stop_sequence: null,
              usage: { input_tokens: 30, output_tokens: 12 },
            }
          : { type: 'error', error: { type: 'some_error', message: `refused: ${user}` } },
      ),
      { status, headers: { 'content-type': 'application/json' } },
    );
  });
  return made;
}

describe('a failed turn through the real adapter', () => {
  /** The first turn fails, the piece is halved, and both halves are read. */
  async function halved(reply: Reply, tokens: number, options = {}): Promise<void> {
    const made = live(reply);
    const result = await read(dishes(20), openedState(), options);
    expect(result.ended).toBe('done');
    expect(askedPieces(made.asked)).toEqual(['l1-20', 'l1-10', 'l11-20']);
    expect(names(result.rows)).toEqual(dishNames(1, 20));
    expect(result.state).toMatchObject({ done: ['l1-10', 'l11-20'], open: [], unread: [] });
    // The failed turn, and two of 42.
    expect(result.state.tokens).toBe(tokens + 84);
    expect(sumOf(made.written, 'ai_tokens')).toBe(tokens + 84);
  }

  it('fails: a refusal halves the piece, its usage counted', async () => {
    await halved({ text: '', stop: 'refusal' }, 42);
  });

  it('fails: an answer cut in the middle at the output limit halves the piece, its usage counted', async () => {
    await halved({ text: '{"tables":[{"table":"t1","col', stop: 'max_tokens' }, 42);
  });

  it('fails: an answer that does not fit the schema halves the piece, its usage counted', async () => {
    await halved({ text: '{"tables":"none"}' }, 42);
  });

  it('fails: an empty answer halves the piece, its usage counted', async () => {
    await halved({ text: '' }, 42);
  });

  it('fails: an empty answer at the output limit halves the piece, counted at its worst', async () => {
    await halved({ text: '', stop: 'max_tokens' }, worst);
  });

  for (const status of [400, 413, 422]) {
    it(`fails: a request refused with ${status} halves the piece and costs nothing`, async () => {
      await halved({ status }, 0);
    });
  }

  it('fails: a turn that never answers is given up at its time limit, counted at its worst', async () => {
    await halved({ never: true }, worst, { limits: { turnMs: 1_000 } });
  });

  it('fails: a whole answer that ends at the output limit is good', async () => {
    const { asked } = live({ stop: 'max_tokens' });
    const result = await read(dishes(20), openedState());
    expect(result).toMatchObject({ ended: 'done', state: { done: ['l1-20'], tokens: 42 } });
    expect(asked).toHaveLength(1);
  });

  for (const status of [401, 403, 404]) {
    it(`fails: status ${status} stops the reading as unavailable, the piece as it was`, async () => {
      const { written } = live({ status });
      const state = openedState();
      const result = await read(dishes(20), state);
      expect(result.ended).toBe('unavailable');
      expect(result.state).toEqual({ ...state, pagesCounted: [1] });
      expect(sumOf(written, 'ai_tokens')).toBe(0);
    });
  }

  it('fails: a provider that is overloaded or out of reach is away, asked once, the piece as it was', async () => {
    for (const reply of [
      { status: 429 },
      { status: 500 },
      { status: 529 },
      { throws: new TypeError('fetch failed') },
    ]) {
      const { asked } = live(reply);
      const state = openedState();
      const result = await read(dishes(20), state);
      expect(result.ended).toBe('away');
      expect(result.state).toEqual({ ...state, pagesCounted: [1] });
      // The SDK did not ask again on its own.
      expect(asked).toHaveLength(1);
    }
  });

  it('fails: an answer about a table nobody asked for and lines not shown gives no row and no error', async () => {
    live({
      text: JSON.stringify({
        tables: [
          {
            table: '__proto__',
            columns: ['constructor'],
            rows: [{ lines: [9_999], cells: ['x'] }],
          },
          { table: 't1', columns: [], rows: [{ lines: [1], cells: ['Dish 1'] }] },
        ],
      }),
    });
    const result = await read(dishes(20), openedState());
    expect(result).toMatchObject({ ended: 'done', rows: [] });
    expect(result.state.notices.row_shape).toBe(2);
  });
});

describe('a piece that fails again', () => {
  it('fails: halved down to its smallest, asked once more, then unread with its notice', async () => {
    const { asked } = world((request, index) =>
      request.own && request.own.from <= 5 ? turnOf(undefined) : rightModel(request, index),
    );
    const result = await read(dishes(20), openedState());
    expect(result.ended).toBe('done');
    expect(askedPieces(asked)).toEqual([
      'l1-20',
      ...['l1-10', 'l11-20'],
      ...['l1-5', 'l6-10'],
      'l1-5',
    ]);
    expect(result.state.unread).toEqual([piece(1, 5)]);
    expect(result.state.notices.pieces_unread).toBe(1);
    expect(names(result.rows)).toEqual([...dishNames(11, 20), ...dishNames(6, 10)]);
  });

  it('fails: a piece that is right when asked once more is read', async () => {
    let failures = 0;
    world((request, index) => {
      if (request.own && failures === 0) {
        failures += 1;
        return turnOf(undefined);
      }
      return rightModel(request, index);
    });
    const result = await read(dishes(7), openedState());
    expect(result).toMatchObject({
      ended: 'done',
      state: { done: ['l1-7'], unread: [], open: [] },
    });
  });

  it('fails: neighbouring pieces that stay unread are one entry a page', async () => {
    world(() => turnOf(undefined));
    const lines = [
      ...dishes(23, 1, 1),
      lineOf(24, ' ', 1),
      ...dishes(16, 25, 1),
      ...dishes(10, 41, 2),
    ];
    const result = await read(lines, openedState());
    expect(result.ended).toBe('done');
    expect(result.state.unread).toEqual([
      piece(1, 40),
      { id: 'l41-50', page: 2, kind: 'lines', from: 41, to: 50 },
    ]);
  });

  it('fails: pieces that stay unread are not joined over one that was read', async () => {
    world((request) =>
      turnOf(request.own?.from === 6 ? rightAnswer(request) : undefined, {}, 100, 50),
    );
    const result = await read(dishes(15), openedState(), { limits: { pieceLines: 5 } });
    expect(result.ended).toBe('done');
    expect(result.state.done).toEqual(['l6-10']);
    expect(result.state.unread).toEqual([piece(1, 5), piece(11, 15)]);
  });

  it('fails: an opening that failed once is asked on half of its lines and the reading goes on', async () => {
    const { asked } = world((request, index) =>
      index === 0 ? turnOf({ tables: [], layout: 'poster', turn: 0 }) : rightModel(request, index),
    );
    const result = await read(dishes(100), freshState());
    expect(result.ended).toBe('done');
    expect(names(result.rows)).toEqual(dishNames(1, 100));
    expect(asked[1]?.user).not.toContain('\n31| ');
    expect(result.state.openingTries).toBe(1);
  });

  it('fails: a turn ended by the signal or by an outage is no failure of its piece', async () => {
    const run = new AbortController();
    const made = world(() => new Promise(() => {}));
    setTimeout(() => run.abort(), 10);
    const state = openedState({ open: [{ piece: piece(1, 20), tries: 1 }] });
    const cut = await read(dishes(20), state, { signal: run.signal });
    expect(cut).toMatchObject({ ended: 'more', state: { open: state.open, turnsUsed: 1 } });
    made.asked.length = 0;
    intakeExtractHooks.ask = async () => {
      throw new ModelUnavailableError('provider');
    };
    const away = await read(dishes(20), state);
    expect(away).toMatchObject({ ended: 'away', state: { open: state.open, turnsUsed: 0 } });
    const opening = await read(dishes(20), freshState());
    expect(opening).toMatchObject({ ended: 'away', state: { openingTries: 0, layout: null } });
  });

  it('fails: in a wave with an outage a piece that failed is halved and the good ones are kept', async () => {
    world((request) => {
      if (request.own?.from === 1) throw new ModelUnavailableError('provider');
      if (request.own?.from === 21) return turnOf(undefined);
      return turnOf(rightAnswer(request));
    });
    const result = await read(dishes(80), openedState());
    expect(result.ended).toBe('away');
    expect(result.state.done).toEqual(['l41-60', 'l61-80']);
    expect(result.state.open).toEqual([
      { piece: piece(21, 30), tries: 0 },
      { piece: piece(31, 40), tries: 0 },
    ]);
  });

  it('fails: after an outage the pieces are asked in the order of the document, halves too', async () => {
    let away = true;
    const { asked } = world((request) => {
      if (away && request.own?.from === 1) throw new ModelUnavailableError('provider');
      if (request.own?.from === 21 && request.own.to === 40) return turnOf(undefined);
      return turnOf(rightAnswer(request));
    });
    const first = await read(dishes(60), openedState());
    expect(first.ended).toBe('away');
    away = false;
    asked.length = 0;
    const second = await read(dishes(60), first.state);
    expect(askedPieces(asked)).toEqual(['l1-20', 'l21-30', 'l31-40']);
    expect(names(second.rows)).toEqual(dishNames(1, 40));
  });

  it('fails: a turn that is given up is ended at the provider too, by our time limit and by the signal', async () => {
    const { asked } = world(() => new Promise(() => {}));
    await read(dishes(5), openedState(), { limits: { turnMs: 5 } });
    expect(asked).toHaveLength(2);
    const run = new AbortController();
    setTimeout(() => run.abort(), 5);
    await read(dishes(5), openedState(), { signal: run.signal });
    expect(asked).toHaveLength(3);
    for (const { input } of asked) expect(input.abortSignal?.aborted).toBe(true);
  });

  it('fails: an error nobody expected is away, whatever it is', async () => {
    const thrown = [new Error('odd'), null, undefined, 'text', 7, { name: 'TimeoutError' }];
    for (const error of thrown) {
      world(() => {
        throw error;
      });
      const result = await read(dishes(20), openedState());
      expect(result).toMatchObject({ ended: 'away', state: { tokens: 0, open: [] } });
    }
  });
});

describe('what a turn without an answer costs', () => {
  const failing = async (error: unknown, state: ExtractState = openedState()) => {
    const made = world((request, index) => {
      if (index === 0) throw error;
      return rightModel(request, index);
    });
    const result = await read(dishes(20), state);
    expect(sumOf(made.written, 'ai_tokens')).toBe(result.state.tokens);
    expect(sumOf(made.written, 'ai_tokens.intake.extract')).toBe(result.state.tokens);
    return result;
  };

  it('money: a turn given up at our time limit counts its input and 4,000 output', async () => {
    world((request, index) => (index === 0 ? new Promise(() => {}) : rightModel(request, index)));
    const result = await read(dishes(20), openedState(), { limits: { turnMs: 20 } });
    expect(result.state.tokens).toBe(worst + 300);
    expect(result.usage.output).toBe(4_000 + 100);
  });

  it('money: a turn cut by the signal of the run counts its input and 4,000 output', async () => {
    const run = new AbortController();
    const { written } = world(() => {
      setImmediate(() => run.abort());
      return new Promise(() => {});
    });
    const result = await read(dishes(20), openedState(), { signal: run.signal });
    expect(result).toMatchObject({ ended: 'more', state: { tokens: worst, turnsUsed: 1 } });
    expect(sumOf(written, 'ai_output_tokens')).toBe(4_000);
  });

  it('money: turns of a wave not yet sent when the signal comes cost nothing', async () => {
    const run = new AbortController();
    const { asked } = world(() => {
      run.abort();
      return new Promise(() => {});
    });
    const result = await read(dishes(80), openedState(), { signal: run.signal });
    expect(result).toMatchObject({ ended: 'more', usage: { turns: 1 }, state: { turnsUsed: 1 } });
    expect(asked).toHaveLength(1);
  });

  it('money: the time limit of the adapter, when it comes before ours, counts the same', async () => {
    for (const name of ['TimeoutError', 'AbortError']) {
      const result = await failing(new DOMException('the time is up', name));
      expect(result).toMatchObject({ ended: 'done', state: { tokens: worst + 300 } });
    }
  });

  it('money: NoOutputGeneratedError counts input and 4,000 output', async () => {
    const result = await failing(new NoOutputGeneratedError({ message: 'none' }));
    expect(result.state.tokens).toBe(worst + 300);
  });

  it('money: ModelUnavailableError counts its own usage, often none', async () => {
    const usage = { input: 70, output: 9, cacheRead: 0, cacheWrite: 0 };
    const spent = await failing(new ModelUnavailableError('provider', 'x', usage));
    expect(spent).toMatchObject({ ended: 'away', state: { tokens: 79, turnsUsed: 0 } });
    const free = await failing(new ModelUnavailableError('route'));
    expect(free).toMatchObject({ ended: 'unavailable', state: { tokens: 0, turnsUsed: 0 } });
  });

  it('money: NoObjectGeneratedError counts its usage, and the worst when it tells none', async () => {
    const made = (usage: unknown) =>
      new NoObjectGeneratedError({
        response: { id: 'r', timestamp: new Date(0), modelId: 'm' },
        usage: usage as never,
        finishReason: 'stop',
      });
    const told = await failing(made({ inputTokens: 40, outputTokens: undefined, totalTokens: 55 }));
    expect(told.state.tokens).toBe(55 + 300);
    const none = await failing(made(undefined));
    expect(none.state.tokens).toBe(worst + 300);
  });

  it('money: an outage of many runs uses up neither the budget nor the turns', async () => {
    world(() => {
      throw new ModelUnavailableError('provider');
    });
    let state = openedState({ budget: 25_000 });
    for (let run = 0; run < 150; run++) state = (await read(dishes(100), state)).state;
    expect(state).toEqual({ ...openedState({ budget: 25_000 }), pagesCounted: [1] });
  });
});

describe('nothing leaks', () => {
  const MARKER = 'Geheimnis-7731';

  /** Everything written to stdout and stderr, however it gets there. */
  function listen(): string[] {
    const heard: string[] = [];
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, 'write').mockImplementation((chunk) => {
        heard.push(String(chunk));
        return true;
      });
    }
    for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, name).mockImplementation((...args) => {
        heard.push(
          args
            .map((arg) =>
              arg instanceof Error ? `${arg.stack} ${JSON.stringify(arg)}` : String(arg),
            )
            .join(' '),
        );
      });
    }
    return heard;
  }

  const cause = new Error(`cause ${MARKER}`);
  const errors: [string, unknown][] = [
    ['Error', Object.assign(new Error(`text ${MARKER}`, { cause }), { text: MARKER })],
    ['AbortError', Object.assign(new Error(MARKER, { cause }), { name: 'AbortError' })],
    ...[400, 401, 429, undefined].map((statusCode): [string, unknown] => [
      `APICallError ${statusCode}`,
      new APICallError({
        message: MARKER,
        url: `https://example.test/${MARKER}`,
        requestBodyValues: { messages: [MARKER] },
        responseBody: MARKER,
        ...(statusCode === undefined ? {} : { statusCode }),
        cause,
      }),
    ]),
    [
      'NoObjectGeneratedError',
      new NoObjectGeneratedError({
        message: MARKER,
        cause,
        text: MARKER,
        response: { id: MARKER, timestamp: new Date(0), modelId: MARKER },
        usage: undefined as never,
        finishReason: 'stop',
      }),
    ],
    ['NoOutputGeneratedError', new NoOutputGeneratedError({ message: MARKER, cause })],
    ['ModelUnavailableError', new ModelUnavailableError('provider', MARKER)],
    ['a text', MARKER],
  ];

  it('leak: an error that holds the document in every field gets nowhere', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const heard = listen();
    const results: unknown[] = [];
    for (const [, error] of errors) {
      world(() => {
        throw error;
      });
      results.push(await read(dishes(40), openedState()));
      results.push(await read(dishes(40), freshState()));
    }
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);
    vi.restoreAllMocks();
    expect(JSON.stringify(results)).not.toContain(MARKER);
    expect(heard.join('\n')).not.toContain(MARKER);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('leak: an error that comes after the turn was given up is dropped', async () => {
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const heard = listen();
    const late: ((error: Error) => void)[] = [];
    world(
      () =>
        new Promise((_, reject) => {
          late.push(reject);
        }),
    );
    const result = await read(dishes(10), openedState(), { limits: { turnMs: 5 } });
    for (const reject of late) reject(new Error(MARKER));
    await new Promise((resolve) => setImmediate(resolve));
    process.off('unhandledRejection', unhandled);
    vi.restoreAllMocks();
    expect(late.length).toBeGreaterThan(0);
    expect(result.state.unread).toHaveLength(1);
    expect(heard.join('\n')).not.toContain(MARKER);
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('leak: through the real adapter an error answer that repeats the request is not logged or kept', async () => {
    const heard = listen();
    const results: unknown[] = [];
    const lines = [lineOf(1, `${MARKER} is the word`), ...dishes(10, 2)];
    for (const reply of [
      { status: 400 },
      { status: 403 },
      { status: 500 },
      { text: `{"tables": "${MARKER}"}` },
      { text: MARKER },
      { text: MARKER, stop: 'refusal' },
    ]) {
      live(reply, reply);
      results.push(await read(lines, openedState()));
    }
    vi.restoreAllMocks();
    expect(JSON.stringify(results)).not.toContain(MARKER);
    expect(heard.join('\n')).not.toContain(MARKER);
  });

  it('leak: the state holds names, ids and numbers, no value and no line', async () => {
    const lines = Array.from({ length: 60 }, (_, i) =>
      lineOf(i + 1, `Dish ${i + 1} costs ${i + 1}.50${i % 7 === 0 ? ` ${MARKER}` : ''}`),
    );
    const failing: Model = (request) =>
      request.own?.from === 21 || request.own?.from === 26
        ? turnOf(undefined)
        : turnOf(rightAnswer(request));
    world(failing);
    const { state, rows } = await read(lines, freshState());
    expect(rows.length).toBeGreaterThan(20);
    const text = JSON.stringify(state);
    expect(text).not.toContain(MARKER);
    expect(text).not.toMatch(/\.50|Dish \d/);
    expect(JSON.parse(text)).toEqual(state);
  });

  it('leak: what the database says is logged scrubbed, without a word of the document', async () => {
    const made = world();
    intakeExtractHooks.runtime = {
      get: async () => {
        throw new Error('connection to postgres://user:secret-word@db failed');
      },
    };
    const heard = listen();
    const lines = [lineOf(1, MARKER)];
    const result = await read(lines, openedState());
    vi.restoreAllMocks();
    expect(result).toMatchObject({ ended: 'away', state: openedState() });
    expect(heard.join('\n')).toContain('the tenant could not be read');
    expect(heard.join('\n')).not.toContain('secret-word');
    expect(heard.join('\n')).not.toContain(MARKER);
    expect(made.asked).toEqual([]);
  });

  it('leak: 100 calls leave no timer and no listener behind', async () => {
    const run = new AbortController();
    const added = vi.spyOn(run.signal, 'addEventListener');
    const timers = (): number =>
      process.getActiveResourcesInfo().filter((name) => name === 'Timeout').length;
    const before = timers();
    const { asked } = world((request, index) => {
      if (index % 5 === 1) return new Promise(() => {});
      if (index % 5 === 2) throw new Error('odd');
      if (index % 5 === 3) return turnOf(undefined);
      return rightModel(request, index);
    });
    for (let call = 0; call < 100; call++) {
      await read(dishes(60), call % 2 ? openedState() : freshState(), {
        signal: run.signal,
        // Short: turns that never answer are given up; long enough to hold a timer otherwise.
        limits: { turnMs: 3, turnsPerDocument: 12 },
      });
    }
    // And a turn whose long timer is still far away when the run is cut.
    setTimeout(() => run.abort(), 1);
    intakeExtractHooks.ask = () => new Promise(() => {});
    await read(dishes(60), openedState(), { signal: run.signal, deadline: START + 60_000 });
    expect(asked.length).toBeGreaterThan(200);
    expect(added.mock.calls.length).toBeGreaterThan(200);
    expect(getEventListeners(run.signal, 'abort')).toHaveLength(0);
    expect(timers()).toBeLessThanOrEqual(before);
  });
});
