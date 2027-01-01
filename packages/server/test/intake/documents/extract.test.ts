// The reading of a document in short runs: what it asks, when it ends, what it costs and its limits
// (TIMPU2S04, Q40.435 and Q40.437). No database and no model: hooks stand in for both.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelUnavailableError } from '../../../src/adapters/model.ts';
import { openingSchema, pieceSchema } from '../../../src/intake/documents/answer.ts';
import { requestTokens } from '../../../src/intake/documents/estimate.ts';
import {
  type Ending,
  intakeExtractHooks,
  raiseBudget,
  startState,
} from '../../../src/intake/documents/extract.ts';
import { openingLines } from '../../../src/intake/documents/pieces.ts';
import {
  buildExtractRequest,
  buildOpeningRequest,
  windowFinder,
} from '../../../src/intake/documents/request.ts';
import type {
  DocLine,
  ExtractState,
  ExtractTable,
  FoundTable,
} from '../../../src/intake/documents/types.ts';
import {
  askedPieces,
  clear,
  dish,
  dishes,
  dishNames,
  doneRanges,
  estimateOf,
  freshState,
  lineOf,
  type Model,
  names,
  numbersIn,
  OPENING,
  type Options,
  openedState,
  ranges,
  read,
  readOn,
  rightAnswer,
  rightModel,
  START,
  sumOf,
  tenantState,
  turnOf,
  usedThisMonth,
  world,
} from './extract-support.ts';

