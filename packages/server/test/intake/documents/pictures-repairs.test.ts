// What a second reading of TIMPU3S06 found (TIMPU3S06B): something that a picture page holds was
// dropped, joined or left out without a word. The number is that of the finding in the step's brief.
// A made-up source and a made-up model (picture-support.ts), but for the joining, which has rows.
import type { DocPage, FoundTable } from '@erp/intake-docs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanMessage, TOO_LARGE } from '../../../src/adapters/model-files.ts';
import { estimateReading } from '../../../src/intake/documents/estimate.ts';
import { joinPictures } from '../../../src/intake/documents/join.ts';
import { NoPictureError } from '../../../src/intake/documents/pictures.ts';
import { planPieces } from '../../../src/intake/documents/pieces.ts';
import type { DocLine, ExtractedRow, ExtractState } from '../../../src/intake/documents/types.ts';
import { clear, dishNames, lineOf, type Options, turnOf } from './extract-support.ts';
import {
  dishesIn,
  documentOf,
  drawings,
  FAILED,
  type Instead,
  type MadeUp,
  openIds,
  pictureWorld,
  readPictures,
  type SourceOptions,
  scan,
  sourceOf,
  textPage,
  throughJson,
} from './picture-support.ts';

afterEach(() => {
  clear();
  vi.restoreAllMocks();
});

const BANDS = ['b1-0-0-896', 'b1-0-812-1708', 'b1-0-1624-1902'];

/** One run over the document; the source ends a reading that draws without end. */
async function run(
  document: MadeUp,
  {
    model,
    state,
    source: how,
    ...options
  }: Options & { model?: Instead; state?: ExtractState; source?: SourceOptions } = {},
) {
  const made = pictureWorld(document, model);
  const change = how?.change ?? ((drawn) => drawn);
  const source = sourceOf(document, {
    ...how,
    change: (drawn, input, index) => {
      if (index >= 30) throw new Error('drawn without end');
      return change(drawn, input, index);
    },
  });
  const result = await readPictures(document, source, state && throughJson(state), options);
  return { result, names: made.names(), drawn: drawings(source) };
}
type Ran = Awaited<ReturnType<typeof run>>;

/** The dishes that several runs gave together. */
const dishesOf = (...runs: Ran[]): unknown[][] =>
  dishesIn({
    state: (runs.at(-1) as Ran).result.state,
    rows: runs.flatMap(({ result }) => result.rows),
  });

/** The provider is away for these pieces, so they stay open. */
const away =
  (...ids: string[]): Instead =>
  (name) => {
    if (ids.includes(name)) throw new Error('away');
    return undefined;
  };

/** Every way a list of open pieces can be damaged; `piece` is one that was in it. */
const damagedLists = (piece: object): unknown[] => [
  ...[undefined, null, 'x', {}, [], [null], [{ tries: 0 }], [7], ['x']],
  ...[{}, 'x', 7, null, { ...piece, page: undefined }, { ...piece, page: '1' }].map((other) => [
    { piece: other, tries: 0 },
  ]),
  [{ piece: { ...piece, page: 7 }, tries: 0 }],
  [{ piece: { ...piece, page: null }, tries: 0 }],
  [{ piece: { ...piece, id: undefined }, tries: 0 }],
  [{ piece: { ...piece, id: 7 }, tries: 0 }],
];

// ---------- two readings of one entry ----------

const [A, B] = ['b1-0-0-896', 'b1-0-812-1708'];
const rowOf = (
  id: string,
  [y0, y1]: readonly [number, number],
  cells: Record<string, string>,
  table = 't1',
): ExtractedRow => ({
  ...{ id: `${id}.1`, table, cells, at: { x0: 50, x1: 1_300, y0, y1 } },
  places: Object.fromEntries(
    Object.keys(cells).map((name) => [name, { place: { page: 1 }, from: 'picture' as const }]),
  ),
});

/** The columns that are unsure in the one row that stays, and its cells. */
function joinedOf(upper: ExtractedRow, lower: ExtractedRow) {
  const rows = joinPictures([upper, lower]);
  expect(rows).toHaveLength(1);
  const [{ id, cells, places }] = rows as [ExtractedRow];
  return { id, cells, unsure: Object.keys(places).filter((name) => places[name]?.unsure) };
}
const valuesOf = (
  upper: string,
  lower: string,
  above: readonly [number, number],
  below: readonly [number, number],
) => joinedOf(rowOf(A, above, { Value: upper }), rowOf(B, below, { Value: lower }));

