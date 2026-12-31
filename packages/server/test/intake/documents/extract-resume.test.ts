// A reading stopped and gone on with (TIMPU2S04): stopped anywhere, it gives the rows of one that
// ran through, asks no finished piece again, and two readings at once do not touch each other. The
// last part runs on the real database: the tenant's state, the daily counter and the usage rows.
import { purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askModel, setMockFixtures } from '../../../src/adapters/model.ts';
import {
  type Ending,
  intakeExtractHooks,
  raiseBudget,
} from '../../../src/intake/documents/extract.ts';
import type { DocLine, ExtractState } from '../../../src/intake/documents/types.ts';
import { type SeededTenant, seedTenant } from '../../../src/testing.ts';
import { grant } from '../../ai/support.ts';
import {
  type Asked,
  askedPieces,
  clear,
  dishes,
  dishNames,
  doneRanges,
  freshState,
  inOrder,
  type Model,
  names,
  numbersIn,
  openedState,
  ranges,
  read,
  readOn,
  readRequest,
  rightAnswer,
  rightModel,
  START,
  sumOf,
  turnOf,
  type WholeReading,
  world,
} from './extract-support.ts';

afterEach(() => {
  clear();
  setMockFixtures([]);
  vi.restoreAllMocks();
});

const HOUR = 3_600_000;
/** 640 dishes on 16 pages: 32 pieces. */
const LONG: DocLine[] = Array.from({ length: 16 }, (_, p) => dishes(40, p * 40 + 1, p + 1)).flat();

/** No line is in two of finished, open and unread; every line is in one when the reading ended. */
function eachLineOnce(state: ExtractState, lines: readonly DocLine[], ended: Ending): void {
  const numbers = [
    ...numbersIn(doneRanges(state)),
    ...numbersIn(state.open.map(({ piece }) => piece)),
    ...numbersIn(ranges(state.unread)),
  ];
  expect(new Set(numbers).size).toBe(numbers.length);
  if (ended === 'done') {
    expect(numbers.sort((a, b) => a - b)).toEqual(lines.map(({ line }) => line));
  }
}

