// The state of one read of a connected source (src/intake/connected/state.ts): what is written is
// read back the same, nothing else is taken, and the largest one there can be fits into its columns.
import type { Json, JsonObject } from '@erp/config';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type Asking,
  DECIDING_NOTICES,
  isSwept,
  jsonOf,
  keepSince,
  noticed,
  type ObjectPlace,
  type ObjectProgress,
  READ_MAX,
  type ReadPlace,
  type ReadProgress,
  ReadStateError,
  type Since,
  sinceOf,
  stateOf,
} from '../../../src/intake/connected/state.ts';
import { SOURCE_LIMITS } from '../../../src/intake/sources/define.ts';
import { RUN_STATE_MAX_BYTES } from '../../../src/intake/store.ts';
import { marksOf } from '../../../src/jobs/intake-sweep.ts';

afterAll(closeConnections);

const T1 = '2026-12-30T08:00:00.000Z';
const T2 = '2026-12-30T09:30:00.123Z';
/** Keys that are words of JavaScript, of the sweep and of this state. */
const ODD_KEYS = ['__proto__', 'constructor', 'toString', 'since', 'mark', 'at', 'objects', 'v'];

const asking = (more: Partial<Asking> = {}): Asking => ({
  cursor: 'c3',
  kept: 'c2',
  pages: 3,
  tries: 2,
  firstRefusedAt: T1,
  notBefore: T2,
  ...more,
});
const object = (more: Partial<ObjectProgress> = {}): ObjectProgress => ({
  state: 'waiting',
  rows: 0,
  gone: 0,
  restarts: 0,
  notices: {},
  ...more,
});
const objectPlace = (more: Partial<ObjectPlace> = {}): ObjectPlace => ({
  object: 'deals',
  part: 'rows',
  startedAt: T1,
  from: { at: T1, mark: 'm0', account: '77' },
  asking: asking(),
  read: {
    cursor: 'r9',
    done: false,
    mark: null,
    notBefore: T2,
    size: 100,
    rows: 900,
    bytes: 40_000,
    cutCells: 1,
    emptyPages: 0,
    emptyInAll: 2,
    refusals: { tries: 1, firstRefusedAt: T1, timeouts: 1 },
    waitedMs: 30_000,
  },
  size: 50,
  staged: 899,
  failures: 1,
  seq: 4,
  ...more,
});

/** A state with every member set. */
function full(): { progress: ReadProgress; place: ReadPlace } {
  const { progress, place } = stateOf({}, {});
  progress.order = ['persons', 'deals', ...ODD_KEYS];
  for (const key of progress.order) progress.objects[key] = object();
  progress.objects.persons = object({
    state: 'done',
    rows: 1_200,
    gone: 3,
    restarts: 1,
    notices: { rows_moved: 2, other: 1 },
    since: { at: T1, mark: 'm1', account: '77' },
  });
  progress.objects.deals = object({ state: 'left_out', code: 'not_allowed' });
  // Codes the sweep takes for marks.
  progress.lists.objects = { state: 'done', items: 10, notices: { since: 1, mark: 2 } };
  progress.lists.users = { state: 'left_out', items: 0, notices: {}, code: 'too_many_items' };
  Object.assign(place, {
    rev: 41,
    binding: {
      connector: 'pipedrive',
      host: 'a.example',
      pin: '3:x',
      account: '77',
      connectedAt: T1,
    },
    checkedAt: T2,
    claimedAt: T1,
    waits: 2,
    paused: true,
    idle: 1,
    notBefore: T2,
    found: ['persons', ...ODD_KEYS],
    now: objectPlace(),
  } satisfies Partial<ReadPlace>);
  return { progress, place };
}

/** As the column gives it back, and its bytes as the check of the table measures them. */
const stored = (value: JsonObject): Promise<{ value: JsonObject; bytes: number }> =>
  withConn('migrator', 'tenant', async (c) => {
    const text = 'select $1::jsonb as value, octet_length(($1::jsonb)::text) as bytes';
    const [row] = await c.query<{ value: JsonObject; bytes: number }>(text, [
      JSON.stringify(value),
    ]);
    if (row === undefined) throw new Error('no row');
    return row;
  });
const throughTheDatabase = async (state: ReturnType<typeof full>) => {
  const { progress, cursor } = jsonOf(state);
  return stateOf((await stored(progress)).value, (await stored(cursor)).value);
};

