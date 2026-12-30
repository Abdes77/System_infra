// A reading with picture pages that is stopped and gone on with (TIMPU3S04, Q40.451 and Q40.454):
// stopped anywhere, in a drawing too, it gives what one run gives and asks no finished piece again;
// and what is kept between runs holds no picture and stays small.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { marksOf, placesOf, toBundle } from '../../../src/intake/documents/bundle.ts';
import { raiseBudget } from '../../../src/intake/documents/extract.ts';
import { bandPiece, bandStrips, halveBand } from '../../../src/intake/documents/pictures.ts';
import {
  type BandPiece,
  type ExtractedRow,
  type ExtractState,
  LIMITS,
  type PicturePage,
} from '../../../src/intake/documents/types.ts';
import {
  clear,
  dishNames,
  freshState,
  openedState,
  readOn,
  START,
  sumOf,
  turnOf,
} from './extract-support.ts';
import {
  bothOpen,
  dishesIn,
  documentOf,
  drawings,
  FAILED,
  foundTable,
  type Instead,
  openIds,
  pictureWorld,
  readPictures,
  scan,
  seen,
  sourceOf,
  textPage,
  throughJson,
} from './picture-support.ts';

afterEach(() => {
  clear();
  vi.restoreAllMocks();
});

const HOUR = 3_600_000;
/** Text, a found table, scans one after the other, one upside down, cards, and a photo of nothing. */
const MIXED = documentOf(
  ...[textPage(1, 1), textPage(2, 21, 40), scan(3, 61), scan(4, 91, { count: 55 })],
  ...[textPage(5, 146), scan(6, 166, { turn: 180 }), scan(7, 196, { layout: 'cards', count: 8 })],
  scan(8, 204, { layout: 'none' }),
);
const TABLES = [foundTable(2, 900)];

/** A band of page 4 fails down to its smallest strip, and a piece of text too. */
const partly: Instead = (name) =>
  /^b4-0-0-|^l2[1-9]-(25|30|40)$/.test(name) ? FAILED() : undefined;

/** All that is left of a reading: its tables, where each value stands and how sure it is. */
const madeOf = (state: ExtractState, rows: readonly ExtractedRow[]) => ({
  bundle: toBundle(state, rows, TABLES),
  places: placesOf(state, rows, TABLES),
  marks: marksOf(state, rows, TABLES),
  ids: rows.map(({ id }) => id).sort(),
  unread: [...state.unread].sort((a, b) => (a.id < b.id ? -1 : 1)),
  done: [...state.done].sort(),
  turns: state.turns,
  rows: state.rows,
});

