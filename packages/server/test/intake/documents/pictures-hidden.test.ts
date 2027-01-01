// The rule on hidden text for pictures (TIMPU3S04, R-HIDDEN): a picture of a page is sent only when
// its own drawing is stated to show no text that a person may not see. Everything else is held back,
// and the person is told in every run, also when that is every page.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HiddenState } from '../../../src/intake/documents/pictures.ts';
import type { DocLine, ExtractState } from '../../../src/intake/documents/types.ts';
import { heldBack } from '../../../src/intake/documents/visible.ts';
import { clear, dishNames, freshState, lineOf, START, tenantState } from './extract-support.ts';
import {
  bothOpen,
  dishesIn,
  documentOf,
  drawings,
  FAILED,
  foundTable,
  type MadeUp,
  MISSING,
  openIds,
  pictureWorld,
  readPictures,
  scan,
  sourceOf,
  textPage,
  throughJson,
} from './picture-support.ts';

afterEach(() => {
  clear();
  vi.restoreAllMocks();
});

const NO_USE = { turns: 0, requests: 0, input: 0, output: 0, tokens: 0 };
const whole = (page: number) => ({ page, kind: 'whole', turn: 0 });
const told = (page: number, held: 'some' | 'unknown') => ({
  ...{ page, lines: 0, characters: 0, unsure: 0 },
  held,
});
/** States `held` of the pages named, and `none` of the others. */
const holding =
  (pages: Record<number, HiddenState>) =>
  ({ page }: { page: number }): HiddenState =>
    pages[page] ?? 'none';

const SECRET = 'Zanzibar order';
const marked = (number: number, page: number): DocLine => ({
  ...lineOf(number, SECRET, page),
  maybeHidden: true,
});

