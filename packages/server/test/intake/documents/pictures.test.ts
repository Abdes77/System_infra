// The reading of picture pages beside text (TIMPU3S04, Q40.451, Q40.452 and Q40.454): the look, the
// bands, business cards, mixed documents, when a page is drawn, what it costs, and that no picture
// and no word of an error gets out. The source and the model are made up (picture-support.ts).
import { getEventListeners } from 'node:events';
import type { Band } from '@erp/intake-docs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES, pictureTokens } from '../../../src/adapters/model-files.ts';
import { openingSchema } from '../../../src/intake/documents/answer.ts';
import { marksOf, placesOf } from '../../../src/intake/documents/bundle.ts';
import { requestTokens } from '../../../src/intake/documents/estimate.ts';
import {
  buildPictureOpening,
  buildPicturePiece,
  pictureSchema,
} from '../../../src/intake/documents/picture-request.ts';
import {
  bandPiece,
  bandStrips,
  type DrawnPieces,
  NoPictureError,
} from '../../../src/intake/documents/pictures.ts';
import {
  clear,
  dishNames,
  freshState,
  OPENING,
  type Options,
  openedState,
  START,
  sumOf,
  tenantState,
  turnOf,
  usedThisMonth,
} from './extract-support.ts';
import {
  dishesIn,
  documentOf,
  drawings,
  FAILED,
  foundTable,
  type Instead,
  jpegOf,
  type MadeUp,
  nameOf,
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
const whole = (page: number, turn = 0) => ({ page, kind: 'whole', turn });
const failing =
  (...ids: string[]): Instead =>
  (name) =>
    ids.includes(name) ? FAILED() : undefined;

/** One run over the document with a made-up source and model. */
async function run(
  document: MadeUp,
  {
    model,
    state,
    source: how,
    ...options
  }: Options & {
    model?: Instead;
    state?: Parameters<typeof readPictures>[2];
    source?: SourceOptions;
  } = {},
) {
  const made = pictureWorld(document, model);
  const source = sourceOf(document, how);
  const result = await readPictures(document, source, state, options);
  return { made, source, result, names: made.names(), drawn: drawings(source) };
}

describe('the look at a page', () => {
  it.each([0, 90, 180, 270] as const)(
    'looks: a page that stands upright after %s degrees is read at that turn',
    async (turn) => {
      const document = documentOf(scan(1, 1, { turn, count: 20 }));
      const { result, names, drawn } = await run(document);
      expect(result).toMatchObject({ ended: 'done', unread: [] });
      expect(dishesIn(result)).toEqual([dishNames(1, 20)]);
      expect(result.state.turns).toEqual({ 1: turn });
      expect(names[0]).toBe('look 1');
      expect(names.slice(1).every((name) => name.startsWith(`b1-${turn}-`))).toBe(true);
      // Drawn anew at its turn; the look itself is always of the page as it lies.
      expect(drawn).toEqual(['1 whole', turn === 0 ? '1 bands' : `1 bands at ${turn}`]);
      // The first dish stands at the edge that is the top once the page is turned.
      const box = placesOf(result.state, result.rows, [])[0]?.[0]?.[0]?.box;
      if (!box) throw new Error('test: no place');
      const top = { 0: box.y0, 90: box.x0, 180: 1 - box.y1, 270: 1 - box.x1 }[turn];
      expect(top).toBeGreaterThan(0);
      expect(top).toBeLessThan(0.05);
    },
  );

  it('looks: a first page without entries ends a picture document, and the later ones are unread', async () => {
    const document = documentOf(scan(1, 1, { layout: 'none' }), scan(2, 1), scan(3, 31));
    const { result, names, source } = await run(document);
    expect(result).toMatchObject({ ended: 'done', rows: [], unread: [whole(2), whole(3)] });
    expect(result.state.notices).toEqual({ pieces_unread: 2 });
    expect(names).toEqual(['look 1']);
    expect(source.drawn).toHaveLength(1);
    // Nothing more in a further run.
    const again = await run(document, { state: result.state });
    expect(again.result.state).toEqual(result.state);
    expect(again.source.drawn).toEqual([]);
  });

  it('looks: a page without entries ends no document while an earlier one waits for its drawing', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31, { layout: 'none' }), scan(3, 31));
    const first = await run(document, {
      source: {
        change: (drawn, { page }) => {
          if (page === 1) throw new NoPictureError('again');
          return drawn;
        },
      },
    });
    expect(first.names.slice(0, 2)).toEqual(['look 2', 'look 3']);
    expect(first.result).toMatchObject({ ended: 'more', unread: [] });
    const second = await run(document, { state: throughJson(first.result.state) });
    expect(second.result).toMatchObject({ ended: 'done', unread: [] });
    const rows = [...first.result.rows, ...second.result.rows];
    expect(dishesIn({ state: second.result.state, rows })).toEqual([dishNames(1, 60)]);
  });

  it('looks: a page without entries in a mixed document: the next picture page is looked at', async () => {
    const document = documentOf(textPage(1, 1), scan(2, 1, { layout: 'none' }), scan(3, 21));
    const { result, names } = await run(document);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(names.slice(0, 3)).toEqual(['opening', 'look 2', 'look 3']);
    expect(dishesIn(result)).toEqual([dishNames(1, 50)]);
  });

  it('looks: a later page turned the other way gives nothing, has its own look and is read', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31, { turn: 180 }), scan(3, 61));
    const { result, names, drawn } = await run(document);
    expect(dishesIn(result)).toEqual([dishNames(1, 90)]);
    expect(result).toMatchObject({ ended: 'done', unread: [], state: { turns: { 2: 180, 3: 0 } } });
    expect(names.filter((name) => name.startsWith('look'))).toEqual(['look 1', 'look 2']);
    expect(drawn.filter((one) => one.startsWith('2'))).toEqual([
      '2 bands',
      '2 whole',
      '2 bands at 180',
    ]);
  });

  it('looks: a later page without entries has its own look and is done, not unread', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31, { layout: 'none' }));
    const { result, names } = await run(document);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(result.state.notices).toEqual({ column_named_by_ai: 2 });
    expect(names.at(-1)).toBe('look 2');
    expect(result.state.pictures?.[2]).toMatchObject({ looked: true, layout: 'none', rows: 0 });
  });

  it('looks: a page that gives nothing though it lies right is looked at once, not for ever', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    const model: Instead = (name) => (name.startsWith('b2') ? turnOf({ tables: [] }) : undefined);
    const { result, names } = await run(document, { model });
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(names.filter((name) => name.includes('2') && name.startsWith('look'))).toHaveLength(1);
    expect(names.filter((name) => name.startsWith('b2'))).toHaveLength(3);
    // Turned, its pieces are asked once more, and no third time.
    const turned: Instead = (name) => {
      if (name.startsWith('b2')) return turnOf({ tables: [] });
      return name === 'look 2' ? turnOf({ ...OPENING, turn: 90 }) : undefined;
    };
    const other = await run(document, { model: turned });
    expect(other.result.ended).toBe('done');
    expect(other.names.filter((name) => name === 'look 2')).toHaveLength(1);
    expect(other.names.filter((name) => name.startsWith('b2-90'))).toHaveLength(2);
  });

  it('looks: a look that fails is tried once more with the same picture', async () => {
    const model: Instead = (_, __, index) => (index === 0 ? FAILED() : undefined);
    const { result, names, drawn, made } = await run(documentOf(scan(1, 1)), { model });
    expect(names).toEqual(['look 1', 'look 1', ...BANDS]);
    expect(drawn).toEqual(['1 whole', '1 bands']);
    expect(made.asked[1]?.input.messages).toEqual(made.asked[0]?.input.messages);
    expect(result.state.pictures?.[1]?.lookTries).toBe(1);
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
  });

  it('looks: a look that fails twice leaves the page unread, and the next one has its turn', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    const { result, names } = await run(document, { model: failing('look 1') });
    expect(names.slice(0, 3)).toEqual(['look 1', 'look 1', 'look 2']);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(1)] });
    expect(result.state.notices).toMatchObject({ pieces_unread: 1 });
    expect(dishesIn(result)).toEqual([dishNames(31, 60)]);
  });

  it('looks: the own look of a later page that fails twice leaves the page unread', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31, { turn: 90 }));
    const { result, names } = await run(document, { model: failing('look 2') });
    expect(names.slice(-2)).toEqual(['look 2', 'look 2']);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(2)] });
  });

  it('looks: of a tall page the look shows its first band', async () => {
    const document = documentOf(scan(1, 1, { width: 400, height: 1_200, count: 40 }));
    const { result, names, source, made } = await run(document);
    expect(source.drawn[0]?.cut).toEqual({ strips: [{ from: 0, share: 896 / 4_032 }] });
    expect(source.drawn).toHaveLength(2);
    expect(made.asked[0]?.user).toContain('1344 pixels wide and 896 pixels high');
    expect(names[0]).toBe('look 1');
    expect(dishesIn(result)).toEqual([dishNames(1, 40)]);
  });

  it('looks: after a card page a price list whose whole picture fails has its own look, then its bands', async () => {
    const document = documentOf(scan(1, 1, { layout: 'cards', count: 8 }), scan(2, 9));
    const { result, names, drawn } = await run(document, { model: failing('w2-0') });
    expect(names).toEqual([
      ...['look 1', 'w1-0', 'w2-0', 'w2-0', 'look 2'],
      ...['b2-0-0-896', 'b2-0-812-1708', 'b2-0-1624-1902'],
    ]);
    // Its look has the picture that is at hand.
    expect(drawn).toEqual(['1 whole', '2 whole', '2 bands']);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(result.state.notices).toEqual({ column_named_by_ai: 2 });
    expect(dishesIn(result)).toEqual([dishNames(1, 38)]);
  });

  it('looks: the whole picture of a card page that fails and is of cards stays unread', async () => {
    const cards = { layout: 'cards', count: 8 } as const;
    const document = documentOf(scan(1, 1, cards), scan(2, 9, cards));
    const { result, names } = await run(document, { model: failing('w2-0') });
    expect(names.slice(2)).toEqual(['w2-0', 'w2-0', 'look 2']);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(2)] });
    expect(result.state.notices).toEqual({ column_named_by_ai: 2, pieces_unread: 1 });
  });

  it('looks: a whole picture that failed lay wrong: it is asked at its turn', async () => {
    const cards = { layout: 'cards', count: 8 } as const;
    const document = documentOf(scan(1, 1, cards), scan(2, 9, { ...cards, turn: 270 }));
    const { result, names, drawn } = await run(document, { model: failing('w2-0') });
    expect(names.slice(2)).toEqual(['w2-0', 'w2-0', 'look 2', 'w2-270']);
    expect(drawn).toEqual(['1 whole', '2 whole', '2 whole at 270']);
    expect(dishesIn(result)).toEqual([dishNames(1, 16)]);
    expect(result.unread).toEqual([]);
  });

  it('looks: a look goes alone, with the known and the found tables, and nothing of the text', async () => {
    const document = documentOf(textPage(1, 1), scan(2, 21), textPage(3, 51));
    const fees = { name: 'x', columns: ['Fee', 'Unit'], rows: [] };
    const tables = [{ ...foundTable(3, 90), table: fees, places: [] }];
    const beside: number[] = [];
    let now = 0;
    const model: Instead = async (name) => {
      now += 1;
      await new Promise((resolve) => setImmediate(resolve));
      if (name === 'look 2') beside.push(now);
      now -= 1;
      return undefined;
    };
    const { made } = await run(document, { tables, model });
    expect(beside).toEqual([1]);
    const look = made.asked[1];
    expect(look?.user.split('\n')[1]).toBe(
      '[{"columns":["Dish","Price"]},{"columns":["Fee","Unit"]}]',
    );
    expect(look?.user).not.toContain('Dish 1');
    expect(look?.input.output).toBe(openingSchema);
  });
});