/** What one reading leaves out of the other, though it is no beginning of whole lines. */
const DIFFERENT = [
  ...[
    ['male', 'female'],
    ['paid', 'unpaid'],
    ['Eis', 'Reis'],
    ['A', 'A, G'],
    ['€12.50', '-€12.50'],
    ['12.50', '(€12.50)'],
    ['12.50', '\u201312.50'],
    ['12.50', '12.50 -'],
    ['1/2', '1 1/2'],
    ['½', '1½'],
    ['12', '10-12'],
    ['4 kg', '< 4 kg'],
    ['5 mg', '5 MG'],
    ['mg', 'MG'],
    ['1 234', '1234'],
  ],
] as [string, string][];

describe('two readings of one entry', () => {
  it('finding 1: a value that another one only contains is another value, where no edge cut', () => {
    const all = [...DIFFERENT, ['vegan', 'not vegan'], ['12.50', '12.50 CR']] as const;
    for (const [short, long] of all) {
      // The lower reading stays in the first place, the upper one in the second.
      for (const box of [
        [842, 868],
        [820, 846],
      ] as const) {
        for (const [upper, lower] of [
          [short, long],
          [long, short],
        ] as const) {
          const made = valuesOf(upper, lower, box, box);
          expect([upper, lower, made.unsure]).toEqual([upper, lower, ['Value']]);
        }
      }
    }
  });

  it('finding 1: at an edge only whole lines are cut off, and the value has to say so', () => {
    // The box of the dropped reading ends at the edge, and the entry goes on beyond it.
    const cuts = [
      { of: 'upper', dropped: [850, 896], kept: [850, 940] },
      { of: 'lower', dropped: [812, 850], kept: [770, 850] },
    ] as const;
    for (const { of, dropped, kept } of cuts) {
      const made = (short: string, long: string) =>
        of === 'upper'
          ? valuesOf(short, long, dropped, kept)
          : valuesOf(long, short, kept, dropped);
      for (const [short, long] of DIFFERENT) {
        // `A` is the first line of `A, G` in no reading: the comma stands on it.
        expect([of, short, made(short, long).unsure]).toEqual([of, short, ['Value']]);
      }
      // The wrong end of the value: that edge cannot have cut it.
      const [first, last] = ['Fish soup', 'with cream'];
      const [right, wrong] = of === 'upper' ? [first, last] : [last, first];
      expect(made(right, `${first} ${last}`).unsure).toEqual([]);
      expect(made(wrong, `${first} ${last}`).unsure).toEqual(['Value']);
      // The reading that stays says less.
      expect(made(`${first} ${last}`, right).unsure).toEqual(['Value']);
    }
  });

  it('finding 1: a box at the edge is no cut when the other reading ends there too', () => {
    // One line, seen whole by both: what one of them has more, the other did not read.
    expect(valuesOf('12.50', '12.50 CR', [866, 893], [866, 895]).unsure).toEqual(['Value']);
    expect(valuesOf('not vegan', 'vegan', [813, 840], [813, 840]).unsure).toEqual(['Value']);
  });

  it('finding 1: two readings that agree raise no doubt, whatever the box', () => {
    for (const [upper, lower] of [
      ['12.50', '12.50'],
      ['Fish  soup', 'Fish soup'],
      ['FISH SOUP', 'Fish soup'],
      ['A\u0308pple', '\u00C4pple'],
    ] as const) {
      for (const box of [
        [842, 868],
        [820, 846],
        [866, 896],
        [812, 840],
      ] as const) {
        expect([upper, valuesOf(upper, lower, box, box).unsure]).toEqual([upper, []]);
      }
    }
  });

  it('finding 2: an entry that the two bands gave to different tables is unsure', () => {
    const box = [842, 868] as const;
    for (const [dropped, kept] of [
      [
        { Name: 'Bike', 'Rent price': '12' },
        { Name: 'Bike', 'Sale price': '12' },
      ],
      [{ Food: 'Nuts bar', Allergen: 'nuts' }, { Dish: 'Nuts bar' }],
      // Also with the same columns.
      [{ Dish: 'Soup' }, { Dish: 'Soup' }],
    ] as [Record<string, string>, Record<string, string>][]) {
      const made = joinedOf(rowOf(A, box, dropped, 't2'), rowOf(B, box, kept));
      expect(made).toMatchObject({ cells: kept, unsure: Object.keys(kept) });
    }
  });

  it('finding 3: a line that was plainly cut raises no doubt, also with a number at the cut', () => {
    const cutBelow = valuesOf('Menu 1', 'Menu 1 200 g beef', [850, 890], [850, 940]);
    expect(cutBelow).toEqual({ id: `${B}.1`, cells: { Value: 'Menu 1 200 g beef' }, unsure: [] });
    const cutAbove = valuesOf('Breakfast - 2 eggs', '2 eggs', [770, 850], [815, 850]);
    expect(cutAbove).toEqual({ id: `${A}.1`, cells: { Value: 'Breakfast - 2 eggs' }, unsure: [] });
  });
});