describe('the state of a read', () => {
  it('round trip: a new read, and a state with every member set, come back as they were', async () => {
    const fresh = stateOf({}, {});
    expect(fresh.progress).toEqual({ v: 1, order: [], objects: {}, lists: {} });
    expect(fresh.place).toMatchObject({ v: 1, rev: 0, claimedAt: null, found: [], now: null });
    expect(await throughTheDatabase(fresh)).toEqual(fresh);

    const state = full();
    const back = await throughTheDatabase(state);
    expect(back).toEqual(state);
    expect(back.progress.order).toEqual(state.progress.order);
    // The rest of the places there can be.
    const { read } = objectPlace();
    if (read === null) throw new Error('no read');
    const { emptyInAll: _, waitedMs: __, ...short } = read;
    for (const now of [
      null,
      { list: 'files', asking: asking(), restarts: 1, failures: 2, seq: 3 } as const,
      objectPlace({ from: null, read: null, size: null, part: 'fields' }),
      objectPlace({ read: { ...short, cursor: null, done: true, mark: 'm', refusals: null } }),
    ]) {
      const place = { ...state.place, now };
      expect((await throughTheDatabase({ ...state, place })).place).toEqual(place);
    }
  });

  it('round trip: what is written is a copy, and a member that is undefined is left out', () => {
    const state = full();
    const { progress } = jsonOf(state);
    const { persons } = state.progress.objects;
    if (persons === undefined) throw new Error('no object');
    persons.rows = 9;
    expect(progress).toMatchObject({ objects: { persons: { rows: 1_200 } } });
    Object.assign(persons, { code: undefined, since: undefined });
    expect(Object.keys((jsonOf(state).progress.objects as JsonObject).persons as object)).toEqual([
      'state',
      'rows',
      'gone',
      'restarts',
      'notices',
    ]);
  });

  it('round trip: no key reaches a prototype', () => {
    const state = full();
    const back = stateOf(...(Object.values(jsonOf(state)) as [JsonObject, JsonObject]));
    for (const { objects } of [stateOf({}, {}).progress, back.progress]) {
      expect(Object.getPrototypeOf(objects)).toBeNull();
      expect(objects.valueOf).toBeUndefined();
      const [proto = ''] = ODD_KEYS;
      objects[proto] = object({ rows: 5 });
      expect(Object.keys(objects)).toContain('__proto__');
    }
    expect(({} as { rows?: number }).rows).toBeUndefined();
  });

  // ---------- damaged ----------

  type Path = (string | number)[];
  /** `value` with the member at `path` changed; `undefined` takes it out. */
  function withMember(value: JsonObject, path: Path, to: Json | undefined): JsonObject {
    const copy = structuredClone(value);
    let at = copy as Record<string | number, Json>;
    for (const name of path.slice(0, -1)) at = at[name] as Record<string | number, Json>;
    const last = path.at(-1) as string;
    if (to === undefined) delete at[last];
    else Object.defineProperty(at, last, { value: to, enumerable: true, configurable: true });
    return copy;
  }
  /** Every member of a value, at any depth. */
  const membersOf = (value: Json | undefined, path: Path = []): Path[] =>
    typeof value !== 'object' || value === null
      ? []
      : Object.entries(value).flatMap(([name, one]) => {
          const here = [...path, Array.isArray(value) ? Number(name) : name];
          return [here, ...membersOf(one, here)];
        });
  const isRefused = (progress: JsonObject, cursor: JsonObject): boolean => {
    try {
      stateOf(progress, cursor);
      return false;
    } catch (error) {
      if (!(error instanceof ReadStateError)) throw error;
      // Members only: never a key or a value.
      expect(error.message).toMatch(/^intake: the state of a read is damaged at [A-Za-z0-9.]+$/);
      for (const word of ['persons', 'deals', 'pipedrive', 'example', '77']) {
        expect(error.message).not.toContain(word);
      }
      return true;
    }
  };

  it('damaged: each member of another type, or gone, or one too many', () => {
    const { progress, cursor } = jsonOf(full());
    expect(isRefused(progress, cursor)).toBe(false);
    const OPTIONAL = ['code', 'since', 'emptyInAll', 'waitedMs', 'users'];
    let looked = 0;
    for (const [value, wrong] of [
      [progress, (one: JsonObject) => isRefused(one, cursor)],
      [cursor, (one: JsonObject) => isRefused(progress, one)],
    ] as const) {
      for (const path of membersOf(value)) {
        looked += 1;
        for (const to of [true, -1, 1.5, '', [[]], { X: 1 }]) {
          // `done` and `paused` are the two that may be true.
          if (to === true && ['done', 'paused'].includes(String(path.at(-1)))) continue;
          expect(wrong(withMember(value, path, to)), `${path} ${JSON.stringify(to)}`).toBe(true);
        }
        const name = String(path.at(-1));
        const isCount = path.includes('notices') && path.at(-1) !== 'notices';
        const isInList = typeof path.at(-1) === 'number';
        const mayGo = OPTIONAL.includes(name) || (name === 'objects' && path[0] === 'lists');
        if (!isCount && !isInList && (!mayGo || (path[0] === 'objects' && path.length === 2))) {
          expect(wrong(withMember(value, path, undefined)), `${path} gone`).toBe(true);
        }
      }
      expect(wrong({ ...value, more: 1 })).toBe(true);
      expect(wrong({})).toBe(true);
    }
    expect(looked).toBeGreaterThan(100);
  });

  it('damaged: a value out of its bounds, or that does not fit the others', () => {
    const { progress, cursor } = jsonOf(full());
    const long = 'x'.repeat(SOURCE_LIMITS.cursorChars + 1);
    const key = 'k'.repeat(SOURCE_LIMITS.objectKeyChars + 1);
    const persons = ['objects', 'persons'];
    const eleven = Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`n${i}`, 1]));
    const many = Array.from({ length: 201 }, (_, i) => `o${i}`);
    const wrongProgress: [Path, Json][] = [
      [['v'], 2],
      [['order'], ['persons']],
      [['order'], [...(progress.order as string[]), 'more']],
      [['order', 1], 'persons'],
      // As many keys as objects, but one that has none.
      [['order', 1], 'more'],
      [['objects', 'more'], jsonOf(full()).progress.objects as Json],
      [[...persons, 'state'], 'gone'],
      [[...persons, 'rows'], 2 ** 53],
      [[...persons, 'code'], 'Not A Code'],
      [[...persons, 'notices'], eleven],
      [[...persons, 'notices'], { 'a b': 1 }],
      [[...persons, 'notices'], { rows_moved: 0 }],
      [[...persons, 'since', 'at'], '2026-12-30'],
      [[...persons, 'since', 'at'], '2026-12-30T08:00:00Z'],
      [[...persons, 'since', 'at'], '2026-02-30T08:00:00.000Z'],
      [[...persons, 'since', 'mark'], long],
      [[...persons, 'since', 'mark'], '\ud800'],
      [[...persons, 'since', 'account'], 'x'.repeat(501)],
    ];
    for (const [path, to] of wrongProgress) {
      const name = `${path} ${JSON.stringify(to).slice(0, 60)}`;
      expect(isRefused(withMember(progress, path, to), cursor), name).toBe(true);
    }
    const asks = ['now', 'asking'];
    const wrongPlace: [Path, Json][] = [
      [['found'], many],
      [['found'], ['a', 'a']],
      [['found'], [key]],
      [['found'], ['a\u0000']],
      [['now', 'object'], 'unknown'],
      [['now', 'object'], 'valueOf'],
      [['now', 'part'], 'files'],
      [['now', 'size'], SOURCE_LIMITS.pageRows + 1],
      [['now', 'size'], 0],
      [[...asks, 'cursor'], long],
      // The count of the pages, or of the refusals, is lost.
      [[...asks, 'pages'], 0],
      [[...asks, 'cursor'], null],
      [[...asks, 'kept'], null],
      [[...asks, 'tries'], 0],
      [[...asks, 'firstRefusedAt'], null],
      // Done with a place left to read, and a mark before the end.
      [['now', 'read', 'done'], true],
      [['now', 'read', 'mark'], 'm'],
      [['now', 'read', 'refusals', 'tries'], 0],
      [['binding', 'account'], ''],
      [['binding', 'connector'], 'x'.repeat(256)],
      [['binding', 'host'], 'x'.repeat(256)],
      [['binding', 'pin'], 'x'.repeat(256)],
      [
        ['now'],
        { list: 'fields', asking: asking() as unknown as Json, restarts: 0, failures: 0, seq: 0 },
      ],
    ];
    for (const [path, to] of wrongPlace) {
      const name = `${path} ${JSON.stringify(to).slice(0, 60)}`;
      expect(isRefused(progress, withMember(cursor, path, to)), name).toBe(true);
    }
    // One of the two without the other, and more objects than a project has.
    expect(isRefused({}, cursor)).toBe(true);
    const objects = Object.fromEntries(many.map((name) => [name, { ...object() }]));
    const more = { ...progress, order: many, objects } as unknown as JsonObject;
    expect(isRefused(more, { ...cursor, now: null })).toBe(true);
  });

  it('damaged: a state that could not be read back is not written', () => {
    const state = full();
    state.place.rev = Number.NaN;
    expect(() => jsonOf(state)).toThrow(ReadStateError);
    const other = full();
    other.progress.order.push('more');
    expect(() => jsonOf(other)).toThrow(ReadStateError);
  });

  // ---------- marks ----------

  it('marks: a since is kept up to 262,144 bytes in all, and one over that is not kept', () => {
    const { progress } = stateOf({}, {});
    progress.order = ['a', 'b', 'c', '__proto__'];
    for (const key of progress.order) progress.objects[key] = object();
    // Three bytes for each character.
    const since: Since = { at: T1, mark: '€'.repeat(43_000), account: '77' };
    expect(keepSince(progress, 'a', since)).toBe(true);
    expect(keepSince(progress, '__proto__', since)).toBe(true);
    expect(keepSince(progress, 'b', since)).toBe(false);
    expect(progress.objects.b).toEqual(object());
    // The other marks and the state stay good.
    const { progress: json } = jsonOf({ progress, place: stateOf({}, {}).place });
    expect(sinceOf(json, 'a')).toEqual(since);
    expect(sinceOf(json, '__proto__')).toEqual(since);
    expect(sinceOf(json, 'b')).toBeNull();
    // Kept again for the same object it counts once.
    expect(keepSince(progress, 'a', since)).toBe(true);
    expect(keepSince(progress, 'b', { at: T1, mark: null, account: null })).toBe(true);
    // One that no longer fits takes the earlier one with it: that one would not say what is missing.
    expect(keepSince(progress, 'b', since)).toBe(false);
    expect(progress.objects.b).toEqual(object());
    expect(() => keepSince(progress, 'toString', since)).toThrow(ReadStateError);
  });

  it('marks: more than that in a saved state is damaged', () => {
    const state = full();
    const since: Since = { at: T1, mark: '€'.repeat(60_000), account: null };
    for (const key of ['persons', 'deals']) {
      const one = state.progress.objects[key];
      if (one) one.since = since;
    }
    expect(() => jsonOf(state)).toThrow(ReadStateError);
  });

  it('marks: what was not kept, or cannot be used, is null, for any key', () => {
    const { progress } = jsonOf(full());
    expect(sinceOf(progress, 'persons')).toEqual({ at: T1, mark: 'm1', account: '77' });
    for (const key of ['deals', 'unknown', 'valueOf', ...ODD_KEYS]) {
      expect(sinceOf(progress, key), key).toBeNull();
    }
    expect(sinceOf({}, 'persons')).toBeNull();
    for (const objects of [null, [], 'persons', { persons: null }, { persons: { since: null } }]) {
      expect(sinceOf({ v: 1, objects }, 'persons')).toBeNull();
    }
    const damaged = withMember(progress, ['objects', 'persons', 'since', 'at'], 'yesterday');
    expect(sinceOf(damaged, 'persons')).toBeNull();
  });

  // ---------- swept ----------

  it('swept: what the sweep leaves of a state is told from it and gives the same since', async () => {
    const state = full();
    for (const [i, key] of ODD_KEYS.entries()) {
      const mark = i % 2 === 0 ? `mark ${i}` : null;
      expect(keepSince(state.progress, key, { at: T2, mark, account: String(i) })).toBe(true);
    }
    const { progress, cursor } = jsonOf(state);
    const before = (await stored(progress)).value;
    const swept = (await stored(marksOf(before))).value;
    expect(isSwept(before, cursor)).toBe(false);
    expect(isSwept(swept, cursor)).toBe(true);
    for (const key of state.progress.order) {
      expect(sinceOf(swept, key), key).toEqual(sinceOf(before, key));
    }
    expect(sinceOf(swept, 'mark')).toMatchObject({ at: T2 });
    expect(() => stateOf(swept, cursor)).toThrow(ReadStateError);
  });

  it('swept: a state without marks leaves nothing but its place; a new run is not swept', () => {
    const state = stateOf({}, {});
    const { progress, cursor } = jsonOf(state);
    expect(marksOf(progress)).toEqual({});
    expect(isSwept({}, cursor)).toBe(true);
    expect(isSwept({}, {})).toBe(false);
    expect(isSwept(progress, cursor)).toBe(false);
  });

  // ---------- notices ----------

  const LONG_CODES = Array.from({ length: 14 }, (_, i) => `n${String(i).padStart(39, '0')}`);
  const BIG = Number.MAX_SAFE_INTEGER;

  it.each([
    ['three', '€'.repeat(SOURCE_LIMITS.objectKeyChars - 3), (n: number) => n],
    // Two units each, so half as many.
    ['four', '🌍'.repeat(SOURCE_LIMITS.objectKeyChars / 2 - 2), (n: number) => n + 100],
  ])(
    'largest: 200 objects with keys of characters of %s bytes fit into the columns',
    async (_name, stem, shift) => {
      const all = [
        ...DECIDING_NOTICES.map((code) => ({ code, count: BIG })),
        ...LONG_CODES.map((code) => ({ code, count: BIG })),
      ];
      const notices = noticed({}, all);
      expect(Object.keys(notices)).toHaveLength(DECIDING_NOTICES.length + READ_MAX.noticeCodes + 1);
      const state = full();
      const { progress, place } = state;
      progress.order = Array.from(
        { length: READ_MAX.objects },
        (_, i) => `${shift(i + 100)}`.slice(-3) + stem,
      );
      progress.objects = stateOf({}, {}).progress.objects;
      let kept = 0;
      for (const key of progress.order) {
        progress.objects[key] = object({
          state: 'left_out',
          rows: BIG,
          gone: BIG,
          restarts: BIG,
          notices,
          code: LONG_CODES[0] as string,
        });
        // As large as the last that fits.
        const since = { at: T1, mark: '€'.repeat(320), account: '€'.repeat(100) };
        if (keepSince(progress, key, since)) kept += 1;
      }
      expect(kept).toBeGreaterThan(150);
      expect(kept).toBeLessThan(READ_MAX.objects);
      for (const list of ['objects', 'pipelines', 'users', 'files'] as const) {
        progress.lists[list] = { state: 'left_out', items: BIG, notices, code: 'too_many_items' };
      }
      const cursor = '€'.repeat(SOURCE_LIMITS.cursorChars);
      const { read } = objectPlace();
      place.found = progress.order;
      place.rev = BIG;
      place.now = objectPlace({
        object: progress.order[0] as string,
        from: { at: T1, mark: '€'.repeat(SOURCE_LIMITS.markChars), account: '€'.repeat(500) },
        asking: asking({ cursor, kept: `x${cursor.slice(1)}`, pages: BIG }),
        read: read && { ...read, cursor, rows: BIG, bytes: BIG },
      });
      const json = jsonOf(state);
      const sizes = [(await stored(json.progress)).bytes, (await stored(json.cursor)).bytes];
      for (const bytes of sizes) expect(bytes).toBeLessThanOrEqual(RUN_STATE_MAX_BYTES);
      // It is near the limit, so the numbers above are the ones that count.
      expect(Math.max(...sizes)).toBeGreaterThan(RUN_STATE_MAX_BYTES / 2);
      expect(await throughTheDatabase(state)).toEqual(state);
    },
    30_000,
  );

  it('deciding: the codes keep their name after ten others, the rest is added up', () => {
    const others = LONG_CODES.map((code) => ({ code, count: 2 }));
    let counts = noticed({}, others);
    expect(Object.keys(counts)).toEqual([...LONG_CODES.slice(0, 10), 'other']);
    expect(counts.other).toBe(8);
    for (const code of DECIDING_NOTICES) counts = noticed(counts, [{ code, count: 1 }]);
    for (const code of DECIDING_NOTICES) expect(counts[code]).toBe(1);
    // A name that is there goes on counting, a new one does not come in.
    counts = noticed(counts, [
      { code: LONG_CODES[0] as string, count: 5 },
      { code: 'new_one', count: 1 },
      { code: 'other', count: 1 },
    ]);
    expect(counts).toMatchObject({ [LONG_CODES[0] as string]: 7, other: 10 });
    expect(Object.keys(counts)).toHaveLength(DECIDING_NOTICES.length + 11);

    const state = full();
    state.progress.lists.files = { state: 'reading', items: 1, notices: counts };
    const back = stateOf(...(Object.values(jsonOf(state)) as [JsonObject, JsonObject]));
    expect(back.progress.lists.files?.notices).toEqual(counts);
  });

  it('deciding: a code that is none is other, a count never passes what a number holds', () => {
    const counts = noticed({}, [
      { code: 'x'.repeat(41), count: 1 },
      { code: 'Rows Moved', count: 1 },
      { code: '__proto__', count: 1 },
      { code: 'constructor', count: 4 },
      { code: 'nothing', count: 0 },
      { code: 'rows_moved', count: BIG },
      { code: 'rows_moved', count: BIG },
    ]);
    expect(counts).toEqual({ other: 3, constructor: 4, rows_moved: BIG });
    const given = { rows_gone: 1 };
    expect(noticed(given, undefined)).toEqual(given);
    noticed(given, [{ code: 'rows_gone', count: 1 }]);
    expect(given).toEqual({ rows_gone: 1 });
  });
});