describe('the bands of a page', () => {
  it('bands: four turns side by side at most, page after page, from top to bottom', async () => {
    let [now, most] = [0, 0];
    const { result, names } = await run(documentOf(scan(1, 1), scan(2, 31)), {
      model: async () => {
        now += 1;
        most = Math.max(most, now);
        await new Promise((resolve) => setImmediate(resolve));
        now -= 1;
        return undefined;
      },
    });
    expect(most).toBe(4);
    expect(names).toEqual([
      ...['look 1', ...BANDS],
      ...['b2-0-0-896', 'b2-0-812-1708', 'b2-0-1624-1902'],
    ]);
    expect(dishesIn(result)).toEqual([dishNames(1, 60)]);
    expect(result.state.done).toEqual(names.slice(1));
  });

  it('bands: a turn has one message with its text and one picture, the schema and no tool', async () => {
    const { made } = await run(documentOf(scan(1, 1)));
    for (const [at, output] of [openingSchema, pictureSchema].entries()) {
      const { input, user } = made.asked[at] as (typeof made.asked)[number];
      expect(input).toMatchObject({
        ...{ task: 'intake.extract', route: 'default', tools: {}, maxRetries: 0 },
        ...{ maxOutputTokens: 4_000, timeoutMs: 15_000 },
      });
      expect(input.output).toBe(output);
      expect(input.messages).toHaveLength(1);
      const [message] = input.messages;
      if (message?.role !== 'user') throw new Error('test: no message of a user');
      expect(message.files).toHaveLength(1);
      expect(message.files?.[0]).toMatchObject({ mediaType: 'image/jpeg' });
      expect(user).toMatch(at === 0 ? / high\.$/ : /The page goes on below its bottom edge\.$/);
    }
  });

  it('bands: a row that two bands show is there once, each cell marked as from a picture', async () => {
    const { result } = await run(documentOf(scan(1, 1, { count: 60 })));
    expect(result.rows.length).toBeGreaterThan(60);
    expect(dishesIn(result)).toEqual([dishNames(1, 60)]);
    expect(new Set(marksOf(result.state, result.rows, []).flat(2))).toEqual(new Set(['picture']));
    expect(result.state.pictures?.[1]?.rows).toBe(result.rows.length);
    expect(result.state.rows).toBe(result.rows.length);
  });

  it('bands: one that fails is halved, its halves are new strips, and no row is lost', async () => {
    const { result, names, drawn } = await run(documentOf(scan(1, 1)), {
      model: failing('b1-0-812-1708'),
    });
    expect(names.slice(1)).toEqual([...BANDS, 'b1-0-812-1302', 'b1-0-1218-1708']);
    expect(drawn).toEqual(['1 whole', '1 bands', '1 812-1302 1218-1708']);
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
  });

  it('bands: halved twice, asked once more at its smallest, then unread', async () => {
    const isTop = (name: string): boolean => name.startsWith('b1-0-0-');
    const { result, names, drawn } = await run(documentOf(scan(1, 1)), {
      model: (name) => (isTop(name) ? FAILED() : undefined),
    });
    expect(names.filter(isTop)).toEqual(['b1-0-0-896', 'b1-0-0-490', 'b1-0-0-287', 'b1-0-0-287']);
    // Its second try has the picture of the first.
    expect(drawn.slice(2)).toEqual(['1 0-490 406-896', '1 0-287 203-490']);
    expect(result.ended).toBe('done');
    expect(result.unread).toHaveLength(1);
    expect(result.unread[0]).toMatchObject({ page: 1, kind: 'band', turn: 0, y0: 0 });
    expect(result.unread[0]).not.toHaveProperty('id');
    expect(result.state.notices).toEqual({ column_named_by_ai: 2, pieces_unread: 1 });
    // Without rows of the first strip only.
    expect(dishesIn(result)).toEqual([dishNames(4, 30)]);
  });

  it('bands: a band that is right when asked once more is read', async () => {
    let asked = 0;
    const { result } = await run(documentOf(scan(1, 1)), {
      model: (name) => (name === 'b1-0-1624-1902' && ++asked === 1 ? FAILED() : undefined),
    });
    expect(asked).toBe(2);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
  });

  it('bands: with another size of band the strips of that size are asked for', async () => {
    const { result, names, source } = await run(documentOf(scan(1, 1)), {
      limits: { bandRows: 600 },
    });
    expect(names.slice(1)).toEqual([
      ...['b1-0-0-600', 'b1-0-516-1116', 'b1-0-1032-1632', 'b1-0-1548-1902'],
    ]);
    expect(source.drawn[1]?.cut).toEqual({ strips: bandStrips(1_902, { bandRows: 600 }) });
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
  });

  it('bands: more strips than one drawing gives are drawn in two', async () => {
    const limits = { bandRows: 300, stripsPerDraw: 5 };
    const { result, source } = await run(documentOf(scan(1, 1)), { limits });
    const asked = source.drawn.map(({ cut }) =>
      typeof cut === 'string' ? cut : cut.strips.length,
    );
    expect(asked).toEqual(['whole', 5, 4]);
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
    expect(result.state.done).toHaveLength(9);
  });

  it('bands: past the most rows of a document a band is given whole or not at all', async () => {
    const { result } = await run(documentOf(scan(1, 1), scan(2, 31)), {
      limits: { rowsPerDocument: 20 },
    });
    expect(result.ended).toBe('limit');
    expect(result.rows.length).toBeLessThanOrEqual(20);
    expect(openIds(result.state)).toEqual([]);
    // Page 2 was drawn for the first wave.
    expect(result.unread.map(({ page }) => page)).toEqual([1, 1, 2, 2, 2]);
    expect(result.state.notices).toMatchObject({ pieces_unread: 5 });
  });

  it('bands: past the most turns of a document what is left is unread', async () => {
    const { result, names } = await run(documentOf(scan(1, 1), scan(2, 31)), {
      limits: { turnsPerDocument: 3 },
    });
    expect(names).toHaveLength(3);
    expect(result).toMatchObject({ ended: 'limit', state: { turnsUsed: 3 } });
    expect(openIds(result.state)).toEqual([]);
    expect(result.unread).toEqual([expect.objectContaining({ page: 1, kind: 'band' }), whole(2)]);
  });
});