// ---------- going on from a damaged state ----------

/** A scan whose second band is still open. */
async function bandLeft(): Promise<{ document: MadeUp; first: Ran; state: ExtractState }> {
  const document = documentOf(scan(1, 1));
  const first = await run(document, { model: away('b1-0-812-1708') });
  const state = throughJson(first.result.state);
  expect(openIds(state)).toEqual(['b1-0-812-1708']);
  return { document, first, state };
}

describe('a list of open pieces that is damaged', () => {
  it('finding 4: an entry that does not name its page loses no part of it', async () => {
    const { document, first, state } = await bandLeft();
    const lists = damagedLists(state.openPictures?.[0]?.piece as object);
    for (const openPictures of lists) {
      const next = await run(document, { state: { ...state, openPictures } as ExtractState });
      expect([openPictures, next.names]).toEqual([openPictures, ['b1-0-812-1708']]);
      expect(next.drawn).toEqual(['1 812-1708']);
      expect(next.result).toMatchObject({ ended: 'done', unread: [], usage: { turns: 1 } });
      expect(dishesOf(first, next)).toEqual([dishNames(1, 30)]);
    }
  });

  it('finding 4: of two entries with one id or none, both pieces are asked', async () => {
    const document = documentOf(scan(1, 1));
    const first = await run(document, { model: away(...BANDS.slice(1)) });
    const { state } = first.result;
    const pieces = (state.openPictures ?? []).map(({ piece }) => piece);
    expect(pieces.map(({ id }) => id)).toEqual(BANDS.slice(1));
    for (const id of [undefined, null, '', BANDS[1], BANDS[2], BANDS[0]]) {
      const openPictures = pieces.map((piece) => ({ piece: { ...piece, id }, tries: 0 }));
      const next = await run(document, { state: { ...state, openPictures } as ExtractState });
      expect([id, [...next.names].sort()]).toEqual([id, BANDS.slice(1).sort()]);
      expect(next.result).toMatchObject({ ended: 'done', unread: [], usage: { turns: 2 } });
      expect(dishesOf(first, next)).toEqual([dishNames(1, 30)]);
    }
  });

  it('finding 4: an empty list that lost a piece is no page that was read', async () => {
    const document = documentOf(scan(1, 1));
    // The second band is halved, and its lower half meets an outage.
    const first = await run(document, {
      model: (name) => {
        if (name === 'b1-0-1218-1708') throw new Error('away');
        return name === 'b1-0-812-1708' ? FAILED() : undefined;
      },
    });
    expect(openIds(first.result.state)).toEqual(['b1-0-1218-1708']);
    const next = await run(document, { state: { ...first.result.state, openPictures: [] } });
    expect(next.names).toEqual(['b1-0-1218-1708']);
    expect(next.result).toMatchObject({ ended: 'done', unread: [], usage: { turns: 1 } });
    expect(dishesOf(first, next)).toEqual([dishNames(1, 30)]);
  });

  it('finding 4: a list that is whole keeps its order and its tries, and nothing more is open', async () => {
    const document = documentOf(scan(1, 1));
    let lastBand = 0;
    const first = await run(document, {
      model: (name) => {
        if (/^b1-0-(812-1302|1218-1708)$/.test(name)) throw new Error('away');
        if (name === BANDS[2] && ++lastBand === 2) throw new Error('away');
        return name === BANDS[1] || name === BANDS[2] ? FAILED() : undefined;
      },
    });
    const { state } = first.result;
    const list = state.openPictures ?? [];
    expect(list.map(({ piece, tries }) => [piece.id, tries])).toEqual([
      ...[
        ['b1-0-812-1302', 0],
        ['b1-0-1218-1708', 0],
      ],
      [BANDS[2], 1],
    ]);
    // No time for a turn: the list is looked at, and nothing else is done.
    const next = await run(document, {
      state,
      source: {
        change: () => {
          throw new NoPictureError('again');
        },
      },
    });
    expect(next.result.state.openPictures).toEqual(list);
    // With both halves open the band that failed is not asked again, also when one of them is lost.
    for (const openPictures of [list, list.slice(1), list.slice(0, -1)]) {
      const last = await run(document, { state: { ...state, openPictures } });
      expect(last.names).not.toContain(BANDS[1]);
      expect(last.result).toMatchObject({ ended: 'done', unread: [] });
      expect(dishesOf(first, last)).toEqual([dishNames(1, 30)]);
    }
  });

  it('finding 5: a page that may not be asked any more is told, also when the list is damaged', async () => {
    const { document, first, state } = await bandLeft();
    const whole = await run(document, { state, setting: 'text' });
    expect(whole.result).toMatchObject({ ended: 'done', unread: [{ page: 1, kind: 'whole' }] });
    expect(whole.result.state.notices).toMatchObject({ pictures_not_sent: 1 });
    for (const openPictures of damagedLists(state.openPictures?.[0]?.piece as object)) {
      const damaged = { ...state, openPictures } as ExtractState;
      const next = await run(document, { state: damaged, setting: 'text' });
      expect([openPictures, next.result]).toEqual([openPictures, whole.result]);
      // Nor when nobody can draw pages any more.
      const without = await run(document, { state: damaged, pictures: undefined });
      expect(without.result).toMatchObject({ unread: [{ page: 1, kind: 'whole' }] });
      expect(without.result.state.notices).toMatchObject({ pieces_unread: 1 });
    }
    // A page that was read to its end is not told: nothing of it is missing.
    const read = await run(document, { state });
    const state2 = { ...read.result.state, openPictures: null } as unknown as ExtractState;
    const after = await run(document, { state: state2, setting: 'text' });
    expect(after.result).toMatchObject({ ended: 'done', unread: [] });
    expect(after.result.state.notices).not.toHaveProperty('pictures_not_sent');
    expect(dishesOf(first, read)).toEqual([dishNames(1, 30)]);
  });
});