describe('a reading that is stopped and gone on with', () => {
  /** Fails wherever line 45 or 333 is asked for: these halve down to the smallest and end unread. */
  const stubborn = ({ own }: Asked): boolean =>
    own !== null && [45, 333].some((line) => own.from <= line && line <= own.to);
  const partly: Model = (request) => turnOf(stubborn(request) ? undefined : rightAnswer(request));

  /** One wave a run: the time is up as soon as a turn was asked. */
  function waveByWave(model: Model): ReturnType<typeof world> {
    const made = world(async (request, index) => {
      const turn = await model(request, index);
      made.clock.now = START + HOUR - 9_999;
      return turn;
    });
    return made;
  }
  const oneWave = (made: ReturnType<typeof world>, lines: DocLine[]) => (state: ExtractState) => {
    made.clock.now = START;
    return read(lines, state, { deadline: START + HOUR });
  };

  it('resumes: stopped after every wave a document of 32 pieces gives what it gives in one go', async () => {
    const one = world(rightModel);
    const whole = await read(LONG, freshState());
    expect(whole.ended).toBe('done');
    expect(one.asked).toHaveLength(33);

    const made = waveByWave(rightModel);
    const parts = await readOn(freshState(), oneWave(made, LONG));
    expect(parts.endings).toHaveLength(9);
    expect(parts.rows).toEqual(whole.rows);
    expect(names(parts.rows)).toEqual(dishNames(1, 640));
    expect(parts.state).toEqual(whole.state);
    expect(askedPieces(made.asked)).toEqual(askedPieces(one.asked));
    expect(made.daily).toHaveLength(16);
    expect(sumOf(made.written, 'ai_tokens')).toBe(whole.state.tokens);
  });

  it('resumes: stopped after every wave with pieces that halve and stay unread, the same', async () => {
    const one = world(partly);
    const whole = await read(LONG, freshState());
    expect(whole.ended).toBe('done');
    expect(whole.state.unread.map(({ id }) => id)).toEqual(['l41-45', 'l331-335']);

    const made = waveByWave(partly);
    const parts = await readOn(freshState(), async (state) => {
      const result = await oneWave(made, LONG)(state);
      if (result.state.layout !== null) eachLineOnce(result.state, LONG, result.ended);
      return result;
    });
    expect(parts.endings.length).toBeGreaterThan(9);
    expect(parts.rows).toEqual(whole.rows);
    expect(parts.state).toEqual(whole.state);
    expect(askedPieces(made.asked)).toEqual(askedPieces(one.asked));
  });

  it('resumes: stopped at 50 points chosen with a fixed seed, in mid-turn too, no row is lost or twice', async () => {
    world(partly);
    const whole = await read(LONG, freshState());
    const expected = names(inOrder(whole.rows));
    expect(expected).toHaveLength(630);
    let seed = 20_261_223;
    const chance = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    let cuts = 0;
    for (let point = 0; point < 50; point++) {
      // The run is ended by its signal as the answer of a certain turn is under way: that turn
      // never answers, and those of its wave have answered or not.
      const stops = new Set([1 + chance(40), 1 + chance(40)]);
      let run = new AbortController();
      const cut = new Set<Asked>();
      const made = world((request, index) => {
        if (!stops.has(index)) return partly(request, index);
        cut.add(request);
        if (chance(2) === 0) run.abort();
        else setImmediate(() => run.abort());
        return new Promise(() => {});
      });
      const parts = await readOn(freshState(), async (state) => {
        run = new AbortController();
        const before = made.asked.length;
        const result = await read(LONG, state, { signal: run.signal });
        // No finished piece is asked again.
        const again = askedPieces(made.asked.slice(before)).filter((id) => state.done.includes(id));
        expect(again).toEqual([]);
        if (result.state.layout !== null) eachLineOnce(result.state, LONG, result.ended);
        return result;
      });
      cuts += cut.size;
      expect(parts.endings.at(-1)).toBe('done');
      expect(names(inOrder(parts.rows))).toEqual(expected);
      expect(
        inOrder(parts.rows).map(({ cells, places, table }) => ({ cells, places, table })),
      ).toEqual(inOrder(whole.rows).map(({ cells, places, table }) => ({ cells, places, table })));
      expect(parts.state.unread).toEqual(whole.state.unread);
      expect(new Set(parts.state.done).size).toBe(parts.state.done.length);
      expect(sumOf(made.written, 'ai_requests')).toBe(16);
      expect(parts.usages.reduce((sum, { tokens }) => sum + tokens, 0)).toBe(parts.state.tokens);
    }
    expect(cuts).toBeGreaterThan(50);
  });

  it('resumes: a finished piece is not asked again after a cut in mid-turn', async () => {
    const run = new AbortController();
    const made = world((request, index) => {
      if (index !== 3 || run.signal.aborted) return rightModel(request, index);
      setImmediate(() => run.abort());
      return new Promise(() => {});
    });
    const first = await read(LONG, openedState(), { signal: run.signal });
    expect(first).toMatchObject({ ended: 'more' });
    expect(first.state.done).toEqual(['l1-20', 'l21-40', 'l41-60']);
    made.asked.length = 0;
    const second = await read(LONG, first.state);
    expect(askedPieces(made.asked)[0]).toBe('l61-80');
    expect(made.asked).toHaveLength(29);
    expect(names([...first.rows, ...second.rows])).toEqual(dishNames(1, 640));
  });

  it('resumes: after a halving the halves are asked, and the whole piece does not come back', async () => {
    const lines = dishes(60);
    const made = world((request, index) => {
      made.clock.now = START + HOUR - 5_000;
      return request.own?.from === 21 && request.own.to === 40
        ? turnOf(undefined)
        : rightModel(request, index);
    });
    const first = await read(lines, openedState());
    expect(first.ended).toBe('more');
    expect(first.state.done).toEqual(['l1-20', 'l41-60']);
    expect(first.state.open.map(({ piece }) => piece.id)).toEqual(['l21-30', 'l31-40']);
    made.asked.length = 0;
    made.clock.now = START;
    const second = await read(lines, JSON.parse(JSON.stringify(first.state)) as ExtractState);
    expect(second.ended).toBe('done');
    expect(askedPieces(made.asked)).toEqual(['l21-30', 'l31-40']);
    expect(names(inOrder([...first.rows, ...second.rows]))).toEqual(dishNames(1, 60));
  });

  it('resumes: after a join of unread no line is asked or given twice', async () => {
    const lines = dishes(60);
    const bad = ({ own }: Asked): boolean => own !== null && own.from > 20 && own.from <= 40;
    const made = waveByWave((request) => turnOf(bad(request) ? undefined : rightAnswer(request)));
    const parts = await readOn(openedState(), async (state) => {
      const result = await oneWave(made, lines)(state);
      eachLineOnce(result.state, lines, result.ended);
      return result;
    });
    expect(parts.state.unread).toEqual([
      { id: 'l21-40', page: 1, kind: 'lines', from: 21, to: 40 },
    ]);
    expect(parts.state.done).toEqual(['l1-20', 'l41-60']);
    // Twenty lines at five a piece: 1 + 2 + 4 x 2 turns that failed.
    expect(parts.state.notices.pieces_unread).toBe(4);
    expect(made.asked).toHaveLength(2 + 1 + 2 + 8);
    made.asked.length = 0;
    made.clock.now = START;
    expect(await read(lines, parts.state)).toMatchObject({ ended: 'done', rows: [] });
    expect(made.asked).toEqual([]);
  });

  it('resumes: after tokens and raiseBudget, again and again, nothing is lost or twice', async () => {
    const made = world((request) => turnOf(rightAnswer(request), {}, 1_000, 900));
    let state = freshState(4_000);
    const rows: WholeReading['rows'] = [];
    const endings: Ending[] = [];
    for (let time = 0; time < 40; time++) {
      const result = await read(LONG, JSON.parse(JSON.stringify(state)) as ExtractState);
      expect(result.state.tokens).toBeLessThanOrEqual(result.state.budget);
      rows.push(...result.rows);
      endings.push(result.ended);
      state = result.state;
      if (result.ended === 'done') break;
      state = raiseBudget(state, 5_000);
    }
    expect(endings.at(-1)).toBe('done');
    expect(endings.filter((ended) => ended === 'tokens').length).toBeGreaterThan(5);
    expect(names(rows)).toEqual(dishNames(1, 640));
    expect(new Set(askedPieces(made.asked)).size).toBe(33);
    expect(made.asked).toHaveLength(33);
  });

  it('resumes: after an outage the same pieces are asked again and no other', async () => {
    let away = true;
    const made = world((request, index) => {
      if (away && request.own && request.own.from > 40) throw new Error('away');
      return rightModel(request, index);
    });
    const first = await read(LONG, freshState());
    expect(first).toMatchObject({ ended: 'away', state: { done: ['l1-20', 'l21-40'] } });
    away = false;
    made.asked.length = 0;
    const second = await read(LONG, first.state);
    expect(second.ended).toBe('done');
    expect(askedPieces(made.asked)[0]).toBe('l41-60');
    expect(names([...first.rows, ...second.rows])).toEqual(dishNames(1, 640));
  });

  it('resumes: after an outage in the opening the opening is asked again on all of its lines', async () => {
    const made = world((request, index) => {
      if (index === 0) throw new Error('away');
      return rightModel(request, index);
    });
    const first = await read(dishes(100), freshState());
    expect(first).toMatchObject({ ended: 'away', state: { openingTries: 0 } });
    expect((await read(dishes(100), first.state)).ended).toBe('done');
    expect(made.asked[1]?.user).toBe(made.asked[0]?.user);
    expect(made.daily).toHaveLength(1);
  });

  it('resumes: an open piece the document does not have is left, and its lines are planned anew', async () => {
    const { asked } = world();
    const strange = (from: number, to: number, page: number) => ({
      piece: { id: `l${from}-${to}`, page, kind: 'lines' as const, from, to },
      tries: 0,
    });
    const state = openedState({
      open: [strange(1, 20, 9), strange(500, 520, 1), strange(30, 20, 1)],
    });
    const result = await read(dishes(40), state);
    expect(result).toMatchObject({ ended: 'done', state: { open: [] } });
    expect(askedPieces(asked)).toEqual(['l1-20', 'l21-40']);
  });
});