describe('business cards', () => {
  const cards = { layout: 'cards', count: 8 } as const;

  it('cards: they are read from the whole picture, that of the look, and later pages too', async () => {
    const { result, names, drawn } = await run(documentOf(scan(1, 1, cards), scan(2, 9, cards)));
    expect(names).toEqual(['look 1', 'w1-0', 'w2-0']);
    expect(drawn).toEqual(['1 whole', '2 whole']);
    expect(dishesIn(result)).toEqual([dishNames(1, 16)]);
    expect(result).toMatchObject({ ended: 'done', unread: [], state: { done: ['w1-0', 'w2-0'] } });
  });

  it('cards: of the page that was looked at a whole picture that fails twice is unread', async () => {
    const { result, names } = await run(documentOf(scan(1, 1, cards)), { model: failing('w1-0') });
    expect(names).toEqual(['look 1', 'w1-0', 'w1-0']);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(1)], state: { open: [] } });
  });

  it('cards: a tall page of cards is read in bands', async () => {
    const tall = scan(1, 1, { ...cards, width: 400, height: 1_200 });
    const { result, names } = await run(documentOf(tall));
    expect(names.slice(0, 2)).toEqual(['look 1', 'b1-0-0-896']);
    expect(names).toHaveLength(6);
    expect(dishesIn(result)).toEqual([dishNames(1, 8)]);
  });

  it('cards: a page without a card has its own look with the same picture', async () => {
    const none = scan(2, 9, { layout: 'none' });
    const { result, names, drawn } = await run(documentOf(scan(1, 1, cards), none));
    expect(names).toEqual(['look 1', 'w1-0', 'w2-0', 'look 2']);
    expect(drawn).toEqual(['1 whole', '2 whole']);
    expect(result).toMatchObject({ ended: 'done', unread: [] });
  });
});