describe('a page that was cut before another one was looked at', () => {
  /** Page 1 cannot be drawn in the first run, gives no row in the second where it is taken to lie,
   * and has its own look and is read in the third. Of page 3, cut in the first, one band is left. */
  async function pageThreeLeft(document: MadeUp, left: string) {
    const runs: Ran[] = [];
    for (let at = 0; at < 3; at++) {
      const last = runs.at(-1)?.result.state;
      const next = await run(document, {
        model: away(left),
        ...(last && { state: last }),
        source: {
          change: (drawn, { page }) => {
            if (page === 1 && at === 0) throw new NoPictureError('again');
            return drawn;
          },
        },
      });
      expect(openIds(next.result.state)).toEqual([left]);
      expect(next.result.state.pictures?.[1]?.looked).toBe(at === 2 ? true : undefined);
      runs.push(next);
    }
    const { state } = (runs[2] as Ran).result;
    const gone = { ...state, openPictures: null } as unknown as ExtractState;
    const { height: _, ...three } = state.pictures?.[3] ?? { rows: 0, draws: 0, lookTries: 0 };
    return { runs, gone, unmeasured: { ...gone, pictures: { ...gone.pictures, 3: three } } };
  }
  const idsOf = (...runs: Ran[]): string[] =>
    runs.flatMap(({ result }) => result.rows.map(({ id }) => id));

  it('finding 6: it goes on at the turn it was cut at, whatever a later look says', async () => {
    const side = { turn: 90, count: 20 } as const;
    const document = documentOf(scan(1, 1), scan(2, 31, side), scan(3, 51, side));
    const { runs, gone, unmeasured } = await pageThreeLeft(document, 'b3-90-0-896');
    for (const [state, drawn] of [
      [gone, '3 0-896 at 90'],
      [unmeasured, '3 bands at 90'],
    ] as const) {
      const next = await run(document, { state });
      expect(dishesOf(...runs, next)).toEqual([dishNames(1, 70)]);
      expect([next.names, next.drawn]).toEqual([['b3-90-0-896'], [drawn]]);
      expect(next.result).toMatchObject({ ended: 'done', unread: [] });
      expect(next.result.state.turns).toEqual({ 1: 0, 2: 90, 3: 90 });
    }
  });

  it('finding 6: it goes on in bands, though a later look finds cards', async () => {
    const cards = { layout: 'cards', count: 8, turn: 180 } as const;
    const document = documentOf(scan(1, 1, cards), scan(2, 9), scan(3, 39));
    const { runs, gone, unmeasured } = await pageThreeLeft(document, 'b3-0-812-1708');
    for (const state of [gone, unmeasured]) {
      const next = await run(document, { state });
      expect(dishesOf(...runs, next)).toEqual([dishNames(1, 68)]);
      expect(next.names).toEqual(['b3-0-812-1708']);
      expect(next.result).toMatchObject({ ended: 'done', unread: [] });
      const ids = idsOf(...runs, next);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('finding 7: a page that was read to its end is not drawn again, nor held, nor ends a run', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31, { layout: 'cards', count: 8 }));
    const read = await run(document);
    expect(read.result.ended).toBe('done');
    const { state } = read.result;
    const { height: _, ...page } = state.pictures?.[1] ?? { rows: 0, draws: 0, lookTries: 0 };
    for (const damage of [
      { openPictures: null },
      { openPictures: [{}] },
      { openPictures: null, pictures: { ...state.pictures, 1: page } },
    ]) {
      for (const how of [
        {},
        { source: { hidden: () => 'some' } },
        { limits: { turnsPerDocument: state.turnsUsed } },
        { state: { budget: state.tokens } },
      ] as { state?: Partial<ExtractState> }[]) {
        const next = await run(document, {
          ...how,
          state: { ...state, ...damage, ...how.state } as ExtractState,
        });
        expect([next.drawn, next.names]).toEqual([[], []]);
        expect(next.result).toMatchObject({ ended: 'done', unread: [], hidden: { pages: [] } });
        expect(next.result.state.notices).toEqual(state.notices);
      }
    }
  });

  it('finding 7: a height that cannot be is not cut into bands: the page is drawn once', async () => {
    const { document, first, state } = await bandLeft();
    for (const height of [undefined, null, 0, -1, 896, 1_901.5, 1e15, '1902']) {
      const pictures = { 1: { ...state.pictures?.[1], height } };
      const next = await run(document, { state: { ...state, pictures } as ExtractState });
      expect([height, next.names, next.drawn]).toEqual([height, ['b1-0-812-1708'], ['1 bands']]);
      expect(next.result).toMatchObject({ ended: 'done', unread: [] });
      expect(next.result.state.pictures?.[1]?.height).toBe(1_902);
      expect(dishesOf(first, next)).toEqual([dishNames(1, 30)]);
    }
  });
});