describe('a reading with pictures that is stopped and gone on with', () => {
  it('resumes: stopped after every wave a mixed document of 8 pages gives what one run gives', async () => {
    const one = pictureWorld(MIXED, partly);
    const whole = await readPictures(MIXED, sourceOf(MIXED), freshState(), { tables: TABLES });
    expect(whole.ended).toBe('done');
    const expected = madeOf(whole.state, whole.rows);
    expect(dishesIn(whole, TABLES)).toHaveLength(1);

    const made = pictureWorld(MIXED, (...asked) => {
      made.clock.now = START + HOUR - 9_999;
      return partly(...asked);
    });
    const source = sourceOf(MIXED);
    const parts = await readOn(freshState(), (state) => {
      made.clock.now = START;
      return readPictures(MIXED, source, state, { tables: TABLES, deadline: START + HOUR });
    });
    expect(parts.endings.length).toBeGreaterThan(8);
    expect(madeOf(parts.state, parts.rows)).toEqual(expected);
    // No piece is asked more often than in one go.
    expect(made.names().sort()).toEqual(one.names().sort());
    expect(sumOf(made.written, 'ai_requests')).toBe(8);
  });

  it('resumes: a document of 8 pages stopped at 50 points (seed 20261230), no row lost or twice', async () => {
    pictureWorld(MIXED, partly);
    const once = sourceOf(MIXED);
    const whole = await readPictures(MIXED, once, freshState(), { tables: TABLES });
    const expected = madeOf(whole.state, whole.rows);
    const read = new Set(dishesIn(whole, TABLES).flat());
    expect(read.size).toBeGreaterThan(180);
    let seed = 20_261_230;
    const chance = (n: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % n;
    };
    const cuts = { drawing: 0, turn: 0 };
    const strips: number[] = [];
    for (let point = 0; point < 50; point++) {
      // Drawings and turns are counted together; at two of them the run is ended by its signal, at
      // once or a moment later, and what was under way never answers.
      const stops = new Set([chance(45), chance(45)]);
      let own = new AbortController();
      let step = 0;
      const stopsNow = (what: keyof typeof cuts): boolean => {
        if (!stops.has(step++)) return false;
        cuts[what] += 1;
        const ending = own;
        if (chance(2) === 0) ending.abort();
        else setImmediate(() => ending.abort());
        return true;
      };
      const made = pictureWorld(MIXED, (...asked) =>
        stopsNow('turn') ? new Promise(() => {}) : partly(...asked),
      );
      let open: string[] = [];
      const parts = await readOn(freshState(), async (state) => {
        own = new AbortController();
        const before = made.asked.length;
        const source = sourceOf(MIXED, {
          change: (drawn, { cut }) => {
            if (typeof cut !== 'string') strips.push(cut.strips.length);
            return stopsNow('drawing') ? new Promise(() => {}) : drawn;
          },
        });
        const result = await readPictures(MIXED, source, state, {
          tables: TABLES,
          signal: own.signal,
        });
        const names = made.names().slice(before);
        expect(names.filter((name) => state.done.includes(name))).toEqual([]);
        open = openIds(result.state);
        expect(open.filter((id) => result.state.done.includes(id))).toEqual([]);
        return result;
      });
      expect(parts.endings.at(-1)).toBe('done');
      expect(open).toEqual([]);
      expect(madeOf(parts.state, parts.rows)).toEqual(expected);
      expect(sumOf(made.written, 'ai_requests')).toBe(8);
      expect(parts.usages.reduce((sum, { tokens }) => sum + tokens, 0)).toBe(parts.state.tokens);
    }
    expect(cuts.drawing).toBeGreaterThan(5);
    expect(cuts.turn).toBeGreaterThan(40);
    // Strips are never asked for without one: such an answer would fit whatever it is.
    expect(Math.min(...strips)).toBeGreaterThan(0);
    expect(Math.max(...strips)).toBeLessThanOrEqual(LIMITS.stripsPerDraw);
  });

  it('resumes: after the look the bands are drawn at its turn, and no second look is asked', async () => {
    const document = documentOf(scan(1, 1, { turn: 90, count: 20 }));
    const made = pictureWorld(document, () => {
      made.clock.now = START + HOUR - 9_999;
      return undefined;
    });
    const source = sourceOf(document);
    const first = await readPictures(document, source);
    expect(first).toMatchObject({ ended: 'more', rows: [], state: { turns: { 1: 90 }, open: [] } });
    // No piece of a picture was made yet.
    expect(first.state).not.toHaveProperty('openPictures');
    made.clock.now = START;
    const second = await readPictures(document, source, throughJson(first.state));
    expect(second.ended).toBe('done');
    expect(made.names()).toEqual(['look 1', 'b1-90-0-896', 'b1-90-812-950']);
    expect(drawings(source)).toEqual(['1 whole', '1 bands at 90']);
    expect(dishesIn(second)).toEqual([dishNames(1, 20)]);
  });

  it('resumes: a whole picture that failed waits for its look over the end of a run', async () => {
    const document = documentOf(scan(1, 1, { layout: 'cards', count: 8 }), scan(2, 9));
    let failures = 0;
    const made = pictureWorld(document, (name) => {
      if (name !== 'w2-0') return undefined;
      failures += 1;
      if (failures === 2) made.clock.now = START + HOUR - 9_999;
      return FAILED();
    });
    const first = await readPictures(document, sourceOf(document));
    expect(first.ended).toBe('more');
    expect(first.state.openPictures).toEqual([
      { piece: { id: 'w2-0', page: 2, kind: 'whole', turn: 0 }, tries: 2 },
    ]);
    made.clock.now = START;
    made.asked.length = 0;
    const second = await readPictures(document, sourceOf(document), throughJson(first.state));
    expect(made.names()[0]).toBe('look 2');
    expect(made.names()).toHaveLength(4);
    expect(second).toMatchObject({ ended: 'done', unread: [] });
    const rows = [...first.rows, ...second.rows];
    expect(dishesIn({ state: second.state, rows })).toEqual([dishNames(1, 38)]);
  });

  it('resumes: halves are drawn in the next run, as strips of the same rows', async () => {
    const document = documentOf(scan(1, 1));
    const made = pictureWorld(document, (name) => {
      if (!name.startsWith('b')) return undefined;
      made.clock.now = START + HOUR - 9_999;
      return name === 'b1-0-812-1708' ? FAILED() : undefined;
    });
    const first = await readPictures(document, sourceOf(document));
    expect(openIds(first.state)).toEqual([...['b1-0-812-1302', 'b1-0-1218-1708']]);
    expect(first.state.pictures?.[1]).toMatchObject({ width: 1_344, height: 1_902 });
    made.clock.now = START;
    const source = sourceOf(document);
    const second = await readPictures(document, source, throughJson(first.state));
    expect(drawings(source)).toEqual(['1 812-1302 1218-1708']);
    expect(second).toMatchObject({ ended: 'done', unread: [] });
    const rows = [...first.rows, ...second.rows];
    expect(dishesIn({ state: second.state, rows })).toEqual([dishNames(1, 30)]);
  });

  it('resumes: after tokens and raiseBudget nothing is lost, and no picture is asked twice', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), scan(3, 61));
    const made = pictureWorld(document, (_, asked) =>
      turnOf(seen(asked, document), {}, 3_000, 1_500),
    );
    let state = freshState(1);
    const rows: ExtractedRow[] = [];
    const endings: string[] = [];
    for (let run = 0; run < 30 && endings.at(-1) !== 'done'; run++) {
      const result = await readPictures(document, sourceOf(document), throughJson(state));
      expect(result.state.tokens).toBeLessThanOrEqual(result.state.budget);
      endings.push(result.ended);
      rows.push(...result.rows);
      // Room for a turn, and not much more.
      state = raiseBudget(result.state, 4_000);
    }
    expect(endings.filter((ended) => ended === 'tokens').length).toBeGreaterThan(1);
    expect(endings.at(-1)).toBe('done');
    expect(new Set(made.names()).size).toBe(made.names().length);
    expect(dishesIn({ state, rows })).toEqual([dishNames(1, 90)]);
  });

  it('resumes: a heading carried over a band that ended unread stays unsure, over the ends of runs', async () => {
    const document = documentOf(scan(1, 1, { layout: 'list' }));
    const columns = [
      { name: 'Section', left: null, right: null },
      { name: 'Dish', left: 50, right: 1_000 },
    ];
    /** Entries below each other, from the top of the picture. */
    const entries = (...cells: (string | null)[][]) =>
      turnOf({
        tables: [
          {
            table: 't1',
            columns,
            rows: cells.map((of, i) => ({
              box: [50, 100 + i * 80, 1_000, 150 + i * 80],
              cells: of,
              unsure: [],
            })),
          },
        ],
      });
    const made = pictureWorld(document, (name) => {
      made.clock.now = START + HOUR - 9_999;
      if (name === 'look 1') {
        const tables = [{ name: 'Menu', columns: ['Section', 'Dish'] }];
        return turnOf({ tables, layout: 'list', turn: 0 });
      }
      if (name === 'b1-0-0-896') return entries(['Starters', 'Soup'], ['Starters', 'Bread']);
      // The heading of what follows, `Desserts`, stands here, and nobody can read it.
      if (name === 'b1-0-812-1708') return FAILED();
      return entries([null, 'Cake'], [null, 'Ice cream']);
    });
    const { endings, state, rows } = await readOn(freshState(), (from) => {
      made.clock.now = START;
      const limits = { sideBySide: 1, smallestBandRows: 896 };
      return readPictures(document, sourceOf(document), from, { limits });
    });
    expect(endings).toEqual(['more', 'more', 'more', 'more', 'done']);
    expect(state.unread).toMatchObject([{ id: 'b1-0-812-1708' }]);
    // What joining needs is in the rows of each run, and the values carried on are marked.
    expect(rows.every(({ at }) => at !== undefined)).toBe(true);
    expect(rows.map(({ above }) => above)).toEqual([
      ...[undefined, undefined, ['Section'], ['Section']],
    ]);
    const all = JSON.parse(JSON.stringify(rows)) as ExtractedRow[];
    expect(toBundle(state, all, []).tables[0]?.rows).toEqual([
      ['Starters', 'Soup'],
      ['Starters', 'Bread'],
      ['Starters', 'Cake'],
      ['Starters', 'Ice cream'],
    ]);
    expect(marksOf(state, all, [])[0]).toEqual([
      ['picture', 'picture'],
      ['picture', 'picture'],
      ['unsure', 'picture'],
      ['unsure', 'picture'],
    ]);
  });

  it('resumes: an outage leaves the pieces of a picture as they were', async () => {
    const document = documentOf(scan(1, 1));
    pictureWorld(document, (name) =>
      name === 'b1-0-0-896' ? Promise.reject(new Error('away')) : undefined,
    );
    const first = await readPictures(document, sourceOf(document));
    expect(first).toMatchObject({
      ended: 'away',
      state: { done: ['b1-0-812-1708', 'b1-0-1624-1902'] },
    });
    expect(first.state.openPictures).toMatchObject([{ piece: { id: 'b1-0-0-896' }, tries: 0 }]);
    const made = pictureWorld(document);
    const second = await readPictures(document, sourceOf(document), throughJson(first.state));
    expect(made.names()).toEqual(['b1-0-0-896']);
    const rows = [...first.rows, ...second.rows];
    expect(dishesIn({ state: second.state, rows })).toEqual([dishNames(1, 30)]);
  });
});