describe('text and pictures in one document', () => {
  it('mixed: opening, look, then text and pictures by page, their rows in that order', async () => {
    const document = documentOf(textPage(1, 1, 40), scan(2, 41), textPage(3, 71));
    const { result, names } = await run(document);
    expect(names).toEqual([
      ...['opening', 'look 2', 'l1-20', 'l21-40'],
      ...['b2-0-0-896', 'b2-0-812-1708', 'b2-0-1624-1902', 'l71-90'],
    ]);
    expect(result).toMatchObject({ ended: 'done', unread: [], usage: { requests: 3 } });
    // One table goes on from the text to the picture and back.
    expect(dishesIn(result)).toEqual([dishNames(1, 90)]);
    expect(marksOf(result.state, result.rows, [])[0]?.map(([mark]) => mark)).toEqual([
      ...Array.from({ length: 40 }, () => 'text'),
      ...Array.from({ length: 30 }, () => 'picture'),
      ...Array.from({ length: 20 }, () => 'text'),
    ]);
  });

  it('mixed: a table found by code that goes on in a picture is one table', async () => {
    const document = documentOf(textPage(1, 1, 0), scan(2, 2));
    const tables = [foundTable(1, 1)];
    const { result, names } = await run(document, { tables });
    expect(names[0]).toBe('look 2');
    expect(result.ended).toBe('done');
    expect(dishesIn(result, tables)).toEqual([dishNames(1, 31)]);
  });

  it('mixed: with the setting text no picture is drawn, and its page is told once', async () => {
    const document = documentOf(textPage(1, 1), scan(2, 21), scan(3, 51));
    const first = await run(document, { setting: 'text' });
    expect(first.result).toMatchObject({ ended: 'done', unread: [whole(2), whole(3)] });
    expect(first.result.state.notices).toMatchObject({ pictures_not_sent: 2 });
    expect(first.source.drawn).toEqual([]);
    expect(first.names).toEqual(['opening', 'l1-20']);
    const again = await run(document, { setting: 'text', state: first.result.state });
    expect(again.result.state).toEqual(first.result.state);
  });

  it('mixed: without pictures the same requests, state and result as of the text alone', async () => {
    const text = [textPage(1, 1), textPage(3, 51)] as const;
    const document = documentOf(text[0], scan(2, 21), text[1]);
    const mixed = await run(document, { pictures: undefined });
    const alone = await run(documentOf(...text), { pictures: undefined });
    expect(mixed.result).toEqual(alone.result);
    // Nor has the state a field that it had not before.
    expect(Object.keys(mixed.result.state)).toEqual(Object.keys(freshState()));
    expect(mixed.made.asked.map(({ user }) => user)).toEqual(
      alone.made.asked.map(({ user }) => user),
    );
    expect(mixed.source.drawn).toEqual([]);
    // And with them a document of text alone has the same state too.
    expect((await run(documentOf(...text))).result.state).toEqual(alone.result.state);
  });

  it('mixed: an opening of the text that fails twice gives up the text only', async () => {
    const document = documentOf(textPage(1, 1), scan(2, 21));
    const { result, names } = await run(document, { model: failing('opening') });
    expect(names.slice(0, 3)).toEqual(['opening', 'opening', 'look 2']);
    expect(result).toMatchObject({ ended: 'done' });
    expect(result.unread).toEqual([{ page: 1, kind: 'lines', from: 1, to: 20 }]);
    expect(dishesIn(result)).toEqual([dishNames(21, 50)]);
  });

  it('mixed: pages past the most of a document are told, pictures and text', async () => {
    const document = documentOf(scan(1, 1), textPage(2, 31), scan(3, 51), textPage(4, 81));
    const { result, source } = await run(document, { limits: { pagesPerDocument: 2 } });
    expect(result.ended).toBe('done');
    expect(result.state.notices).toMatchObject({ pages_over_limit: 2 });
    expect(result.unread).toEqual([{ page: 4, kind: 'lines', from: 81, to: 100 }, whole(3)]);
    expect(source.drawn.every(({ page }) => page === 1)).toBe(true);
    expect(dishesIn(result)).toEqual([dishNames(1, 50)]);
  });

  it('mixed: a page that no width fits is unread, once, and the others are read', async () => {
    const document = documentOf(
      textPage(1, 1),
      scan(2, 21, { width: 10, height: 9_000 }),
      scan(3, 21),
    );
    const { result, source } = await run(document);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(2)] });
    expect(result.state.notices).toMatchObject({ pieces_unread: 1 });
    expect(source.drawn.every(({ page }) => page === 3)).toBe(true);
    const again = await run(document, { state: result.state });
    expect(again.result).toMatchObject({ state: result.state, rows: [], usage: { turns: 0 } });
  });

  it('mixed: when no page can be drawn in this run the text is read, and the run ends more', async () => {
    const document = documentOf(scan(1, 1), textPage(2, 31));
    const source: SourceOptions = {
      change: () => {
        throw new NoPictureError('again');
      },
    };
    const { result, names } = await run(document, { source });
    expect(names).toEqual(['opening', 'l31-50']);
    expect(result).toMatchObject({ ended: 'more', unread: [] });
    const next = await run(document, { state: throughJson(result.state) });
    expect(next.result.ended).toBe('done');
    expect(
      dishesIn({ state: next.result.state, rows: [...result.rows, ...next.result.rows] }),
    ).toEqual([dishNames(1, 50)]);
  });
});