describe('any damage at any moment', () => {
  it('finding 4: no dish is lost without a word and none is read twice (seeds 1 to 60)', async () => {
    const cards = { layout: 'cards', count: 8 } as const;
    const tall = { width: 400, height: 1_200 } as const;
    const document = documentOf(
      ...[scan(1, 1, { turn: 180 }), scan(2, 31), scan(3, 61, { turn: 90, count: 20 })],
      ...[scan(4, 81, cards), scan(5, 89, tall), scan(6, 119)],
    );
    let damages = 0;
    for (let seed = 1; seed <= 60; seed++) {
      let random = seed;
      const next = (below: number): number => {
        random = (random * 48_271) % 2_147_483_647;
        return random % below;
      };
      const runs: Ran[] = [];
      let state: ExtractState | undefined;
      do {
        const last = await run(document, {
          ...(state && { state }),
          model: () => {
            const chance = runs.length > 20 ? 99 : next(100);
            if (chance < 12) throw new Error('away');
            return chance < 24 ? FAILED() : undefined;
          },
        });
        runs.push(last);
        state = throughJson(last.result.state);
        if (last.result.ended === 'done') break;
        const list = state.openPictures ?? [];
        const lists = [list, ...damagedLists(list[0]?.piece ?? {}), list.slice(1), [...list, {}]];
        const openPictures = lists[next(lists.length)];
        if (openPictures !== list) damages += 1;
        Object.assign(state, { openPictures });
        const page = state.pictures?.[1 + next(6)];
        if (page && next(4) === 0) delete page.height;
      } while (runs.length < 60);
      const { result } = runs.at(-1) as Ran;
      expect([seed, result.ended]).toEqual([seed, 'done']);

      const ids = runs.flatMap((one) => one.result.rows.map(({ id }) => id));
      expect([seed, ids.length]).toEqual([seed, new Set(ids).size]);
      expect(new Set(result.state.done).size).toBe(result.state.done.length);
      const dishes = dishesOf(...runs).flat();
      expect([seed, dishes.length]).toEqual([seed, new Set(dishes).size]);
      for (const [page, facts] of document.facts) {
        const missing = dishNames(facts.first, facts.first + facts.count - 1).filter(
          (dish) => !dishes.includes(dish),
        );
        const isTold = result.unread.some((part) => part.page === page);
        expect([seed, page, isTold ? [] : missing]).toEqual([seed, page, []]);
      }
    }
    expect(damages).toBeGreaterThan(60);
  });
});