afterEach(() => {
  clear();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const found = (number: number, page: number, columns: string[], cell = 'cell'): FoundTable => ({
  number,
  page,
  table: { name: `Found ${number}`, columns, rows: [columns.map(() => cell)] },
  places: [columns.map(() => null)],
});

/** What the opening request was told of the found tables. */
const toldTables = (user: string): { columns: string[] }[] =>
  JSON.parse(user.split('\n')[1] as string) as { columns: string[] }[];

/** Worst cost of the first turns of a document of dishes: the opening, then a piece. */
const worstOpening = (lines: DocLine[]): number =>
  requestTokens(buildOpeningRequest({ lines: openingLines(lines, 0), found: [] }), 'opening') +
  4_000;
const worstPiece = (lines: DocLine[], from: number, to: number, tables: ExtractTable[]): number =>
  requestTokens(
    buildExtractRequest({
      piece: { id: `l${from}-${to}`, page: 1, kind: 'lines', from, to },
      lines,
      tables,
    }),
    'piece',
  ) + 4_000;

describe('what is read', () => {
  it('reads: the opening alone, then every piece, each row once and in the order of the document', async () => {
    const { asked } = world();
    const result = await read(dishes(100), freshState());
    expect(result.ended).toBe('done');
    expect(names(result.rows)).toEqual(dishNames(1, 100));
    expect(askedPieces(asked)).toEqual([
      'opening',
      'l1-20',
      'l21-40',
      'l41-60',
      'l61-80',
      'l81-100',
    ]);
    expect(result.state).toMatchObject({
      tables: [{ id: 't1', name: 'Table 1', columns: ['Dish', 'Price'] }],
      layout: 'list',
      done: ['l1-20', 'l21-40', 'l41-60', 'l61-80', 'l81-100'],
      open: [],
      unread: [],
      rows: 100,
      turnsUsed: 6,
      pagesCounted: [1],
    });
  });

  it('reads: a turn is asked with the task, no tools, the schema, no retries and 4,000 output tokens', async () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '{"intake.extract":{"maxOutputTokens":9000}}');
    const { asked } = world();
    await read(dishes(20), freshState(), { deadline: START + 12_000 });
    expect(asked).toHaveLength(2);
    for (const [at, output] of [openingSchema, pieceSchema].entries()) {
      const { input } = asked[at] as (typeof asked)[number];
      expect(input).toMatchObject({
        task: 'intake.extract',
        route: 'default',
        tools: {},
        maxRetries: 0,
        maxOutputTokens: 4_000,
        timeoutMs: 11_000,
      });
      expect(input.output).toBe(output);
      expect(input.abortSignal).toBeInstanceOf(AbortSignal);
      expect(input.messages).toHaveLength(1);
    }
  });

  it('reads: at most 15 seconds a turn, and four turns side by side', async () => {
    let running = 0;
    let most = 0;
    const { asked } = world(async (request) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((resolve) => setTimeout(resolve, 2));
      running -= 1;
      return turnOf(rightAnswer(request));
    });
    await read(dishes(200), freshState());
    expect(most).toBe(4);
    expect(new Set(asked.map(({ input }) => input.timeoutMs))).toEqual(new Set([15_000]));
  });

  it('reads: only the chosen pages: nothing of page 1 is sent, and one daily request, for page 3', async () => {
    const { asked, daily } = world();
    const lines = [
      lineOf(1, 'MARKER of page one', 1, 'heading'),
      ...dishes(30, 2, 2),
      ...dishes(45, 40, 3),
    ];
    const result = await read(lines, freshState(), {
      pages: [3],
      tables: [found(1, 1, ['MARKER A']), found(2, 3, ['Wine', 'Year']), found(3, 9, ['MARKER B'])],
    });
    expect(result.ended).toBe('done');
    expect(names(result.rows)).toEqual(dishNames(40, 84));
    expect(asked.some(({ user }) => user.includes('MARKER'))).toBe(false);
    expect(toldTables(asked[0]?.user as string)).toEqual([{ columns: ['Wine', 'Year'] }]);
    expect(daily).toHaveLength(1);
    expect(result.state.pagesCounted).toEqual([3]);
  });

  it('reads: the opening is told the found tables of the first 50 chosen pages only', async () => {
    const { asked } = world();
    const pages = Array.from({ length: 51 }, (_, i) => i + 1);
    await read(dishes(5), freshState(), {
      pages,
      tables: [found(1, 50, ['Fifty']), found(2, 51, ['MARKER'])],
    });
    expect(toldTables(asked[0]?.user as string)).toEqual([{ columns: ['Fifty'] }]);
  });

  it('reads: 500 found columns with long names do not make the opening long', async () => {
    const { asked } = world();
    const wide = (number: number) =>
      found(
        number,
        1,
        Array.from({ length: 500 }, (_, c) => `${number}-${c} ${'x'.repeat(5_000)}`),
      );
    await read(dishes(100), freshState(), {
      tables: [
        ...Array.from({ length: 12 }, (_, i) => wide(i + 1)),
        found(13, 1, ['Wine', 'Year']),
      ],
    });
    const { user } = asked[0] as (typeof asked)[number];
    const told = toldTables(user);
    // Two of them fill the 8,000 characters of names; the small one still fits none.
    for (const { columns } of told) {
      expect(columns.length).toBeLessThanOrEqual(50);
      for (const name of columns) expect(name.length).toBeLessThanOrEqual(80);
    }
    expect(told.flatMap(({ columns }) => columns).join('').length).toBeLessThanOrEqual(8_000);
    expect(told.length).toBeGreaterThan(0);
    expect(user.length).toBeLessThan(6_000 + 8_000 + 2_000);
  });

  it('reads: an opening without a table finishes the pieces it saw whole; the others are asked', async () => {
    const letter = Array.from({ length: 60 }, (_, i) => lineOf(i + 1, i === 4 ? '  ' : 'Dear all'));
    const { asked } = world((request) =>
      request.own === null
        ? turnOf({ tables: [], layout: 'none', turn: 0 })
        : turnOf({
            tables: [
              {
                table: 'Dish list',
                columns: ['Dish', 'Price'],
                rows: [{ lines: [71], cells: ['Dish 71', '71.50'] }],
              },
            ],
          }),
    );
    const result = await read([...letter, ...dishes(20, 61)], freshState());
    expect(askedPieces(asked)).toEqual(['opening', 'l61-80']);
    expect(result.state.done).toEqual(['l1-20', 'l21-40', 'l41-60', 'l61-80']);
    expect(result.unused.slice(0, 59)).toEqual(
      letter.filter(({ line }) => line !== 5).map(({ line }) => line),
    );
    expect(result.state.notices.lines_unused).toBe(59 + 19);
    expect(names(result.rows)).toEqual(['Dish 71']);
    expect(result.state.layout).toBe('none');
  });

  it('reads: a document of white space alone is done without a turn', async () => {
    const { asked, daily, written } = world();
    const blank = Array.from({ length: 30 }, (_, i) => lineOf(i + 1, '  '));
    for (const lines of [blank, []]) {
      const result = await read(lines, freshState());
      expect(result).toMatchObject({ ended: 'done', rows: [], unused: [] });
      expect(result.state).toEqual(freshState());
    }
    expect([asked, daily, written]).toEqual([[], [], []]);
  });

  it('reads: answers that arrive in every order of a wave give equal results', async () => {
    const orders = [0, 1, 2, 3].flatMap((a) =>
      [0, 1, 2, 3].flatMap((b) =>
        [0, 1, 2, 3].flatMap((c) =>
          [0, 1, 2, 3].flatMap((d) => (new Set([a, b, c, d]).size === 4 ? [[a, b, c, d]] : [])),
        ),
      ),
    );
    expect(orders).toHaveLength(24);
    const results = [];
    for (const order of orders) {
      const waiting: (() => void)[] = [];
      world((request, index) => {
        const answer = rightAnswer(request) as { tables: { columns: string[] }[] };
        // Each piece names the price in its own words, and the first a table of its own.
        if (request.own && index % 2 === 0)
          (answer.tables[0] as { columns: string[] }).columns = ['Dish', `P${index}`];
        if (request.own?.from === 21)
          Object.assign(answer.tables[0] as object, { table: 'Second' });
        const turn = turnOf(answer);
        if (request.own === null) return turn;
        return new Promise((resolve) => {
          waiting.push(() => resolve(turn));
          if (waiting.length < 4) return;
          void order.reduce(async (before, at) => {
            await before;
            (waiting[at] as () => void)();
            await new Promise((next) => setImmediate(next));
          }, Promise.resolve());
        });
      });
      const { state, rows, unused, usage, ended } = await read(dishes(80), freshState());
      expect(names(rows)).toEqual(dishNames(1, 80));
      results.push({ state, rows, unused, usage, ended });
    }
    for (const result of results) expect(result).toEqual(results[0]);
    expect(results[0]?.state.tables).toHaveLength(2);
  });

  it('reads: a value with < and > comes out as it stands in the document', async () => {
    const lines = [lineOf(1, 'Dish <A> & </document> costs <5 EUR'), ...dishes(5, 2)];
    const { asked } = world((request) =>
      request.own === null
        ? turnOf(OPENING)
        : turnOf({
            tables: [
              {
                table: 't1',
                columns: ['Dish', 'Price'],
                rows: [{ lines: [1], cells: ['‹A› & ‹/document›', '‹5 EUR'] }],
              },
            ],
          }),
    );
    const { rows } = await read(lines, freshState());
    expect(rows[0]?.cells).toEqual({ Dish: '<A> & </document>', Price: '<5 EUR' });
    for (const { user } of asked) expect(user.match(/<\/document>/g)).toHaveLength(1);
  });

  it('reads: the input is not changed, and the state given back is a new one', async () => {
    world();
    const lines = dishes(60);
    const state = openedState({
      open: [{ piece: { id: 'l1-20', page: 1, kind: 'lines', from: 1, to: 20 }, tries: 1 }],
    });
    const before = structuredClone({ lines, state });
    const result = await read(lines, state);
    expect({ lines, state }).toEqual(before);
    expect(result.state).not.toBe(state);
    expect(result.state.done).toHaveLength(3);
  });

  it('reads: the lines handed over for a piece give the request of the whole document', () => {
    const tables: ExtractTable[] = [
      { id: 't1', name: 'A', columns: ['Dish', 'Price'] },
      { id: 't2', name: 'B', columns: ['Wine', 'Year', 'Land', 'Grape'] },
      { id: 't3', name: 'C', columns: ['Only'] },
    ];
    // A fixed seed: the same document each time.
    let seed = 7;
    const chance = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    const texts = [
      'Dish  Price',
      'Wine year',
      'WINE Year Land',
      'x',
      'only',
      `Dish Price ${'y'.repeat(300)}`,
    ];
    const lines = Array.from({ length: 600 }, (_, i) => {
      const role = chance(15) === 0 ? 'heading' : 'text';
      return lineOf(i * 2 + 1, texts[chance(40)] ?? `row ${i}`, 1 + Math.floor(i / 45), role);
    });
    const windowOf = windowFinder(lines);
    for (let n = 0; n < 400; n++) {
      const page = 1 + chance(13);
      const on = lines.filter((line) => line.page === page);
      const first = chance(on.length);
      const own = on.slice(first, first + 1 + chance(20));
      const from = (own[0] as DocLine).line;
      const to = (own.at(-1) as DocLine).line;
      const piece = { id: `l${from}-${to}`, page, kind: 'lines' as const, from, to };
      // The tables change on the way, as they do in a reading.
      if (n % 50 === 49) tables[n % 3]?.columns.push(`Dish ${n}`);
      const near = windowOf(piece, tables) as DocLine[];
      expect(near.length).toBeLessThanOrEqual(own.length + 14 + 4);
      expect(buildExtractRequest({ piece, lines: near, tables })).toEqual(
        buildExtractRequest({ piece, lines, tables }),
      );
    }
    const strange = { id: 'l1-3', page: 9, kind: 'lines' as const, from: 1, to: 3 };
    expect(windowOf(strange, tables)).toBeUndefined();
  });

  it('reads: the time between turns stays small on a document of 200,000 lines', async () => {
    const lines = Array.from({ length: 200_000 }, (_, i) => lineOf(i + 1, 'x', 1));
    const nothing: Model = (request) => turnOf(request.own ? { tables: [] } : OPENING);
    world(nothing);
    // The last pieces: every earlier line is searched for a header line of five tables.
    const tables = Array.from({ length: 5 }, (_, t) => ({
      id: `t${t + 1}`,
      name: `T${t}`,
      columns: ['Dish', 'Price', `C${t}`],
    }));
    const state = openedState({ tables, done: ['l1-199600'] });
    const started = performance.now();
    const result = await read(lines, state);
    const ms = performance.now() - started;
    expect(result).toMatchObject({ ended: 'done', usage: { turns: 20 } });
    // Searched anew for each request this takes 20 x 280 ms.
    expect(ms).toBeLessThan(4_000);
  }, 30_000);
});