describe('when a page is drawn', () => {
  const again = (): never => {
    throw new NoPictureError('again');
  };
  const never = (): never => {
    throw new NoPictureError('never');
  };
  /** Only the drawings of this page go wrong. */
  const ofPage =
    (page: number, wrong: (drawn: DrawnPieces) => DrawnPieces): SourceOptions['change'] =>
    (drawn, input) =>
      input.page === page ? wrong(drawn) : drawn;

  it('draws: look, bands and new strips are three draws', async () => {
    const { source, result } = await run(documentOf(scan(1, 1)), { model: failing(...BANDS) });
    expect(source.drawn.map(({ cut }) => (typeof cut === 'string' ? cut : 'strips'))).toEqual([
      ...['whole', 'bands', 'strips'],
    ]);
    // The last band has no halves: it was asked twice, with the one picture.
    expect(source.drawn[2]?.cut).toEqual({ strips: Array(4).fill(expect.any(Object)) });
    expect(result.unread).toHaveLength(1);
  });

  it('draws: at most one for a page, turn and cut in a run', async () => {
    const cards = { layout: 'cards', count: 8 } as const;
    const document = documentOf(
      ...[scan(1, 1, cards), scan(2, 9), scan(3, 39, { turn: 180 }), scan(4, 69, cards)],
    );
    let index = 0;
    const { source } = await run(document, {
      model: () => (index++ % 3 === 1 ? FAILED() : undefined),
    });
    const asked = source.drawn.map((input) => JSON.stringify({ ...input, signal: undefined }));
    expect(new Set(asked).size).toBe(asked.length);
    expect(asked.length).toBeGreaterThan(5);
  });

  it('draws: a later run asks for just the strips still open, and none for a page that is read', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    const away: Instead = (name) => {
      if (name === 'b1-0-812-1708') throw new Error('away');
      return name === 'b1-0-1624-1902' ? FAILED() : undefined;
    };
    const first = await run(document, { model: away });
    expect(first.result.ended).toBe('away');
    const second = await run(document, { state: throughJson(first.result.state) });
    expect(second.drawn[0]).toBe('1 812-1708 1624-1902');
    expect(second.names).not.toContain('b1-0-0-896');
    expect(second.result.ended).toBe('done');
    const rows = [...first.result.rows, ...second.result.rows];
    expect(dishesIn({ state: second.result.state, rows })).toEqual([dishNames(1, 60)]);
  });

  it('draws: the first page needs the 10 s of a turn, a further one also the 5 s of a drawing', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), scan(3, 61));
    const state = (await run(documentOf(scan(1, 1)))).result.state;
    const drawnWith = async (left: number) =>
      (await run(document, { state, deadline: START + left })).drawn;
    expect(await drawnWith(9_999)).toEqual([]);
    expect(await drawnWith(10_000)).toEqual(['2 bands']);
    expect(await drawnWith(14_999)).toEqual(['2 bands']);
    expect(await drawnWith(15_000)).toEqual(['2 bands', '3 bands']);
  });

  it('draws: no turn starts when a drawing left less than 10 s: the run ends more', async () => {
    const document = documentOf(scan(1, 1), textPage(2, 31));
    const made = pictureWorld(document);
    const source = sourceOf(document, {
      change: (drawn) => {
        made.clock.now += 3_000;
        return drawn;
      },
    });
    const deadline = START + 12_000;
    const result = await readPictures(document, source, openedState(), { deadline });
    expect([made.asked, source.drawn.length]).toEqual([[], 1]);
    expect(result).toMatchObject({ ended: 'more', state: { pictures: { 1: { draws: 1 } } } });
  });

  it('draws: three without a turn leave the page unread, and the others are read', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    let state = freshState();
    const endings: string[] = [];
    const drawn: string[][] = [];
    for (let at = 0; at < 4; at++) {
      const made = await run(document, { state, source: { change: ofPage(2, again) } });
      state = throughJson(made.result.state);
      endings.push(made.result.ended);
      drawn.push(made.drawn);
    }
    expect(endings).toEqual(['more', 'more', 'done', 'done']);
    expect(drawn).toEqual([['1 whole', '1 bands', '2 bands'], ['2 bands'], ['2 bands'], []]);
    expect(state.unread).toEqual([{ id: 'w2-0', ...whole(2) }]);
    expect(state.notices.pieces_unread).toBe(1);
  });

  it('draws: a turn that is sent sets the tries back to 0', async () => {
    const document = documentOf(scan(1, 1));
    // Every second drawing fails: two failures, never three without a turn between.
    let state = freshState();
    const draws: (number | undefined)[] = [];
    const steps: [SourceOptions['change'], Instead?][] = [
      [again],
      [again],
      [undefined, (name) => (name.startsWith('b') ? Promise.reject(new Error('away')) : undefined)],
      [again],
      [again],
      [undefined],
    ];
    for (const [change, model] of steps) {
      const made = await run(document, {
        state,
        ...(model && { model }),
        source: { ...(change && { change }) },
      });
      state = throughJson(made.result.state);
      draws.push(state.pictures?.[1]?.draws);
    }
    expect(draws).toEqual([1, 2, 0, 1, 2, 0]);
    expect(state.unread).toEqual([]);
    expect(state.pictures?.[1]?.rows).toBeGreaterThan(29);
  });

  it('draws: a page that never has a picture is given up at once', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), textPage(3, 61));
    const { result, drawn } = await run(document, { source: { change: ofPage(1, never) } });
    expect(result).toMatchObject({ ended: 'done', unread: [whole(1)] });
    expect(drawn).toEqual(['1 whole', '2 whole', '2 bands']);
    expect(dishesIn(result)).toEqual([dishNames(31, 80)]);
  });

  it('draws: nothing before what forbids a run was looked at', async () => {
    const document = documentOf(scan(1, 1));
    const state = freshState();
    const source = sourceOf(document);
    const made = pictureWorld(document);
    const refused: [string, () => Options][] = [
      ['setting_none', () => ({ setting: 'none' })],
      ['more', () => ({ deadline: START + 9_999 })],
      ['more', () => ({ signal: AbortSignal.abort() })],
      ['route_changed', () => ({ route: 'eu' })],
      [
        'feature_off',
        () => {
          made.tenant = tenantState({ features: ['core', 'intake.ai'] });
          return {};
        },
      ],
      [
        'quota',
        () => {
          made.tenant = tenantState({ limits: { 'ai.tokens_month': 10, 'limits.enforce': 1 } });
          usedThisMonth(10);
          return {};
        },
      ],
    ];
    for (const [ended, options] of refused) {
      const result = await readPictures(document, source, state, options());
      expect(result).toMatchObject({ ended, state, usage: { turns: 0, requests: 0 } });
    }
    expect([source.drawn, made.asked]).toEqual([[], []]);
  });

  it('draws: one at a time, never two', async () => {
    const document = documentOf(
      ...[1, 2, 3, 4, 5].map((page) => scan(page, page * 30, { layout: 'cards', count: 8 })),
    );
    const { source, result } = await run(document, {
      source: {
        change: async (drawn) => {
          await new Promise((resolve) => setImmediate(resolve));
          return drawn;
        },
      },
    });
    expect(source.drawn).toHaveLength(5);
    expect(source.most).toBe(1);
    expect(result.ended).toBe('done');
  });

  it('draws: a source that does not end is left alone, and nothing is drawn beside it', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), textPage(3, 61));
    const { source, result, names } = await run(document, {
      limits: { drawMs: 20 },
      source: { change: () => new Promise(() => {}) },
    });
    expect(source.drawn).toHaveLength(1);
    expect(source.drawn[0]?.signal?.aborted).toBe(true);
    expect(names).toEqual(['opening', 'l61-80']);
    expect(result).toMatchObject({ ended: 'more', unread: [] });
  });

  it('draws: the signal of the run ends a drawing, and leaves no listener behind', async () => {
    const own = new AbortController();
    const { source, result, names } = await run(documentOf(scan(1, 1), textPage(2, 31)), {
      state: openedState(),
      signal: own.signal,
      source: {
        change: (drawn, _, index) => {
          if (index === 0) return drawn;
          setImmediate(() => own.abort());
          return new Promise(() => {});
        },
      },
    });
    expect(names).toEqual(['look 1']);
    expect(source.drawn.map(({ signal }) => signal?.aborted)).toEqual([false, true]);
    expect(result).toMatchObject({ ended: 'more', state: { pictures: { 1: { draws: 1 } } } });
    expect(getEventListeners(own.signal, 'abort')).toHaveLength(0);
  });

  it('draws: a page at its budget is not drawn, and want of money is no try', async () => {
    const document = documentOf(scan(1, 1));
    const poor = await run(document, { state: freshState(1) });
    expect([poor.result.ended, poor.drawn]).toEqual(['tokens', []]);
    // The day is used up: this is known only when the page is counted.
    let state = freshState();
    for (let at = 0; at < 5; at++) {
      const made = pictureWorld(document);
      made.tenant = tenantState({ limits: { aiRequests: 0 } });
      const result = await readPictures(document, sourceOf(document), state);
      expect(result).toMatchObject({ ended: 'daily', unread: [], usage: { turns: 0 } });
      expect(result.state.pictures?.[1]?.draws).toBe(0);
      state = throughJson(result.state);
    }
    expect((await run(document, { state })).result.ended).toBe('done');
  });

  // ---------- what is not what was asked for ----------

  const changed = (change: Partial<Band>) => (drawn: DrawnPieces) => ({
    ...drawn,
    pieces: drawn.pieces.map((piece, at) => (at === 0 ? { ...piece, ...change } : piece)),
  });
  const wrong: [string, (drawn: DrawnPieces) => DrawnPieces][] = [
    ['another page', (drawn) => ({ ...drawn, page: 2 })],
    ['another turn', (drawn) => ({ ...drawn, turn: 180 })],
    ['another height than in an earlier run', (drawn) => ({ ...drawn, height: drawn.height + 1 })],
    ['fewer pieces', (drawn) => ({ ...drawn, pieces: drawn.pieces.slice(1) })],
    ['more pieces', (drawn) => ({ ...drawn, pieces: [...drawn.pieces, drawn.pieces[0] as Band] })],
    ['another strip', changed({ toPage: () => ({ x0: 0, y0: 0.1, x1: 1, y1: 0.3 }) })],
    ['another size in the picture than it states', changed({ jpeg: jpegOf(1_344, 895) })],
    ['no answer', () => null as never],
  ];
  it.each(wrong)('draws: %s is not sent and is asked again in the next run', async (_, change) => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    const first = await run(document, {
      model: (name) => {
        if (name === 'b1-0-812-1708') throw new Error('away');
        return name === 'b1-0-0-896' ? undefined : FAILED();
      },
      state: {
        ...openedState(),
        turns: { 1: 0 },
        pictures: { 1: { rows: 0, draws: 0, lookTries: 0, looked: true, layout: 'table' } },
      },
    });
    const state = throughJson(first.result.state);
    expect(state.openPictures?.length).toBeGreaterThan(1);
    const second = await run(document, { state, source: { change: ofPage(1, change) } });
    // The other page is read, and this one is left as it was.
    expect(second.names.every((name) => name.includes('2-0'))).toBe(true);
    expect(second.names.length).toBeGreaterThan(2);
    expect(second.result).toMatchObject({ ended: 'more', unread: [] });
    const ofFirst = ({ openPictures }: typeof state) =>
      openPictures?.filter(({ piece }) => piece.page === 1);
    expect(ofFirst(second.result.state)).toEqual(ofFirst(state));
    expect(second.source.drawn.filter(({ page }) => page === 1)).toHaveLength(1);
    const third = await run(document, { state: throughJson(second.result.state) });
    expect(third.result).toMatchObject({ ended: 'done', unread: [] });
    const rows = [first, second, third].flatMap(({ result }) => result.rows);
    expect(dishesIn({ state: third.result.state, rows })).toEqual([dishNames(1, 60)]);
  });

  it('draws: a picture the adapter would refuse gives the page up, and the others are read', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), scan(3, 61));
    const large = new Uint8Array(MAX_FILE_BYTES + 1);
    large.set(jpegOf(1_344, 896));
    for (const jpeg of [new Uint8Array(), Uint8Array.of(1, 2, 3), large]) {
      const { result, drawn } = await run(document, {
        source: { change: ofPage(2, changed({ jpeg })) },
      });
      expect(result).toMatchObject({ ended: 'done', unread: [whole(2)] });
      expect(drawn.filter((one) => one.startsWith('2'))).toEqual(['2 bands']);
      expect(dishesIn(result)).toEqual([[...dishNames(1, 30), ...dishNames(61, 90)]]);
    }
  });
});