// ---------- a look that sees a part ----------

describe('a look at the first band of a tall page', () => {
  const none = () => turnOf({ tables: [], layout: 'none', turn: 0 });
  const TALL = { width: 400, height: 1_200, count: 40 } as const;
  /** The first band is empty: its dishes are not seen, and the look finds nothing. */
  const emptyTop: Instead = (name) => (name === 'look 1' ? none() : undefined);
  const REST = ['b1-0-812-1708', 'b1-0-1624-2520', 'b1-0-2436-3332', 'b1-0-3248-4032'];
  const turnsOf = (document: MadeUp): number =>
    estimateReading({
      plan: planPieces({ lines: [] }, [1]),
      document: { lines: [], pages: document.pages, tables: [] },
      pages: document.pages.map(({ page }) => page),
      setting: 'all',
      pictures: true,
    }).turns;

  it('finding 8: none settles that band only, and the rest of the page is asked', async () => {
    const document = documentOf(scan(1, 1, TALL));
    const { result, names, drawn } = await run(document, { model: emptyTop });
    expect(names).toEqual(['look 1', ...REST]);
    expect(drawn).toHaveLength(2);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(result.state.pictures?.[1]).not.toHaveProperty('layout');
    // The dishes that begin below the first band's end, and those of the overlap.
    const [dishes = []] = dishesIn(result);
    expect(dishes.at(-1)).toBe('Dish 40');
    expect(dishes.length).toBeGreaterThan(30);
    expect(names.length).toBeLessThanOrEqual(turnsOf(document));
  });

  it('finding 8: the rest is asked in a later run too, and with a damaged list', async () => {
    const document = documentOf(scan(1, 1, TALL));
    const first = await run(document, {
      model: (...asked) => emptyTop(...asked) ?? away(...REST)(...asked),
    });
    expect(first.names).toEqual(['look 1', ...REST]);
    expect(first.result.ended).toBe('away');
    const { state } = first.result;
    for (const openPictures of [state.openPictures, null, []]) {
      const next = await run(document, { state: { ...state, openPictures } as ExtractState });
      expect(next.names).toEqual(REST);
      expect(next.result).toMatchObject({ ended: 'done', unread: [] });
      expect(dishesOf(first, next)[0]?.at(-1)).toBe('Dish 40');
    }
  });

  it('finding 8: with an empty top the pages after it are not given up, and the turns stay within the estimate', async () => {
    const document = documentOf(scan(1, 1, TALL), scan(2, 41), scan(3, 71, { ...TALL, count: 20 }));
    const { result, names } = await run(document, { model: emptyTop });
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(names.filter((name) => name.startsWith('look'))).toEqual(['look 1', 'look 2']);
    const [dishes = []] = dishesIn(result);
    expect(dishes.slice(-50)).toEqual(dishNames(41, 90));
    expect(names.length).toBeLessThanOrEqual(turnsOf(document));
  });

  it('finding 8: a tall page without any entry ends, each band asked once', async () => {
    const document = documentOf(scan(1, 1, { ...TALL, layout: 'none' }));
    const { result, names } = await run(document);
    expect(names).toEqual(['look 1', ...REST]);
    expect(result).toMatchObject({ ended: 'done', rows: [], unread: [] });
    const again = await run(document, { state: result.state });
    expect([again.names, again.drawn, again.result.state]).toEqual([[], [], result.state]);
  });

  it('finding 8: a whole picture that failed is told, as an empty top says nothing of it', async () => {
    // Page 1 makes page 2 a whole picture at 90, which nobody can read.
    const cards = { layout: 'cards', turn: 90, count: 8 } as const;
    for (const { stands, says, asked, read } of [
      { stands: 90, says: 0, asked: ['b2-0-812-1708', 'b2-0-3248-4032'], read: 0 },
      { stands: 0, says: 0, asked: ['b2-0-812-1708', 'b2-0-3248-4032'], read: 6 },
      { stands: 90, says: 90, asked: [], read: 0 },
    ] as const) {
      const document = documentOf(
        scan(1, 1, cards),
        scan(2, 9, { ...TALL, count: 8, turn: stands }),
      );
      const { result, names } = await run(document, {
        model: (name) => {
          if (name === 'look 2') return turnOf({ tables: [], layout: 'none', turn: says });
          return name === 'w2-90' ? FAILED() : undefined;
        },
      });
      expect(names.slice(0, 5)).toEqual(['look 1', 'w1-90', 'w2-90', 'w2-90', 'look 2']);
      const rest = names.slice(5);
      expect([rest.at(0), rest.at(-1)]).toEqual([asked.at(0), asked.at(-1)]);
      expect(result).toMatchObject({
        ended: 'done',
        unread: [{ page: 2, kind: 'whole', turn: 90 }],
      });
      expect(result.state.notices).toMatchObject({ pieces_unread: 1 });
      expect(dishesIn(result).flat()).toHaveLength(8 + read);
      const again = await run(document, { state: result.state });
      expect([again.names, again.drawn, again.result.state]).toEqual([[], [], result.state]);
    }
  });

  it('finding 8: past the most turns the rest of the page is told as unread', async () => {
    const document = documentOf(scan(1, 1, TALL));
    const { result } = await run(document, { model: emptyTop, limits: { turnsPerDocument: 3 } });
    expect(result.ended).toBe('limit');
    expect(result.unread).toHaveLength(2);
    expect(result.state.notices).toMatchObject({ pieces_unread: 2 });
  });
});