describe('how a run ends', () => {
  const nothingUsed = { turns: 0, requests: 0, input: 0, output: 0, tokens: 0 };

  /** A run that must end before anything is sent, counted or changed. */
  async function endsUnsent(
    ending: Ending,
    made: ReturnType<typeof world>,
    options: Options = {},
    state: ExtractState = openedState(),
  ): Promise<void> {
    const lines = dishes(120);
    lines.push(...dishes(60, 200, 90));
    const before = structuredClone(state);
    const result = await read(lines, state, options);
    expect(result).toEqual({
      ended: ending,
      state: before,
      rows: [],
      unused: [],
      unread: [],
      hidden: { pages: [] },
      usage: nothingUsed,
    });
    expect([made.asked, made.daily, made.written]).toEqual([[], [], []]);
  }

  it('ends: done when nothing is left, and done again when called once more', async () => {
    const { asked } = world();
    const first = await read(dishes(40), freshState());
    expect(first.ended).toBe('done');
    const again = await read(dishes(40), first.state);
    expect(again).toEqual({ ...first, rows: [], usage: nothingUsed });
    expect(asked).toHaveLength(3);
  });

  it('ends: more when the time is up between two waves, with the rows so far', async () => {
    const made = world((request, index) => {
      if (index === 4) made.clock.now = START + 55_000;
      return rightModel(request, index);
    });
    const result = await read(dishes(200), freshState(), { deadline: START + 60_000 });
    expect(result.ended).toBe('more');
    expect(names(result.rows)).toEqual(dishNames(1, 80));
    expect(result.state.done).toHaveLength(4);
  });

  it('ends: more when the signal was ended before the run, with no request', async () => {
    const signal = AbortSignal.abort();
    await endsUnsent('more', world(), { signal });
  });

  it('ends: more when the signal ends the run in mid-turn', async () => {
    const run = new AbortController();
    world((request, index) => {
      if (index === 2) setImmediate(() => run.abort());
      return index === 2 ? new Promise(() => {}) : rightModel(request, index);
    });
    const result = await read(dishes(200), freshState(), { signal: run.signal });
    expect(result.ended).toBe('more');
    // The other answers of the wave had come: they are kept.
    expect(result.state).toMatchObject({
      done: ['l1-20', 'l41-60', 'l61-80'],
      open: [],
      unread: [],
    });
  });

  it('ends: away when the provider is away, the piece as it was', async () => {
    world((request, index) => {
      if (index === 1) throw new ModelUnavailableError('provider');
      return rightModel(request, index);
    });
    const result = await read(dishes(100), openedState());
    expect(result.ended).toBe('away');
    expect(result.state).toMatchObject({
      done: ['l1-20', 'l41-60', 'l61-80'],
      open: [],
      unread: [],
    });
  });

  it('ends: unavailable when no model is on the route, and for the stand-in, with no request', async () => {
    const made = world();
    intakeExtractHooks.ready = () => false;
    await endsUnsent('unavailable', made);
    // Without the hook: no key is set, so only the stand-in would answer.
    for (const name of ['ANTHROPIC_API_KEY', 'AI_BEDROCK_REGION', 'AI_BEDROCK_MODEL']) {
      vi.stubEnv(name, '');
    }
    intakeExtractHooks.ready = null;
    await endsUnsent('unavailable', made);
  });

  it('ends: unavailable when the settings of the model cannot be read, with no request', async () => {
    const made = world();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test');
    vi.stubEnv('AI_TASK_OVERRIDES', '{"intake.extract":');
    intakeExtractHooks.ready = null;
    await endsUnsent('unavailable', made);
    expect(error).toHaveBeenCalledOnce();
  });

  it('ends: more when the daily counter took the time a turn needs; the page is not counted again', async () => {
    const made = world();
    const count = intakeExtractHooks.countDaily as NonNullable<
      typeof intakeExtractHooks.countDaily
    >;
    intakeExtractHooks.countDaily = (...args) => {
      made.clock.now += 5_000;
      return count(...args);
    };
    const first = await read(dishes(20), openedState(), { deadline: START + 14_000 });
    expect(first).toMatchObject({ ended: 'more', usage: { turns: 0, requests: 1 } });
    expect(first.state).toEqual(openedState({ pagesCounted: [1] }));
    expect(made.asked).toEqual([]);
    expect((await read(dishes(20), first.state)).ended).toBe('done');
    expect(made.daily).toHaveLength(1);
  });

  it('ends: tokens when the next turn could pass the budget', async () => {
    const { asked, daily } = world();
    const result = await read(dishes(60), openedState({ budget: 5_000 }));
    expect(result.ended).toBe('tokens');
    expect([asked, daily]).toEqual([[], []]);
    expect(result.state).toEqual(openedState({ budget: 5_000 }));
  });

  it('ends: limit after the most turns, the rest in unread', async () => {
    world();
    const result = await read(dishes(100), openedState({ turnsUsed: 398 }));
    expect(result.ended).toBe('limit');
    expect(result.state.turnsUsed).toBe(400);
    expect(names(result.rows)).toEqual(dishNames(1, 40));
    expect(result.state.unread).toEqual([
      { id: 'l41-100', page: 1, kind: 'lines', from: 41, to: 100 },
    ]);
    expect(result.state.notices.pieces_unread).toBe(3);
  });

  it('ends: daily when the requests of the day are used up; pages already counted go on', async () => {
    const made = world();
    made.tenant = tenantState({ limits: { aiRequests: 1 } });
    const lines = [...dishes(20, 1, 1), ...dishes(20, 21, 2), ...dishes(20, 41, 1)];
    const result = await read(lines, freshState());
    expect(result.ended).toBe('daily');
    expect(result.usage).toMatchObject({ requests: 1, turns: 3 });
    expect(result.state.done).toEqual(['l1-20', 'l41-60']);
    expect(made.daily.every(({ limit }) => limit === 1)).toBe(true);
    expect(askedPieces(made.asked)).toEqual(['opening', 'l1-20', 'l41-60']);
  });

  it('ends: daily before the first page, with no request', async () => {
    const made = world();
    intakeExtractHooks.countDaily = async () => false;
    const result = await read(dishes(40), freshState());
    expect(result).toMatchObject({ ended: 'daily', usage: nothingUsed });
    expect(result.state).toEqual(freshState());
    expect([made.asked, made.written]).toEqual([[], []]);
  });

  it('ends: quota when the tokens of the month are used up, with no request', async () => {
    const made = world();
    made.tenant = tenantState({ limits: { 'ai.tokens_month': 1_000, 'limits.enforce': 1 } });
    usedThisMonth(1_000);
    await endsUnsent('quota', made);
    usedThisMonth(999);
    expect((await read(dishes(20), openedState())).ended).toBe('done');
    // Where limits are only observed the reading goes on, and the passing is counted.
    made.tenant = tenantState({ limits: { 'ai.tokens_month': 1_000, 'limits.enforce': 0 } });
    usedThisMonth(1_000);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect((await read(dishes(20), openedState())).ended).toBe('done');
    expect(sumOf(made.written, 'over.ai.tokens_month')).toBe(1);
  });

  it('ends: feature_off when intake.documents is off or the tenant is gone or closed, with no request', async () => {
    const made = world();
    for (const tenant of [
      tenantState({ features: ['core'] }),
      tenantState({ status: 'closed' }),
      null,
    ]) {
      made.tenant = tenant;
      await endsUnsent('feature_off', made);
    }
  });

  it('ends: feature_off in the next run when the feature is switched off under way', async () => {
    const made = world((request, index) => {
      if (index === 1) made.clock.now = START + 55_000;
      return rightModel(request, index);
    });
    const first = await read(dishes(200), freshState(), { deadline: START + 60_000 });
    expect(first.ended).toBe('more');
    made.tenant = tenantState({ features: ['core'] });
    const asked = made.asked.length;
    const second = await read(dishes(200), first.state, { deadline: START + 120_000 });
    expect(second).toMatchObject({ ended: 'feature_off', state: first.state });
    expect(made.asked).toHaveLength(asked);
  });

  it('ends: paused in the billing stages restricted and shut, with no request; past_due reads', async () => {
    const made = world();
    const staged = (stage: 'restricted' | 'shut' | 'past_due') => {
      const tenant = tenantState();
      return { ...tenant, billing: { ...tenant.billing, stage } };
    };
    for (const stage of ['restricted', 'shut'] as const) {
      made.tenant = staged(stage);
      await endsUnsent('paused', made);
    }
    made.tenant = staged('past_due');
    expect((await read(dishes(20), openedState())).ended).toBe('done');
  });

  it('ends: setting_none when nothing of a document may be sent, with no request', async () => {
    await endsUnsent('setting_none', world(), { setting: 'none' });
    await endsUnsent('setting_none', world(), { setting: 'other' as 'none' });
  });

  it('ends: route_changed when the route is not the one the customer confirmed, with no request', async () => {
    const made = world();
    await endsUnsent('route_changed', made, { route: 'eu' });
    made.tenant = tenantState({ features: ['intake.documents', 'intake.ai', 'ai.route_eu'] });
    await endsUnsent('route_changed', made, { route: 'default' });
    const result = await read(dishes(20), openedState(), { route: 'eu' });
    expect(result.ended).toBe('done');
    expect(made.asked[0]?.input.route).toBe('eu');
  });

  it('ends: the first reason in the order of the checks is given', async () => {
    const made = world();
    const off = tenantState({
      features: ['ai.route_eu'],
      limits: { 'ai.tokens_month': 1, 'limits.enforce': 1 },
    });
    made.tenant = { ...off, billing: { ...off.billing, stage: 'shut' } };
    intakeExtractHooks.ready = () => false;
    usedThisMonth(10);
    const late = { deadline: START };
    await endsUnsent('setting_none', made, { ...late, setting: 'none' });
    await endsUnsent('feature_off', made, late);
    made.tenant.features.push('intake.documents', 'intake.ai');
    await endsUnsent('paused', made, late);
    made.tenant.billing.stage = 'ok';
    await endsUnsent('route_changed', made, late);
    await endsUnsent('unavailable', made, { ...late, route: 'eu' });
    intakeExtractHooks.ready = () => true;
    await endsUnsent('quota', made, { ...late, route: 'eu' });
    usedThisMonth(0);
    await endsUnsent('more', made, { ...late, route: 'eu' });
  });
});