describe('what can go wrong around a reading', () => {
  it('reliable: two readings of one tenant and one of another at once share nothing', async () => {
    const other = '0190c0de-0000-7000-8000-000000000002';
    const made = world(async (request) => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return turnOf(rightAnswer(request));
    });
    const alone = await read(LONG, freshState());
    made.written.length = 0;
    const [a, b, c] = await Promise.all([
      read(LONG, freshState()),
      read(dishes(100), freshState()),
      read(LONG, freshState(), { tenantId: other }),
    ]);
    expect(a).toEqual(alone);
    expect(c).toEqual(alone);
    expect(names(b?.rows ?? [])).toEqual(dishNames(1, 100));
    const mine = made.written.filter(({ tenantId }) => tenantId !== other);
    const theirs = made.written.filter(({ tenantId }) => tenantId === other);
    expect(sumOf(mine, 'ai_tokens')).toBe((a?.usage.tokens ?? 0) + (b?.usage.tokens ?? 0));
    expect(sumOf(theirs, 'ai_tokens')).toBe(c?.usage.tokens);
    expect(sumOf(theirs, 'ai_requests')).toBe(16);
  });

  it('reliable: the state of the tenant cannot be read: a code, nothing sent, nothing changed', async () => {
    const made = world();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    intakeExtractHooks.runtime = { get: () => Promise.reject(new Error('no connection')) };
    const state = freshState();
    const result = await read(dishes(40), state);
    expect(result).toMatchObject({ ended: 'away', state, usage: { turns: 0, requests: 0 } });
    expect([made.asked, made.daily, made.written]).toEqual([[], [], []]);
    expect(error).toHaveBeenCalledOnce();
  });

  it('reliable: the daily counter cannot be read: nothing sent, and the rows so far are kept', async () => {
    const made = world();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    intakeExtractHooks.countDaily = async () => {
      calls += 1;
      if (calls > 1) throw new Error('no connection');
      return true;
    };
    // Two pieces on page 1 in a wave with page 2: none of the wave is sent.
    const lines = [...dishes(80, 1, 1), ...dishes(40, 81, 2)];
    const result = await read(lines, freshState());
    expect(result.ended).toBe('away');
    expect(names(result.rows)).toEqual(dishNames(1, 80));
    expect(made.asked).toHaveLength(5);
    expect(sumOf(made.written, 'ai_requests')).toBe(1);
  });

  it('reliable: the usage cannot be written: the rows are kept', async () => {
    const made = world();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    intakeExtractHooks.usage = () => Promise.reject(new Error('no connection'));
    const result = await read(dishes(100), freshState());
    expect(result.ended).toBe('done');
    expect(names(result.rows)).toEqual(dishNames(1, 100));
    expect(result.state.tokens).toBe(6 * 150);
    expect(made.written).toEqual([]);
    expect(error).toHaveBeenCalledOnce();
  });

  it('reliable: a clock that jumps back does not lengthen the run past its deadline', async () => {
    const made = world(async (request) => {
      made.clock.now = START - HOUR;
      await new Promise((resolve) => setTimeout(resolve, 100));
      return turnOf(rightAnswer(request));
    });
    const result = await read(LONG, openedState(), { deadline: START + 10_050 });
    // The first wave took 100 ms: 10 s are no longer left, whatever the clock says.
    expect(result).toMatchObject({ ended: 'more', usage: { turns: 4 } });
  });

  it('reliable: a clock that jumps ahead ends the run after the wave', async () => {
    const made = world((request, index) => {
      made.clock.now = START + 100 * HOUR;
      return rightModel(request, index);
    });
    const result = await read(LONG, openedState());
    expect(result).toMatchObject({ ended: 'more', usage: { turns: 4 } });
    expect(names(result.rows)).toEqual(dishNames(1, 80));
  });

  it('reliable: a turn that never ends is given up in time and the run ends before its deadline', async () => {
    world(() => new Promise(() => {}));
    intakeExtractHooks.now = null;
    const started = Date.now();
    const deadline = started + 2_500;
    const limits = { turnMs: 400, reserveMs: 1_000, minTurnMs: 1_200 };
    const result = await read(LONG, openedState(), { deadline, limits });
    expect(result.ended).toBe('more');
    expect(result.usage.turns).toBeGreaterThanOrEqual(4);
    expect(Date.now()).toBeLessThan(deadline);
  });

  it('reliable: a state with numbers that are none asks nothing more', async () => {
    const made = world();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (const [odd, ended] of [
      [{ budget: Number.NaN }, 'tokens'],
      [{ tokens: Number.NaN }, 'tokens'],
      [{ turnsUsed: Number.NaN }, 'limit'],
      [{ rows: Number.NaN }, 'limit'],
    ] as const) {
      expect((await read(dishes(40), openedState(odd))).ended).toBe(ended);
    }
    expect(made.asked).toEqual([]);
  });
});