// ---------- what is counted and told ----------

describe('what is said of a reading', () => {
  it('finding 9: the estimate counts the found tables as the run sends them', () => {
    const page = (number: number, kind: DocPage['kind']): DocPage => ({
      ...{ page: number, kind, width: 595, height: 842 },
    });
    const found = (number: number, on: number, columns: string[]): FoundTable => ({
      ...{ number, page: on, table: { name: 'Menu', columns, rows: [] }, places: [] },
    });
    const text: DocLine[] = [lineOf(1, 'Soup 45 kr')];
    /** Page 1 is of text, page 2 a picture, and page 3 is not asked for. */
    const tokensOf = (tables: FoundTable[], pages: number[]): number =>
      estimateReading({
        plan: planPieces({ lines: text }, pages),
        document: {
          lines: text,
          pages: [page(1, 'text'), page(2, 'picture'), page(3, 'text')],
          tables,
        },
        ...{ pages, setting: 'all', pictures: true },
      }).tokensIn;
    const long = 'n'.repeat(5_000);
    for (const pages of [[1], [2], [1, 2]]) {
      const [own = 0] = pages;
      const without = tokensOf([], pages);
      // Of a page that is not asked for.
      expect(tokensOf([found(1, 3, ['Dish', 'Price'])], pages)).toBe(without);
      expect(tokensOf([found(1, own, ['Dish', 'Price'])], pages)).toBeGreaterThan(without);
      // Names of any length and columns without number are sent shortened.
      const short = tokensOf([found(1, own, [long.slice(0, 80)])], pages);
      expect(tokensOf([found(1, own, [long])], pages)).toBeLessThanOrEqual(
        short + 2 * pages.length,
      );
      const names = Array.from({ length: 500 }, (_, i) => `c${i}`);
      expect(tokensOf([found(1, own, names)], pages)).toBe(
        tokensOf([found(1, own, names.slice(0, 50))], pages),
      );
    }
  });

  it('finding 10: a scan past the limit of pages is told, also when all text is perhaps hidden', async () => {
    const hidden: DocLine = { ...lineOf(1, 'a hidden line'), maybeHidden: true };
    const text = { ...textPage(1, 1, 0), lines: [hidden] };
    const document = documentOf(text, scan(2, 1));
    const limits = { pagesPerDocument: 1 };
    const first = await run(document, { limits });
    expect(first.result).toMatchObject({
      ...{ ended: 'done', unread: [{ page: 2, kind: 'whole' }], usage: { turns: 0 } },
      state: { notices: { pages_over_limit: 1 } },
    });
    expect([first.names, first.drawn]).toEqual([[], []]);
    expect(first.result.hidden.pages).toMatchObject([{ page: 1, lines: 1 }]);
    // Told once.
    const again = await run(document, { limits, state: first.result.state });
    expect(again.result).toEqual(first.result);
    // With the setting `text` it ends as before.
    const only = await run(document, { limits, setting: 'text' });
    expect(only.result).toMatchObject({ ended: 'hidden_only', unread: [] });
  });

  it('finding 11: raw bytes and pairs of hex digits are taken out of an error', () => {
    const words = 'zanzibar!marker';
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, ...Buffer.from(`JFIF\0 ${words}`)]);
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0'));
    const four = bytes.toString('hex').replace(/.{4}(?=.)/g, '$& ');
    const start = 'the picture is not valid: ';
    for (const [repeated, trace] of [
      [bytes.toString('latin1'), 'marker'],
      [bytes.toString('utf8'), 'marker'],
      [new TextDecoder('windows-1252').decode(bytes), 'marker'],
      // Without its beginning.
      [bytes.subarray(4).toString('latin1'), 'marker'],
      [bytes.toString('latin1').slice(0, 4), '\u00FF'],
      [[...bytes].map((byte) => `\\x${byte.toString(16).padStart(2, '0')}`).join(''), 'xff'],
      [`\\xff\\xd8\\xff\\xe0 ${words}`, 'marker'],
      [hex.join(' '), 'ff'],
      [hex.join(' ').toUpperCase(), 'FF'],
      [hex.join(', '), 'ff'],
      [hex.join(':'), 'ff'],
      [hex.map((pair) => `0x${pair}`).join(', '), 'ff'],
      [four, 'ffd8'],
    ] as const) {
      expect(repeated).toContain(trace);
      const cleaned = cleanMessage(`${start}${repeated}`);
      expect(cleaned).not.toContain(trace);
      expect(cleaned).toBe(`${start}[data]`);
    }
    // What the caller reads is kept behind them.
    const long = cleanMessage(`${start}${bytes.toString('latin1')}: prompt is too long`);
    expect(long).toMatch(TOO_LARGE);
    expect(long).not.toContain('marker');
  });

  it('finding 11: ordinary words stay as they are, in any language', () => {
    for (const plain of [
      'Bilden är för stor: högst 3,75 MB får skickas, även på Åland',
      "L'image dépasse la limite, ça ne peut être lu (Dœuf, naïve, ÿ)",
      'الصورة كبيرة جدًا: الحد الأقصى ٥ ميغابايت',
      'تصویر نمی\u200Cخواند',
      '图片太大：最多允许五兆字节，请重试。',
      '画像が大きすぎます。もう一度お試しください。',
      'ขนาดรูปภาพใหญ่เกินไป',
      'Изображение слишком большое: не более 5 МБ',
      'the picture has 1344 x 1902 pixels, 5 MB, code 4a, and a face at 10 20 30',
      'add a decade to a faded facade, be a bee',
      'one\ttab, two pictures \u{1F600}',
    ]) {
      expect(cleanMessage(plain)).toBe(plain);
    }
  });

  it('finding 11: a message with a whole picture in it is cleaned, and nothing is thrown', () => {
    // 8 MB: a pattern that goes through all of it runs out of stack, and work that grows with the
    // square of the length takes hours.
    for (const part of ['a', '10 ', 'ff ', '0x', 'ab', '\\x']) {
      const data = part.repeat(Math.ceil(8_000_000 / part.length));
      for (const words of ['', 'the picture is not valid: ']) {
        expect(cleanMessage(words + data).trimEnd()).toBe(`${words}[data]`);
      }
      expect(cleanMessage(`refused: ${data}: prompt is too long`)).toMatch(TOO_LARGE);
    }
    // A run that begins right before the end of what is looked at.
    for (const lead of [99_950, 99_990]) {
      const message = `refused: ${'a'.repeat(lead)} ${'Qk'.repeat(5_000)} here`;
      expect(cleanMessage(message)).toMatch(/^refused: \[data\]( \[data\])?$/);
    }
    for (const part of ['\u00E5', 'ff d8 zz ']) {
      expect(cleanMessage(part.repeat(1_000_000)).length).toBeLessThanOrEqual(500);
    }
  });
});