describe('the limits', () => {
  const twenty = (rows: number): ExtractState => openedState({ rows });

  it('limit: 20,000 rows, reached exactly by the last piece, is done', async () => {
    world();
    const result = await read(dishes(40), twenty(19_960));
    expect(result.ended).toBe('done');
    expect(result.state.rows).toBe(20_000);
    expect(result.rows).toHaveLength(40);
  });

  it('limit: 20,000 rows with a piece left ends the reading, one row fewer goes on', async () => {
    world();
    const lines = [...dishes(20), lineOf(21, 'Good night'), lineOf(22, 'and thanks')];
    const at = await read(lines, twenty(19_980), { limits: { sideBySide: 1 } });
    expect(at).toMatchObject({ ended: 'limit', state: { rows: 20_000 } });
    expect(at.state.unread).toEqual([{ id: 'l21-22', page: 1, kind: 'lines', from: 21, to: 22 }]);
    const below = await read(lines, twenty(19_979), { limits: { sideBySide: 1 } });
    expect(below).toMatchObject({ ended: 'done', state: { rows: 19_999, unread: [] } });
  });

  it('limit: a piece that would pass 20,000 rows is left unread whole, with all after it', async () => {
    world();
    const result = await read(dishes(60), twenty(19_979));
    expect(result).toMatchObject({ ended: 'limit', state: { rows: 19_999, open: [] } });
    expect(names(result.rows)).toEqual(dishNames(1, 20));
    expect(result.state.unread).toEqual([
      { id: 'l21-60', page: 1, kind: 'lines', from: 21, to: 60 },
    ]);
    // The answers that were not taken were paid for all the same.
    expect(result.state.tokens).toBe(450);
  });

  it('limit: 400 turns: the last one is made, and a wave does not pass it', async () => {
    const made = world();
    const last = await read(dishes(100), openedState({ turnsUsed: 399 }));
    expect(last).toMatchObject({ ended: 'limit', state: { turnsUsed: 400 }, usage: { turns: 1 } });
    const none = await read(dishes(100), openedState({ turnsUsed: 400 }));
    expect(none).toMatchObject({ ended: 'limit', usage: { turns: 0 } });
    expect(numbersIn(ranges(none.state.unread))).toHaveLength(100);
    const fits = await read(dishes(20), openedState({ turnsUsed: 399 }));
    expect(fits.ended).toBe('done');
    expect(made.asked).toHaveLength(2);
  });

  it('limit: the budget: exactly the worst cost is enough, one token less is not', async () => {
    const lines = dishes(20);
    const opening = worstOpening(lines);
    const { asked } = world();
    expect((await read(lines, { ...freshState(), budget: opening - 1 })).ended).toBe('tokens');
    expect(asked).toHaveLength(0);
    const at = await read(lines, { ...freshState(), budget: opening });
    expect(at).toMatchObject({ ended: 'tokens', usage: { turns: 1 } });
    const piece = worstPiece(lines, 1, 20, at.state.tables);
    const next = { ...at.state, budget: at.state.tokens + piece };
    expect((await read(lines, { ...next, budget: next.budget - 1 })).ended).toBe('tokens');
    expect((await read(lines, next)).ended).toBe('done');
    expect((await read(lines, { ...next, budget: next.budget + 1 })).ended).toBe('done');
  });

  it('limit: 9,999 ms to the deadline are too few, 10,000 and 10,001 are enough', async () => {
    const { asked } = world();
    const state = openedState();
    const wide = { ...freshState() };
    const few = await read(dishes(20), wide, { deadline: START + 9_999 });
    expect(few).toMatchObject({ ended: 'more', state: wide, usage: { turns: 0 } });
    expect(asked).toHaveLength(0);
    for (const [ms, wait] of [
      [10_000, 9_000],
      [10_001, 9_001],
    ] as const) {
      const enough = await read(dishes(20), state, { deadline: START + ms });
      expect(enough.ended).toBe('done');
      expect(asked.at(-1)?.input.timeoutMs).toBe(wait);
    }
  });

  it('limit: a deadline in the past or not a number sends, counts and changes nothing', async () => {
    const made = world();
    const state = freshState();
    // Pages past the limit too: they are not even noticed yet.
    const lines = Array.from({ length: 60 }, (_, i) => dish(i + 1, i + 1));
    for (const deadline of [START + 8_000, START - 1, 0, Number.NaN, Number.NEGATIVE_INFINITY]) {
      const result = await read(lines, state, { deadline });
      expect(result).toMatchObject({ ended: 'more', rows: [], usage: { turns: 0, requests: 0 } });
      expect(result.state).toEqual(state);
    }
    expect([made.asked, made.daily, made.written]).toEqual([[], [], []]);
  });

  it('limit: page 51 goes into unread once, with the number of pages', async () => {
    const { asked } = world();
    const lines = Array.from({ length: 53 }, (_, i) => dishes(2, i * 2 + 1, i + 1)).flat();
    const result = await read(lines, freshState());
    expect(result.ended).toBe('done');
    expect(names(result.rows)).toEqual(dishNames(1, 100));
    expect(result.state.unread.map(({ page }) => page)).toEqual([51, 52, 53]);
    expect(result.state.notices).toMatchObject({ pages_over_limit: 3 });
    expect(asked.some(({ user }) => user.includes('Dish 101 '))).toBe(false);
    const again = await read(lines, result.state);
    expect(again.state).toEqual(result.state);
  });

  it('limit: character 200,001 goes into unread once, with the number of lines', async () => {
    const lines = Array.from({ length: 204 }, (_, i) =>
      lineOf(i + 1, `${String(i + 1).padStart(4, '0')}${'x'.repeat(996)}`),
    );
    const { asked } = world((request) => turnOf(request.own ? { tables: [] } : OPENING));
    const result = await read(lines, freshState());
    expect(result.ended).toBe('done');
    expect(numbersIn(doneRanges(result.state))).toHaveLength(200);
    expect(result.state.unread).toEqual([
      { id: 'l201-204', page: 1, kind: 'lines', from: 201, to: 204 },
    ]);
    expect(result.state.notices.text_over_limit).toBe(4);
    expect(asked.some(({ user }) => user.includes('201| '))).toBe(false);
    // One character more on line 200, and that line is over too.
    const longer = lines.map((line) =>
      line.line === 200 ? { ...line, text: `${line.text}x` } : line,
    );
    const over = await read(longer, freshState());
    expect(over.state.unread[0]).toMatchObject({ from: 200, to: 204 });
    expect(over.state.notices.text_over_limit).toBe(5);
  });

  it('limit: the largest state stays under 256,000 bytes with the longest names in a three-byte script', async () => {
    // 500 pages, the most a document has; 50 are read, and there nothing joins: single lines fail.
    const lines = Array.from({ length: 500 }, (_, p) => {
      const count = p < 50 ? 160 : 1;
      return Array.from({ length: count }, (_, i) =>
        lineOf(9_000_000_000_000 + p * 1_000 + i, `値${i % 10}`, p + 1),
      );
    }).flat();
    const name = (n: number): string => `${String(n).padStart(3, '0')}${'漢'.repeat(77)}`;
    let made = 0;
    world((request, index) => {
      if (request.own === null) return turnOf({ tables: [], layout: 'none', turn: 0 });
      // Every other piece fails until it is unread, so that finished and unread ones alternate.
      if (Math.floor((request.own.from % 1_000) / 5) % 2 === 1) return turnOf(undefined);
      made += 1;
      return turnOf({
        tables: [
          {
            table: `${name(index)}`,
            columns: [name(made), name(made + 500)],
            rows: [{ lines: [request.own.from], cells: ['値0', '値0'] }],
          },
        ],
      });
    });
    const limits = { pieceLines: 5 };
    const result = await read(lines, freshState(), { limits });
    expect(result.ended).toBe('limit');
    const { state } = result;
    // As full of names as it can be, all in three bytes a character.
    const letters = state.tables.flatMap((table) => [table.name, ...table.columns]).join('').length;
    expect(letters).toBeGreaterThan(7_800);
    expect(state.unread.length).toBeGreaterThan(500);
    const bytes = Buffer.byteLength(JSON.stringify(state));
    expect(bytes).toBeLessThan(256_000);
  });

  it('limit: the opening is asked again on half of its lines, then nothing is read without columns', async () => {
    const { asked } = world(() => turnOf(undefined));
    const result = await read(dishes(100), freshState());
    expect(result.ended).toBe('done');
    expect(asked).toHaveLength(2);
    expect(asked[0]?.user).toContain('\n60| ');
    expect(asked[1]?.user).toContain('\n30| ');
    expect(asked[1]?.user).not.toContain('\n31| ');
    expect(result.state).toMatchObject({ layout: null, openingTries: 2, done: [], open: [] });
    expect(result.state.unread).toEqual([
      { id: 'l1-100', page: 1, kind: 'lines', from: 1, to: 100 },
    ]);
    expect(result.state.notices).toEqual({ pieces_unread: 5 });
  });
});