describe('a picture whose drawing may show hidden text', () => {
  it('hidden: a picture page stated as none is asked and read', async () => {
    const document = documentOf(scan(1, 1));
    const made = pictureWorld(document);
    const source = sourceOf(document);
    const result = await readPictures(document, source);
    expect(result).toMatchObject({ ended: 'done', unread: [], hidden: { pages: [] } });
    expect(made.names()).toEqual(['look 1', 'b1-0-0-896', 'b1-0-812-1708', 'b1-0-1624-1902']);
    expect(dishesIn(result)).toEqual([dishNames(1, 30)]);
    expect(result.state.pictures?.[1]?.held).toBeUndefined();
  });

  it.each([
    ['some', 'some', 'some'],
    ['unknown', 'unknown', 'unknown'],
    ['no field at all', MISSING, 'unknown'],
    ['a word nobody agreed on', 'None', 'unknown'],
    ['null', null, 'unknown'],
    ['true', true, 'unknown'],
  ] as const)('hidden: %s at the look: no turn, and the page is told', async (_, stated, held) => {
    const document = documentOf(scan(1, 1));
    const made = pictureWorld(document);
    const source = sourceOf(document, { hidden: () => stated });
    const result = await readPictures(document, source);
    expect(result).toMatchObject({ ended: 'pictures_held', rows: [], usage: NO_USE });
    expect(result.unread).toEqual([whole(1)]);
    expect(result.hidden).toEqual({ pages: [told(1, held)] });
    expect(result.state.notices).toEqual({ pictures_held_back: 1 });
    expect([made.asked, made.daily, made.written]).toEqual([[], [], []]);
    expect(source.drawn).toHaveLength(1);
  });

  it('hidden: one function judges, and lets nothing but the word none go', () => {
    expect(heldBack('none')).toBeNull();
    expect(heldBack('some')).toBe('some');
    for (const other of ['unknown', undefined, null, '', 'NONE', ' none', 0, false, ['none'], {}]) {
      expect(heldBack(other)).toBe('unknown');
    }
  });

  it('hidden: held at the bands though the look said none: not one band is sent', async () => {
    const document = documentOf(scan(1, 1));
    const made = pictureWorld(document);
    const source = sourceOf(document, { hidden: ({ cut }) => (cut === 'whole' ? 'none' : 'some') });
    const result = await readPictures(document, source);
    expect(result).toMatchObject({ ended: 'done', rows: [], unread: [whole(1)] });
    expect(made.names()).toEqual(['look 1']);
    expect(drawings(source)).toEqual(['1 whole', '1 bands']);
    expect(result.hidden.pages).toEqual([told(1, 'some')]);
    expect(openIds(result.state)).toEqual([]);
  });

  it('hidden: held at the strips of a later run: its rows stay, the rest is not sent', async () => {
    const document = documentOf(scan(1, 1));
    const made = pictureWorld(document, (name) => {
      if (name !== 'b1-0-812-1708') return undefined;
      throw new Error('away');
    });
    const first = await readPictures(document, sourceOf(document));
    expect(first.ended).toBe('away');
    expect(first.rows.length).toBeGreaterThan(10);
    made.asked.length = 0;
    const source = sourceOf(document, { hidden: () => 'unknown' });
    const second = await readPictures(document, source, throughJson(first.state));
    expect(second).toMatchObject({ ended: 'done', rows: [], usage: NO_USE, unread: [whole(1)] });
    expect(drawings(source)).toEqual(['1 812-1708']);
    expect(made.asked).toEqual([]);
    expect(second.state.pictures?.[1]?.rows).toBe(first.rows.length);
    expect(second.hidden.pages).toEqual([told(1, 'unknown')]);
  });

  it('hidden: a picture drawn earlier in the run is not sent either once the page is held', async () => {
    const document = documentOf(scan(1, 1));
    // One turn at a time: the second and third band wait at hand while the first is halved.
    const made = pictureWorld(document, (name) => (name === 'b1-0-0-896' ? FAILED() : undefined));
    const source = sourceOf(document, {
      hidden: ({ cut }) => (typeof cut === 'string' ? 'none' : 'some'),
    });
    const result = await readPictures(document, source, freshState(), {
      limits: { sideBySide: 1 },
    });
    expect(made.names()).toEqual(['look 1', 'b1-0-0-896']);
    expect(drawings(source)).toEqual(['1 whole', '1 bands', '1 0-490 406-896']);
    expect(result).toMatchObject({ ended: 'done', rows: [], unread: [whole(1)] });
    expect(openIds(result.state)).toEqual([]);
  });

  it('hidden: a piece that was given up before is no entry beside the whole page', async () => {
    const document = documentOf(scan(1, 1));
    const last = 'b1-0-1624-1902';
    pictureWorld(document, (name) =>
      name === last || name === 'b1-0-0-896' ? FAILED() : undefined,
    );
    const source = sourceOf(document, {
      hidden: ({ cut }) => (typeof cut === 'string' ? 'none' : 'some'),
    });
    // The last band is at its smallest: unread after its second try, before a new strip is drawn.
    const result = await readPictures(document, source, freshState(), {
      limits: { triesAtSmallest: 1 },
    });
    expect(result.unread).toEqual([whole(1)]);
    expect(result.state.notices).toMatchObject({ pieces_unread: 1, pictures_held_back: 1 });
    expect(result.rows.length).toBeGreaterThan(0);
  });

  it('hidden: one of three pages held, the others are read', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31), scan(3, 61));
    const made = pictureWorld(document);
    const source = sourceOf(document, { hidden: holding({ 2: 'some' }) });
    const result = await readPictures(document, source);
    expect(result).toMatchObject({ ended: 'done', unread: [whole(2)] });
    expect(dishesIn(result)).toEqual([[...dishNames(1, 30), ...dishNames(61, 90)]]);
    expect(made.names().some((name) => /^(look |b)2/.test(name))).toBe(false);
    expect(result.usage.requests).toBe(2);
    expect(result.hidden.pages).toEqual([told(2, 'some')]);
  });

  it('hidden: the first page held: the next one is looked at in its place', async () => {
    const document = documentOf(scan(1, 1), scan(2, 31));
    const made = pictureWorld(document);
    const result = await readPictures(
      document,
      sourceOf(document, { hidden: holding({ 1: 'unknown' }) }),
    );
    expect(made.names()[0]).toBe('look 2');
    expect(dishesIn(result)).toEqual([dishNames(31, 60)]);
  });
});