describe('open pieces of text and of pictures', () => {
  const TEXT = ['l1-10', 'l11-20'];
  const BANDS = [
    ...['b2-0-0-490', 'b2-0-406-896', 'b2-0-812-1302', 'b2-0-1218-1708', 'b2-0-1624-1902'],
  ];

  it('resumes: both kinds go on in the order of the pages, each piece asked once', async () => {
    const { document, state } = await bothOpen();
    expect(state.open.map(({ piece }) => piece.id)).toEqual(TEXT);
    expect(state.openPictures?.map(({ piece }) => piece.id)).toEqual(BANDS);
    // More money changes neither.
    expect(raiseBudget(state, 1)).toEqual({ ...state, budget: expect.any(Number) });
    const made = pictureWorld(document);
    const result = await readPictures(document, sourceOf(document), state);
    expect(made.names()).toEqual([...TEXT, ...BANDS, 'l51-70']);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(openIds(result.state)).toEqual([]);
    expect(result.state.done).toEqual(made.names());
    expect(dishesIn(result)).toEqual([dishNames(1, 70)]);
  });

  it('resumes: a reading is not done while one piece of either kind is open', async () => {
    const { document, state } = await bothOpen();
    pictureWorld(document);
    const read = (await readPictures(document, sourceOf(document), state)).state;
    for (const entry of [...state.open.slice(0, 1), ...(state.openPictures?.slice(0, 1) ?? [])]) {
      const { id } = entry.piece;
      const left: ExtractState = {
        ...throughJson(read),
        done: read.done.filter((other) => other !== id),
        ...(entry.piece.kind === 'lines'
          ? { open: [{ ...entry, piece: entry.piece }] }
          : { openPictures: [{ ...entry, piece: entry.piece }] }),
      };
      pictureWorld(document, () => Promise.reject(new Error('away')));
      const away = await readPictures(document, sourceOf(document), left);
      expect(away.ended).toBe('away');
      expect(openIds(away.state)).toEqual([id]);
      const made = pictureWorld(document);
      const last = await readPictures(document, sourceOf(document), throughJson(away.state));
      expect(made.names()).toEqual([id]);
      expect(last).toMatchObject({ ended: 'done', state: { done: expect.arrayContaining([id]) } });
      expect(openIds(last.state)).toEqual([]);
    }
  });

  it('resumes: past the most turns the open pieces of both kinds are unread, none forgotten', async () => {
    const { document, state } = await bothOpen();
    const made = pictureWorld(document);
    const source = sourceOf(document);
    const limits = { turnsPerDocument: state.turnsUsed };
    const result = await readPictures(document, source, state, { limits });
    expect(result.ended).toBe('limit');
    expect([made.asked, source.drawn, openIds(result.state)]).toEqual([[], [], []]);
    // Neighbours of a page of text are told as one.
    expect(result.state.unread.map(({ id }) => id)).toEqual(['l1-20', 'l51-70', ...BANDS]);
    expect(result.state.notices.pieces_unread).toBe(TEXT.length + 1 + BANDS.length);
  });

  it('resumes: pieces of both kinds that fail at their smallest end unread', async () => {
    const { document, state } = await bothOpen();
    // One try more for the pieces that are open, and none is cut any smaller.
    const [line, band] = [state.open[0], state.openPictures?.at(-1)];
    const stubborn = [line?.piece.id, band?.piece.id];
    pictureWorld(document, (name) => (stubborn.includes(name) ? FAILED() : undefined));
    const limits = { smallestLines: 10, triesAtSmallest: 2 };
    const result = await readPictures(document, sourceOf(document), state, { limits });
    expect(result.ended).toBe('done');
    expect(openIds(result.state)).toEqual([]);
    expect(result.state.unread.map(({ id }) => id)).toEqual(stubborn);
    expect(result.state.notices.pieces_unread).toBe(2);
  });
});