describe('what a picture costs', () => {
  const document = documentOf(scan(1, 1));
  const picture = (width: number, height: number): Band => ({
    ...{ id: '', page: 1, turn: 0, jpeg: jpegOf(width, height), width, height },
    toPage: (box) => box,
  });
  const lookCost =
    requestTokens(
      buildPictureOpening({ picture: picture(800, 1_132), tables: [], found: [] }),
      'look',
    ) +
    pictureTokens({ width: 800, height: 1_132 }) +
    4_000;

  it('money: the worst cost of a look is its text, its schema, its picture and 4,000 output', async () => {
    const state = (tokens: number) => ({ ...freshState(), budget: tokens });
    const under = await run(document, { state: state(lookCost - 1) });
    expect([under.result.ended, under.names]).toEqual(['tokens', []]);
    const enough = await run(document, { state: state(lookCost) });
    expect(enough.names[0]).toBe('look 1');
  });

  it('money: a wave has the bands whose worst cost together fits the budget', async () => {
    const { state } = await run(document, { limits: { turnsPerDocument: 1 } }).then(
      ({ result }) => result,
    );
    const { tables } = state;
    const strips = bandStrips(1_902);
    const costs = strips.map((strip) => {
      const height = Math.round(strip.share * 1_902);
      const piece = bandPiece(1, 0, strip, 1_902);
      const one = picture(1_344, height);
      const request = buildPicturePiece({ picture: one, piece, height: 1_902, tables });
      return requestTokens(request, 'picture') + pictureTokens(one) + 4_000;
    });
    const [first = 0, second = 0, third = 0] = costs;
    const looked = {
      ...openedState({ tables }),
      turns: { 1: 0 as const },
      pictures: {
        1: { rows: 0, draws: 0, lookTries: 0, looked: true as const, layout: 'table' as const },
      },
    };
    /** How many turns the first wave has with this budget. */
    const besideWith = async (budget: number): Promise<number> => {
      let [asked, first] = [0, 0];
      await run(document, {
        state: { ...looked, budget },
        model: async () => {
          asked += 1;
          await new Promise((resolve) => setImmediate(resolve));
          first ||= asked;
          return undefined;
        },
      });
      return first;
    };
    expect(await besideWith(first - 1)).toBe(0);
    expect(await besideWith(first)).toBe(1);
    expect(await besideWith(first + second - 1)).toBe(1);
    expect(await besideWith(first + second)).toBe(2);
    expect(await besideWith(first + second + third)).toBe(3);
  });

  it('money: one request of the day a page, whatever its looks, bands and halves', async () => {
    const { result, made } = await run(
      documentOf(scan(1, 1), scan(2, 31, { turn: 90, count: 20 })),
      {
        model: failing('b1-0-812-1708'),
      },
    );
    expect(made.asked.length).toBeGreaterThan(9);
    expect(made.daily).toHaveLength(2);
    expect(result.usage.requests).toBe(2);
    expect(sumOf(made.written, 'ai_requests')).toBe(2);
    expect(result.state.pagesCounted).toEqual([1, 2]);
  });

  it('money: with the day used up only pages already counted go on', async () => {
    const two = documentOf(scan(1, 1), scan(2, 31), textPage(3, 61));
    const made = pictureWorld(two);
    made.tenant = tenantState({ limits: { aiRequests: 1 } });
    const text = await readPictures(two, sourceOf(two), openedState());
    expect(text.ended).toBe('daily');
    expect(made.names()).toEqual(['look 1', ...BANDS]);
    expect(text.usage.requests).toBe(1);
  });

  it('money: the tokens of text and pictures are one sum, for the document and the month', async () => {
    const mixed = documentOf(textPage(1, 1), scan(2, 21));
    const { result, made } = await run(mixed);
    expect(result.usage).toMatchObject({ turns: 6, tokens: 6 * 150 });
    expect(result.state).toMatchObject({ turnsUsed: 6, tokens: 900 });
    expect(sumOf(made.written, 'ai_tokens')).toBe(900);
  });

  it('money: a turn about a picture that tells of no usage, or is cut, counts its worst', async () => {
    const silent = await run(document, {
      model: (_, asked) =>
        nameOf(asked) === 'look 1' ? turnOf(undefined, {}, 0, 0) : turnOf({ tables: [] }),
      limits: { turnsPerDocument: 1 },
    });
    expect(silent.result.usage).toMatchObject({ turns: 1, tokens: lookCost, output: 4_000 });
    const own = new AbortController();
    const cut = await run(document, {
      signal: own.signal,
      model: () => {
        setImmediate(() => own.abort());
        return new Promise(() => {});
      },
    });
    expect(cut.result).toMatchObject({ ended: 'more', usage: { turns: 1, tokens: lookCost } });
  });

  it('money: an outage while a picture is asked uses up neither turns nor budget', async () => {
    let state = freshState();
    for (let at = 0; at < 6; at++) {
      const { result } = await run(document, {
        state,
        model: () => Promise.reject(new Error('away')),
      });
      expect(result).toMatchObject({ ended: 'away', usage: { turns: 1, tokens: 0 } });
      state = throughJson(result.state);
    }
    expect(state).toMatchObject({ turnsUsed: 0, tokens: 0, unread: [], pagesCounted: [1] });
    expect((await run(document, { state })).result.ended).toBe('done');
  });
});