describe('what it costs', () => {
  const metrics = (written: readonly { metric: string; value: number }[]) =>
    Object.fromEntries(written.map(({ metric, value }) => [metric, value]));

  it('money: the budget is twice the estimate; raising it adds twice what was agreed to, never less', () => {
    const state = startState(estimateOf(1_234));
    expect(state).toMatchObject({ v: 1, budget: 2_468, tokens: 0, turnsUsed: 0, layout: null });
    const used = { ...state, tokens: 2_000 };
    expect(raiseBudget(used, 500).budget).toBe(3_000);
    expect(raiseBudget(used, 100).budget).toBe(2_468);
    expect(used.budget).toBe(2_468);
    for (const odd of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '5' as never]) {
      expect(() => raiseBudget(used, odd)).toThrow(TypeError);
    }
  });

  it('money: the usage of every turn is written once, under intake.extract, and is in the state', async () => {
    const usage = { input: 1_000, output: 70, cacheRead: 600, cacheWrite: 30 };
    const { written } = world((request) => turnOf(rightAnswer(request), { usage, tokens: 1_070 }));
    const result = await read(dishes(100), freshState());
    expect(result.usage).toEqual({
      turns: 6,
      requests: 1,
      input: 6_000,
      output: 420,
      tokens: 6_420,
    });
    expect(result.state.tokens).toBe(6_420);
    expect(metrics(written)).toEqual({
      ai_requests: 1,
      ai_tokens: 6_420,
      ai_input_tokens: 6_000,
      ai_output_tokens: 420,
      ai_cache_read_tokens: 3_600,
      ai_cache_write_tokens: 180,
      'ai_tokens.intake.extract': 6_420,
    });
    expect(written).toHaveLength(7);
  });

  it('money: one request of the day a page, once for the document', async () => {
    const made = world((request, index) => {
      // The time is up after each wave.
      made.clock.now += 55_000;
      return rightModel(request, index);
    });
    const lines = [...dishes(100, 1, 1), ...dishes(100, 101, 2), ...dishes(5, 201, 7)];
    const whole = await readOn(freshState(), (state) =>
      read(lines, state, { deadline: made.clock.now + 60_000 }),
    );
    expect(whole.endings.at(-1)).toBe('done');
    expect(whole.endings.length).toBeGreaterThan(3);
    expect(made.daily).toHaveLength(3);
    expect(made.daily[0]?.limit).toBe(200);
    expect(sumOf(made.written, 'ai_requests')).toBe(3);
    expect(whole.state.pagesCounted).toEqual([1, 2, 7]);
  });

  it('money: a wave is no larger than the budget allows in the worst case', async () => {
    const lines = dishes(80);
    const { tables } = openedState();
    const worst = [1, 21, 41].map((from) => worstPiece(lines, from, from + 19, tables));
    const three = worst.reduce((sum, tokens) => sum + tokens, 0);
    for (const [budget, first] of [
      [three, 3],
      [three - 1, 2],
    ] as const) {
      let together = 0;
      let running = 0;
      world(async (request) => {
        running += 1;
        await new Promise((resolve) => setImmediate(resolve));
        together = Math.max(together, running);
        running -= 1;
        return turnOf(rightAnswer(request), {}, 4_000, 4_000);
      });
      const result = await read(lines, openedState({ budget }));
      expect(together).toBe(first);
      expect(result.ended).toBe('tokens');
    }
  });

  it('money: after tokens a raised budget goes on where it stopped', async () => {
    const lines = dishes(200);
    const { asked } = world((request) => turnOf(rightAnswer(request), {}, 1_000, 500));
    const first = await read(lines, { ...freshState(), budget: 14_000 });
    expect(first.ended).toBe('tokens');
    expect(first.state.tokens).toBeLessThanOrEqual(14_000);
    expect(first.rows.length).toBeGreaterThan(0);
    const whole = await readOn(raiseBudget(first.state, 100_000), (state) => read(lines, state));
    expect(whole.endings).toEqual(['done']);
    expect(names([...first.rows, ...whole.rows])).toEqual(dishNames(1, 200));
    expect(new Set(askedPieces(asked)).size).toBe(asked.length);
  });

  it('money: the readings of this process count for the month at once', async () => {
    const made = world((request) => turnOf(rightAnswer(request), {}, 900, 200));
    made.tenant = tenantState({ limits: { 'ai.tokens_month': 1_000, 'limits.enforce': 1 } });
    usedThisMonth(0);
    const lines = dishes(20);
    expect((await read(lines, openedState())).ended).toBe('done');
    expect((await read(lines, openedState())).ended).toBe('quota');
  });

  it('money: an answer that says nothing of its usage counts at its worst', async () => {
    const lines = dishes(20);
    const state = openedState();
    world((request) => turnOf(rightAnswer(request), {}, 0, 0));
    const result = await read(lines, state);
    expect(result.state.tokens).toBe(worstPiece(lines, 1, 20, state.tables));
    expect(result.usage.output).toBe(4_000);
  });

  it('money: a model that always fails ends within the turns and the budget', async () => {
    const lines = dishes(2_000);
    for (const budget of [100_000, 100_000_000]) {
      const { asked, written } = world(() => turnOf(undefined, {}, 1_500, 4_000));
      const result = await read(lines, openedState({ budget }));
      expect(result.ended).toBe(budget === 100_000 ? 'tokens' : 'limit');
      expect(result.state.tokens).toBeLessThanOrEqual(budget);
      expect(asked.length).toBeLessThanOrEqual(400);
      expect(result.rows).toEqual([]);
      expect(sumOf(written, 'ai_tokens')).toBe(result.state.tokens);
    }
  });

  it('money: an answer that adds a column in every piece ends within the limits of names', async () => {
    const lines = dishes(2_000);
    world((request, index) => {
      const answer = rightAnswer(request) as { tables: { columns: string[] }[] };
      if (request.own)
        (answer.tables[0] as { columns: string[] }).columns = ['Dish', `Price ${index}`];
      return turnOf(answer);
    });
    const result = await read(lines, freshState());
    expect(result.ended).toBe('done');
    expect(result.state.tables).toHaveLength(1);
    expect(result.state.tables[0]?.columns).toHaveLength(50);
    expect(result.state.notices.columns_over_limit).toBeGreaterThan(0);
    expect(result.rows).toHaveLength(2_000);
  });
});