describe('what is kept between runs', () => {
  it('resumes: the state of 50 pages with every band halved twice stays within its limit', async () => {
    const quarters = (page: number): BandPiece[] =>
      bandStrips(1_902).flatMap((strip) => {
        let pieces = [bandPiece(page, 270, strip, 1_902)];
        for (let time = 0; time < 2; time++) {
          pieces = pieces.flatMap((piece) => halveBand(piece, 1_902) ?? [piece]);
        }
        return pieces;
      });
    const pages = Array.from({ length: LIMITS.pagesPerDocument }, (_, i) => i + 451);
    const pictures: Record<number, PicturePage> = Object.fromEntries(
      pages.map((page) => [
        page,
        {
          ...{ rows: 400, draws: 2, lookTries: 1, layout: 'table', looked: true },
          ...{ width: 1_344, height: 1_902, planned: true },
        },
      ]),
    );
    const name = 'n'.repeat(LIMITS.nameChars);
    const columns = Array.from({ length: LIMITS.columnsPerTable }, (_, c) =>
      `${c}${name}`.slice(0, 80),
    );
    const pieces = pages.flatMap(quarters);
    // Two of three bands: 896 rows give four strips, the short last one has no halves.
    expect(pieces).toHaveLength(50 * 9);
    const state: ExtractState = {
      ...openedState({ tables: [1, 2].map((n) => ({ id: `t${n}`, name, columns })) }),
      turns: Object.fromEntries(pages.map((page) => [page, 270 as const])),
      openPictures: pieces.map((piece) => ({ piece, tries: 1 })),
      pagesCounted: pages,
      pictures,
    };
    const open = Buffer.byteLength(JSON.stringify(state));
    // All of them answered, or all of them unread.
    const done = { ...state, openPictures: [], done: pieces.map(({ id }) => id) };
    const unread = { ...state, openPictures: [], unread: pieces };
    const sizes = [open, ...[done, unread].map((one) => Buffer.byteLength(JSON.stringify(one)))];
    console.info(`state of 50 pages, every band halved twice: ${sizes.join(', ')} bytes`);
    expect(Math.max(...sizes)).toBeLessThan(LIMITS.stateBytes / 2);
    // Both lists full, which no document has: the most text there is, in its smallest pieces, too.
    const text = Array.from(
      { length: 4 * Math.ceil(LIMITS.charsPerDocument / LIMITS.pieceChars) },
      (_, i) => {
        const [from, to] = [90_000 + i * 5, 90_004 + i * 5];
        return {
          piece: { id: `l${from}-${to}`, page: 499, kind: 'lines', from, to },
          tries: 1,
        } as const;
      },
    );
    const both = Buffer.byteLength(JSON.stringify({ ...state, open: text }));
    console.info(`with ${text.length} pieces of text open beside them: ${both} bytes`);
    expect(both).toBeGreaterThan(open + 520 * 50);
    expect(both).toBeLessThan(LIMITS.stateBytes);
  });

  it('resumes: the state a reading makes has the parts counted above and nothing of a picture', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    pictureWorld(document, (name) => {
      if (/^b1-0-(0|203|406|609)-/.test(name)) {
        if (!/^b1-0-0-(896|490)$|^b1-0-406-896$/.test(name)) throw new Error('away');
        return FAILED();
      }
      return name.startsWith('look') ? undefined : turnOf({ tables: [] });
    });
    const { state } = await readPictures(document, sourceOf(document));
    expect(openIds(state)).toEqual([
      ...['b1-0-0-287', 'b1-0-203-490', 'b1-0-406-693', 'b1-0-609-896'],
    ]);
    expect(Object.keys(state.pictures?.[1] ?? {}).sort()).toEqual([
      ...['draws', 'height', 'layout', 'lookTries', 'looked', 'planned', 'rows', 'width'],
    ]);
    // Plain JSON: nothing gets lost or changed on its way.
    expect(throughJson(state)).toEqual(state);
    expect(JSON.stringify(state).length).toBeLessThan(2_500);
  });
});