describe('on the real database', () => {
  const tag = crypto.randomUUID().replaceAll('-', '').slice(0, 10);
  const tenants: SeededTenant[] = [];

  beforeAll(async () => {
    for (const letter of ['a', 'b']) {
      const tenant = await seedTenant({
        subdomain: `rd${letter}${tag}`,
        plan: `plan${tag}`,
        users: [`${letter}${tag}@example.test`],
      });
      tenants.push(tenant);
    }
    const [a, b] = tenants as [SeededTenant, SeededTenant];
    await grant(a.tenantId, { 'intake.documents': true, 'intake.ai': true });
    await grant(b.tenantId, { 'intake.documents': true, 'intake.ai': true }, { aiRequests: 2 });
  });

  afterAll(async () => {
    for (const { tenantId } of tenants) await purgeTenant(tenantId);
  });

  const usageRows = (tenantId: string): Promise<Record<string, number>> =>
    withConn('migrator', 'platform', async (c) => {
      const rows = await c.query<{ metric: string; value: string }>(
        `select metric, sum(value)::text as value from platform.usage_daily
          where tenant_id = $1 group by metric`,
        [tenantId],
      );
      return Object.fromEntries(rows.map(({ metric, value }) => [metric, Number(value)]));
    });

  it('reliable: two tenants reading at once each have their own usage rows and daily counter', async () => {
    const [a, b] = tenants as [SeededTenant, SeededTenant];
    // The stand-in of the adapter answers; the tenant, the counter and the usage are the real ones.
    intakeExtractHooks.ready = () => true;
    intakeExtractHooks.ask = (input) => {
      const asked = readRequest(input);
      setMockFixtures([{ match: asked.user, steps: [{ object: rightAnswer(asked) }] }]);
      return askModel(input);
    };
    const run = (tenantId: string, lines: DocLine[]) =>
      read(lines, freshState(), { tenantId, deadline: Date.now() + HOUR });
    // Four pages for a; b may count two of its three.
    const [first, second] = await Promise.all([
      run(a.tenantId, LONG.slice(0, 160)),
      run(b.tenantId, LONG.slice(0, 120)),
    ]);
    expect(first).toMatchObject({ ended: 'done', usage: { requests: 4, turns: 9 } });
    expect(names(first?.rows ?? [])).toEqual(dishNames(1, 160));
    expect(second).toMatchObject({ ended: 'daily', usage: { requests: 2, turns: 5 } });
    expect(names(second?.rows ?? [])).toEqual(dishNames(1, 80));
    for (const [tenantId, result] of [
      [a.tenantId, first],
      [b.tenantId, second],
    ] as const) {
      const rows = await usageRows(tenantId);
      expect(rows).toMatchObject({
        ai_requests: result?.usage.requests,
        ai_tokens: result?.usage.tokens,
        ai_input_tokens: result?.usage.input,
        ai_output_tokens: result?.usage.output,
        'ai_tokens.intake.extract': result?.usage.tokens,
      });
    }
    // The day of b is used up, that of a is not.
    expect(await run(b.tenantId, dishes(20))).toMatchObject({
      ended: 'daily',
      usage: { turns: 0 },
    });
    expect(await run(a.tenantId, dishes(20))).toMatchObject({ ended: 'done' });
  });

  it('reliable: a tenant without the feature and one that does not exist get nothing sent', async () => {
    intakeExtractHooks.ready = () => true;
    const ask = vi.fn();
    intakeExtractHooks.ask = ask;
    const plain = await seedTenant({
      subdomain: `rdc${tag}`,
      plan: `plan${tag}`,
      users: [`c${tag}@example.test`],
    });
    tenants.push(plain);
    const deadline = Date.now() + HOUR;
    for (const tenantId of [plain.tenantId, crypto.randomUUID()]) {
      const result = await read(dishes(20), freshState(), { tenantId, deadline });
      expect(result).toMatchObject({ ended: 'feature_off', state: freshState() });
    }
    expect(ask).not.toHaveBeenCalled();
  });
});