describe('what the person is told of pages held back', () => {
  const document = documentOf(scan(1, 1), scan(2, 31), scan(3, 61));
  const hidden = holding({ 1: 'unknown', 2: 'some', 3: 'unknown' });
  const HELD = [told(1, 'unknown'), told(2, 'some'), told(3, 'unknown')];

  it('hidden: all pages held: pictures_held, each told with its own reason, nothing counted', async () => {
    const made = pictureWorld(document);
    const source = sourceOf(document, { hidden });
    const result = await readPictures(document, source);
    expect(result).toMatchObject({ ended: 'pictures_held', rows: [], usage: NO_USE });
    expect(result.hidden).toEqual({ pages: HELD });
    expect(result.unread).toEqual([whole(1), whole(2), whole(3)]);
    expect(result.state).toMatchObject({ notices: { pictures_held_back: 3 }, tokens: 0 });
    expect([made.asked, made.daily, made.written]).toEqual([[], [], []]);
    expect(source.drawn).toHaveLength(3);
  });

  it('hidden: all held and run again: the same is told, nothing drawn or listed twice', async () => {
    pictureWorld(document);
    const first = await readPictures(document, sourceOf(document, { hidden }));
    // A source that says something else now is not even asked.
    const source = sourceOf(document);
    const second = await readPictures(document, source, throughJson(first.state));
    expect(second).toEqual(first);
    expect(source.drawn).toEqual([]);
  });

  it('hidden: a run that sends nothing tells of them too', async () => {
    const made = pictureWorld(document);
    const { state } = await readPictures(document, sourceOf(document, { hidden }));
    for (const [ended, options, features] of [
      ['setting_none', { setting: 'none' }, undefined],
      ['more', { deadline: START }, undefined],
      ['feature_off', {}, ['core']],
    ] as const) {
      made.tenant = tenantState(features ? { features: [...features] } : {});
      const result = await readPictures(document, sourceOf(document), state, options);
      expect(result).toMatchObject({ ended, state });
      expect(result.hidden).toEqual({ pages: HELD });
    }
  });

  it('hidden: a new reading judges a page afresh', async () => {
    pictureWorld(document);
    const held = await readPictures(document, sourceOf(document, { hidden }));
    expect(held.ended).toBe('pictures_held');
    const again = await readPictures(document, sourceOf(document));
    expect(again).toMatchObject({ ended: 'done', unread: [], hidden: { pages: [] } });
    expect(dishesIn(again)).toEqual([dishNames(1, 90)]);
  });

  it('hidden: held pages beside a found table or a read page end done, not pictures_held', async () => {
    pictureWorld(document);
    const source = () => sourceOf(document, { hidden });
    const tables = [foundTable(3, 7)];
    const found = await readPictures(document, source(), freshState(), { tables });
    expect(found).toMatchObject({ ended: 'done', hidden: { pages: HELD } });
    // On a page that was not asked for it says nothing.
    const other = await readPictures(document, source(), freshState(), { tables, pages: [1, 2] });
    expect(other).toMatchObject({ ended: 'pictures_held', hidden: { pages: HELD.slice(0, 2) } });
  });

  it('hidden: held after an outage had cut off a turn with its picture: done, since it was sent', async () => {
    const one = documentOf(scan(1, 1));
    const made = pictureWorld(one, () => Promise.reject(new Error('away')));
    const first = await readPictures(one, sourceOf(one));
    expect(first).toMatchObject({ ended: 'away', usage: { requests: 1 }, state: { turnsUsed: 0 } });
    expect(made.names()).toEqual(['look 1']);
    const source = sourceOf(one, { hidden: () => 'unknown' });
    const second = await readPictures(one, source, throughJson(first.state));
    expect(second).toMatchObject({ ended: 'done', usage: NO_USE, unread: [whole(1)] });
    expect(second.hidden.pages).toEqual([told(1, 'unknown')]);
  });

  const withMarked = (more: MadeUp): MadeUp => ({
    ...more,
    lines: [marked(1, 1), marked(2, 1)],
  });

  it('hidden: a page of marked lines beside a held one: both told, pictures_held in every run', async () => {
    const mixed = withMarked(documentOf(textPage(1, 1, 0), scan(2, 31)));
    const made = pictureWorld(mixed);
    const source = sourceOf(mixed, { hidden: () => 'some' });
    const first = await readPictures(mixed, source);
    const pages = [{ page: 1, lines: 2, characters: 26, unsure: 0 }, told(2, 'some')];
    expect(first).toMatchObject({ ended: 'pictures_held', usage: NO_USE });
    expect(first.hidden).toEqual({ pages });
    expect(await readPictures(mixed, source, throughJson(first.state))).toEqual(first);
    expect(made.asked).toEqual([]);
    // No picture may be asked: as without pictures, and the state is not touched.
    const state = freshState();
    const text = await readPictures(mixed, source, state, { setting: 'text' });
    expect(text).toMatchObject({ ended: 'hidden_only', state, unread: [] });
    expect(source.drawn).toHaveLength(1);
  });

  it('hidden: marked lines beside a page that is asked: done, and both kinds are told', async () => {
    const mixed = withMarked(documentOf(textPage(1, 1, 0), scan(2, 31), scan(3, 61)));
    const made = pictureWorld(mixed);
    const result = await readPictures(mixed, sourceOf(mixed, { hidden: holding({ 3: 'some' }) }));
    expect(result.ended).toBe('done');
    expect(dishesIn(result)).toEqual([dishNames(31, 60)]);
    expect(result.hidden).toEqual({
      pages: [{ page: 1, lines: 2, characters: 26, unsure: 0 }, told(3, 'some')],
    });
    expect(JSON.stringify(made.asked.map(({ user }) => user))).not.toContain('Zanzibar');
  });
});