describe('what must not get out', () => {
  const WORDS = 'zanzibarmarker';
  const document = documentOf(scan(1, 1), scan(2, 31), textPage(3, 61));

  /** Everything a run leaves but its requests, as text. */
  async function leftBy(model: Instead | undefined, source: SourceOptions) {
    const logged: unknown[] = [];
    for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, name).mockImplementation((...args: unknown[]) => {
        logged.push(args.map((arg) => (arg instanceof Error ? `${arg.stack} ${arg.cause}` : arg)));
      });
    }
    const { result, made } = await run(document, { ...(model && { model }), source });
    const bytes = Buffer.from(WORDS);
    const text = JSON.stringify([result, logged, made.written], (_key, value: unknown) =>
      value instanceof Uint8Array ? Buffer.from(value).toString('latin1') : value,
    );
    expect(text).not.toContain(WORDS);
    expect(text).not.toContain(bytes.toString('base64').slice(0, 16));
    expect(text).not.toMatch(/jpeg|\\u00ff\\u00d8/i);
    return result;
  }

  it('leak: the bytes of a picture are in no log, state or result', async () => {
    const result = await leftBy(undefined, { words: WORDS });
    expect(result.ended).toBe('done');
    const sent = await run(document, { source: { words: WORDS } });
    const [message] = sent.made.asked[1]?.input.messages ?? [];
    const bytes = message?.role === 'user' ? message.files?.[0]?.bytes : undefined;
    expect(Buffer.from(bytes ?? []).toString('latin1')).toContain(WORDS);
  });

  it('leak: the words of an error of the source are neither kept nor logged', async () => {
    const errors: unknown[] = [
      new Error(WORDS, { cause: new Error(WORDS) }),
      WORDS,
      { message: WORDS },
      Object.assign(new NoPictureError('never'), { message: WORDS, cause: WORDS }),
      Object.assign(new NoPictureError('again'), { cause: WORDS }),
    ];
    for (const error of errors) {
      const result = await leftBy(undefined, { change: () => Promise.reject(error) });
      expect(dishesIn(result)).toEqual([dishNames(61, 80)]);
    }
    // Nor what a source answers beside the pieces.
    const more = await leftBy(undefined, {
      change: (drawn) => ({ ...drawn, words: WORDS }) as DrawnPieces,
      hidden: () => WORDS,
    });
    expect(more.hidden.pages.map(({ held }) => held)).toEqual(['unknown', 'unknown']);
  });

  it('leak: the words of an error of the model about a picture are neither kept nor logged', async () => {
    const result = await leftBy(
      (name) => (name.startsWith('look') ? Promise.reject(new Error(WORDS)) : undefined),
      { words: WORDS },
    );
    expect(result.ended).toBe('away');
  });

  it('leak: an answer of the model that cannot be used leaves nothing', async () => {
    const shape = { tables: [{ table: WORDS, columns: WORDS, rows: [] }] };
    await leftBy((name) => (name.startsWith('b') ? turnOf(shape) : undefined), {});
    const result = await leftBy(() => turnOf({ tables: WORDS, layout: WORDS, turn: 1 }), {});
    expect(result.rows).toEqual([]);
  });

  it('leak: a drawing that comes after the end of the wait is dropped', async () => {
    let late = (_: DrawnPieces): void => {};
    const { result } = await run(documentOf(scan(1, 1)), {
      limits: { drawMs: 10 },
      source: {
        change: (drawn) =>
          new Promise((resolve) => {
            late = () => resolve(drawn);
          }),
      },
    });
    const before = JSON.stringify(result);
    late({} as DrawnPieces);
    await new Promise((resolve) => setImmediate(resolve));
    expect(JSON.stringify(result)).toBe(before);
    expect(result).toMatchObject({ ended: 'more', rows: [], state: { open: [] } });
  });
});