describe('a state that says otherwise', () => {
  const document = documentOf(scan(1, 1), scan(2, 31));
  /** Both pages begun, with pieces open. */
  async function begun(): Promise<ExtractState> {
    const made = pictureWorld(document, (name) => {
      if (!name.startsWith('b') || name === 'b1-0-0-896') return undefined;
      throw new Error('away');
    });
    const first = await readPictures(document, sourceOf(document));
    expect(first.state.openPictures?.length).toBeGreaterThan(1);
    made.asked.length = 0;
    return first.state;
  }

  it('hidden: an open piece of a held page is dropped and not drawn', async () => {
    const state = await begun();
    const openPictures = state.openPictures?.filter(({ piece }) => piece.page === 1) ?? [];
    expect(openPictures.length).toBeGreaterThan(0);
    pictureWorld(document);
    const held = await readPictures(
      document,
      sourceOf(document, { hidden: holding({ 1: 'some' }) }),
      state,
    );
    const made = pictureWorld(document);
    const source = sourceOf(document);
    const put = { ...throughJson(held.state), openPictures };
    const again = await readPictures(document, source, put);
    expect(source.drawn).toEqual([]);
    expect(made.asked).toEqual([]);
    expect(openIds(again.state)).toEqual([]);
    expect(again.hidden.pages).toEqual([told(1, 'some')]);
  });

  it('hidden: open pieces of a page the setting or the choice no longer allows are not drawn', async () => {
    const state = await begun();
    const made = pictureWorld(document);
    const source = sourceOf(document);
    const text = await readPictures(document, source, throughJson(state), { setting: 'text' });
    expect(text).toMatchObject({
      ended: 'done',
      unread: [whole(1), whole(2)],
      state: { open: [], openPictures: [] },
    });
    expect(text.state.notices.pictures_not_sent).toBe(2);
    const fewer = await readPictures(document, source, throughJson(state), { pages: [2] });
    expect(fewer.unread).toEqual([whole(1)]);
    expect(source.drawn.every(({ page }) => page === 2)).toBe(true);
    // Without a source nothing can be drawn: what was begun is told as unread, never as read.
    const none = await readPictures(document, source, throughJson(state), { pictures: undefined });
    expect(none).toMatchObject({ ended: 'done', state: { open: [], openPictures: [] } });
    expect(none.unread).toContainEqual(whole(1));
    expect(made.names().every((name) => !name.startsWith('b1'))).toBe(true);
  });

  it('hidden: a page held back or not sent loses its open pieces, and the text beside it none', async () => {
    const { document: mixed, state } = await bothOpen();
    const text = ['l1-10', 'l11-20', 'l51-70'];
    for (const [options, unread, draws] of [
      [{}, { pictures_held_back: 1 }, 1],
      [{ setting: 'text' }, { pictures_not_sent: 1 }, 0],
    ] as const) {
      const made = pictureWorld(mixed);
      const source = sourceOf(mixed, { hidden: () => 'some' });
      const result = await readPictures(mixed, source, state, options);
      expect(made.names()).toEqual(text);
      expect(source.drawn).toHaveLength(draws);
      expect(result).toMatchObject({
        ended: 'done',
        unread: [whole(2)],
        state: { notices: unread },
      });
      expect(openIds(result.state)).toEqual([]);
      expect(dishesIn(result)).toEqual([[...dishNames(1, 20), ...dishNames(51, 70)]]);
    }
  });

  it('hidden: marked lines beside a picture begun before the setting changed: told as unread', async () => {
    const begunState = await begun();
    const mixed = { ...document, pages: [...document.pages, textPage(3, 1, 0).page] };
    const source = sourceOf(mixed);
    const made = pictureWorld(mixed);
    const result = await readPictures(
      { ...mixed, lines: [marked(1, 3)] },
      source,
      throughJson(begunState),
      { setting: 'text' },
    );
    expect(result).toMatchObject({ ended: 'done', unread: [whole(1), whole(2)] });
    expect(result.hidden.pages).toEqual([
      { page: 3, lines: 1, characters: SECRET.replace(' ', '').length, unsure: 0 },
    ]);
    expect([source.drawn, made.asked, openIds(result.state)]).toEqual([[], [], []]);
  });

  it('hidden: in a reading of many runs a held page is drawn once and told from then on', async () => {
    // The time is up as soon as a turn was asked.
    const made = pictureWorld(document, () => {
      made.clock.now = START + 3_600_000 - 9_999;
      return undefined;
    });
    const source = sourceOf(document, { hidden: holding({ 1: 'unknown' }) });
    let state = freshState();
    const endings: string[] = [];
    for (let run = 0; run < 20 && endings.at(-1) !== 'done'; run++) {
      made.clock.now = START;
      const next = await readPictures(document, source, throughJson(state));
      expect(next.hidden.pages).toEqual([told(1, 'unknown')]);
      expect(next.unread).toEqual([whole(1)]);
      endings.push(next.ended);
      state = next.state;
    }
    expect(endings.at(-1)).toBe('done');
    expect(endings.length).toBeGreaterThan(1);
    expect(source.drawn.filter(({ page }) => page === 1)).toHaveLength(1);
    expect(state.notices.pictures_held_back).toBe(1);
    expect(made.names().every((name) => !/^(look |b)1/.test(name))).toBe(true);
  });
});

describe('the requests of a mixed document', () => {
  it('hidden: with and without marked lines they are equal byte for byte, pictures included', async () => {
    const plain = documentOf(textPage(1, 1), scan(2, 21), textPage(3, 51), scan(4, 71));
    const sentOf = async (document: MadeUp) => {
      const made = pictureWorld(document);
      const result = await readPictures(document, sourceOf(document));
      expect(result.ended).toBe('done');
      return {
        result,
        names: made.names(),
        sent: made.asked.map(
          ({ input: { abortSignal: _, output: __, timeoutMs: ___, ...input } }) =>
            JSON.stringify(input, (_key, value: unknown) =>
              value instanceof Uint8Array ? Buffer.from(value).toString('base64') : value,
            ),
        ),
      };
    };
    const without = await sentOf(plain);
    // Marked lines take numbers of their own: those after them move up.
    const lines: DocLine[] = [];
    for (const [at, line] of plain.lines.entries()) {
      if (at % 7 === 0) lines.push(marked((lines.at(-1)?.line ?? 0) + 1, line.page));
      const before = plain.lines[at - 1]?.line ?? line.line - 1;
      lines.push({ ...line, line: (lines.at(-1)?.line ?? 0) + (line.line - before) });
    }
    const all = await sentOf({ ...plain, lines });
    expect(all.names).toEqual(without.names);
    expect(all.names).toContain('look 2');
    expect(all.sent.map((text) => text.length)).toEqual(without.sent.map((text) => text.length));
    expect(all.sent).toEqual(without.sent);
    expect(without.sent.filter((text) => text.includes('"files"')).length).toBeGreaterThan(6);
    expect(all.result.state).toEqual(without.result.state);
    expect(all.result.hidden.pages.map(({ page }) => page)).toEqual([1, 3]);
  });
});
