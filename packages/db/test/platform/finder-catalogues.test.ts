// Which place catalogue is in use (track TLFC, docs/design/part-39.md section 8; migration 3900):
// platform.finder_catalogues and its four functions. Every change of state that is allowed and
// every one that is refused, by its code; one release in use at most, also when twenty
// callers switch at once; what each role may run; and that nothing of the caller's session
// stands in for the table.
//
// erp_test is shared and the answer is one for all of it. Nearly every case runs in a `scene`:
// a transaction of the migrator that locks the table, empties it and is rolled back. The cases that
// need committed rows (other roles, several connections) hold `holdFinderCatalogue`.
import { describe, expect, it } from 'vitest';
import type { DbRole, SqlRunner } from '../../src/contract.ts';
import { platformApi } from '../../src/index.ts';
import { pollUntil, withConn } from '../../src/testing.ts';
import { holdFinderCatalogue, savedRows, writeSavedRows } from '../finder-catalogue.ts';

const A = '2026-08-19.0';
const B = '2026-09-17.0';
const C = '2026-10-21.0';
const D = '2026-11-18.0';

type State = 'importing' | 'ready' | 'active' | 'old';
interface Given {
  release: string;
  state: State;
  /** When it was last activated; a day, for `active` and `old`. */
  activated?: string;
  cleaned?: boolean;
}

/** What a call answers, or the code it is refused with (the SQLSTATE when it has none). */
const answerOf = (call: Promise<Record<string, unknown>[]>): Promise<unknown> =>
  call.then(
    (rows) => rows[0]?.v,
    (e: { code?: unknown; message?: unknown }) =>
      e.code === 'P0001' ? String(e.message) : String(e.code ?? e),
  );

const PUT = `select platform_api.finder_catalogue_put(
  $1::text, $2::text, $3::text, $4::int8, $5::jsonb, $6::jsonb) as v`;
const ACTIVATE = 'select platform_api.finder_catalogue_activate($1::text, $2::text) as v';
const CLEAN = 'select platform_api.finder_catalogue_clean($1::text) as v';
const ACTIVE = 'select platform_api.finder_catalogue_active() as v';

/** The values of a put, `importing` or `ready`, that nothing is wrong with. */
interface Values {
  source: string | null;
  places: string | null;
  countries: string | null;
  measured: string | null;
}
const VALUES: Values = {
  source: 'overture',
  places: '1200',
  countries: '{"SE": {"places": 1200}}',
  measured: '{"SE": {"rows": 1500}}',
};

/** Writes rows past the functions, as the owner: each state with the times it has. */
async function give(c: SqlRunner, given: readonly Given[]): Promise<void> {
  for (const g of given) {
    const used = g.state === 'active' || g.state === 'old';
    await c.query(
      `insert into platform.finder_catalogues
         (release, source, state, places, countries, measured, imported_at, activated_at, cleaned_at)
       values ($1, 'overture', $2, $3::int8, $4::jsonb, $5::jsonb,
               case when $2 <> 'importing' then '2026-01-01T00:00:00Z'::timestamptz end,
               $6::timestamptz,
               case when $7::bool then now() end)`,
      [
        g.release,
        g.state,
        VALUES.places,
        VALUES.countries,
        VALUES.measured,
        used ? `${g.activated ?? '2026-02-01'}T00:00:00Z` : null,
        g.cleaned === true,
      ],
    );
  }
}

/** Release and state of every row, `+cleaned` behind the state of a cleaned one. */
async function statesOf(c: SqlRunner): Promise<Record<string, string>> {
  const rows = await c.query(
    `select release, state || case when cleaned_at is null then '' else '+cleaned' end as state
       from platform.finder_catalogues order by release`,
  );
  return Object.fromEntries(rows.map((r) => [String(r.release), String(r.state)]));
}

/** The whole table as text, with each row's place in it: any update changes it. */
async function imageOf(c: SqlRunner): Promise<string> {
  const rows = await c.query(
    `select t.ctid::text as at, to_jsonb(t)::text as row
       from platform.finder_catalogues t order by t.release`,
  );
  return JSON.stringify(rows);
}

interface Scene {
  c: SqlRunner;
  put(release: string | null, state: string | null, over?: Partial<Values>): Promise<unknown>;
  activate(release: string | null, expected: string | null): Promise<unknown>;
  clean(release: string | null): Promise<unknown>;
  states(): Promise<Record<string, string>>;
  image(): Promise<string>;
  /** One row; every time in it as text, or null. */
  row(release: string): Promise<Record<string, unknown> | undefined>;
}

/** `fn` on a table that holds only `given`: nothing of it is kept, and no other file sees it. */
async function scene(given: readonly Given[], fn: (s: Scene) => Promise<void>): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    // Inside a savepoint, so that a refused call does not end the transaction.
    const call = async (text: string, params: unknown[]): Promise<unknown> => {
      await c.query('savepoint call');
      const rows = c.query(text, params);
      const accepted = await rows.then(
        () => true,
        () => false,
      );
      if (!accepted) await c.query('rollback to savepoint call');
      await c.query('release savepoint call');
      return answerOf(rows);
    };
    await c.query('begin');
    try {
      await c.query('lock table platform.finder_catalogues in share row exclusive mode');
      await c.query('delete from platform.finder_catalogues');
      await give(c, given);
      await fn({
        c,
        put: (release, state, over = {}) => {
          const v = { ...VALUES, ...over };
          return call(PUT, [release, v.source, state, v.places, v.countries, v.measured]);
        },
        activate: (release, expected) => call(ACTIVATE, [release, expected]),
        clean: (release) => call(CLEAN, [release]),
        states: () => statesOf(c),
        image: () => imageOf(c),
        row: async (release) =>
          (
            await c.query(
              `select state, source, places::text as places, countries, measured,
                      imported_at::text as imported_at, activated_at::text as activated_at,
                      cleaned_at::text as cleaned_at, created_at::text as created_at
                 from platform.finder_catalogues where release = $1::text`,
              [release],
            )
          )[0],
      });
    } finally {
      await c.query('rollback');
    }
  });
}

/** `fn` with `given` committed as the only rows, under the lock; then the rows are put back. */
async function committed<T>(given: readonly Given[], fn: (c: SqlRunner) => Promise<T>): Promise<T> {
  const hold = await holdFinderCatalogue();
  try {
    return await withConn('migrator', 'platform', async (c) => {
      await c.query('delete from platform.finder_catalogues');
      await give(c, given);
      return fn(c);
    });
  } finally {
    await hold.release();
  }
}

describe('finder_catalogue_put: the states of an import', () => {
  it('a new release: `importing` makes the row, `ready` is refused', async () => {
    await scene([], async (s) => {
      expect(await s.put(A, 'ready')).toBe('INVALID_CATALOGUE');
      expect(await s.states()).toEqual({});
      expect(await s.put(A, 'importing')).toBe('importing');
      expect(await s.row(A)).toEqual({
        state: 'importing',
        source: 'overture',
        places: '1200',
        countries: { SE: { places: 1200 } },
        measured: { SE: { rows: 1500 } },
        imported_at: null,
        activated_at: null,
        cleaned_at: null,
        created_at: expect.any(String),
      });
    });
  });

  it('`importing` again stores what is given: a country more, one taken out, places not counted', async () => {
    await scene([{ release: A, state: 'importing' }], async (s) => {
      const countries = '{"FI": {"places": 7}, "SE": {"places": 1200}}';
      expect(await s.put(A, 'importing', { countries, places: '1207' })).toBe('importing');
      expect(await s.row(A)).toMatchObject({
        state: 'importing',
        places: '1207',
        countries: { FI: { places: 7 }, SE: { places: 1200 } },
      });
      const none = { countries: '{}', measured: '{}', places: null };
      expect(await s.put(A, 'importing', none)).toBe('importing');
      expect(await s.row(A)).toMatchObject({ places: null, countries: {}, measured: {} });
    });
  });

  it('`importing` to `ready`: the values are stored and `imported_at` is set', async () => {
    await scene([{ release: A, state: 'importing' }], async (s) => {
      expect(await s.put(A, 'ready', { places: '1300' })).toBe('ready');
      expect(await s.row(A)).toMatchObject({
        state: 'ready',
        places: '1300',
        imported_at: expect.any(String),
        activated_at: null,
      });
    });
  });

  it('`ready` again: the same values change nothing, others are refused', async () => {
    await scene([{ release: A, state: 'ready' }], async (s) => {
      const before = await s.image();
      expect(await s.put(A, 'ready')).toBe('ready');
      expect(await s.image()).toBe(before);
      for (const over of [
        { places: '1201' },
        { countries: '{"SE": {"places": 1201}}' },
        { measured: '{}' },
      ]) {
        expect(await s.put(A, 'ready', over), JSON.stringify(over)).toBe('INVALID_CATALOGUE');
      }
      expect(await s.image()).toBe(before);
    });
  });

  it('`ready` to `importing` is a new run: it is no longer imported', async () => {
    await scene([{ release: A, state: 'ready' }], async (s) => {
      expect(await s.put(A, 'importing')).toBe('importing');
      expect(await s.row(A)).toMatchObject({ state: 'importing', imported_at: null });
      expect(await s.activate(A, null)).toBe('CATALOGUE_NOT_READY');
    });
  });

  it.each(['active', 'old'] as const)(
    'a release that is `%s` with its files is locked: CATALOGUE_LOCKED',
    async (state) => {
      await scene([{ release: A, state }], async (s) => {
        const before = await s.image();
        expect(await s.put(A, 'importing')).toBe('CATALOGUE_LOCKED');
        expect(await s.put(A, 'ready')).toBe('CATALOGUE_LOCKED');
        expect(await s.image()).toBe(before);
      });
    },
  );

  it.each(['importing', 'ready', 'old'] as const)(
    'a cleaned release that was `%s` may go to `importing` anew, and to nothing else',
    async (state) => {
      await scene([{ release: A, state, cleaned: true }], async (s) => {
        const before = await s.image();
        expect(await s.put(A, 'ready')).toBe('INVALID_CATALOGUE');
        expect(await s.image()).toBe(before);
        expect(await s.put(A, 'importing')).toBe('importing');
        expect(await s.row(A)).toMatchObject({
          state: 'importing',
          imported_at: null,
          cleaned_at: null,
        });
        expect(await s.put(A, 'ready')).toBe('ready');
        expect(await s.activate(A, null)).toBe(null);
        expect(await s.states()).toEqual({ [A]: 'active' });
      });
    },
  );

  it('refuses every malformed argument, for a new and for a known release: INVALID_CATALOGUE', async () => {
    const releases = [
      null,
      '',
      'latest',
      '2026-08-19',
      '2026-08-19.',
      '2026-08-19.1000',
      '2026-08-19.0\n',
      ' 2026-08-19.0',
      '1999-08-19.0',
      '2026-8-19.0',
      '2026-08-19-0',
      '../2026-08-19.0',
    ];
    const overs: Partial<Values>[] = [
      { source: null },
      { source: 'Overture' },
      { source: 'other' },
      { places: '-1' },
      { countries: null },
      { countries: 'null' },
      { countries: '[]' },
      { countries: '"SE"' },
      { measured: null },
      { measured: 'null' },
      { measured: '[]' },
      { measured: '1' },
    ];
    await scene([{ release: B, state: 'importing' }], async (s) => {
      const before = await s.image();
      for (const release of releases) {
        expect(await s.put(release, 'importing'), String(release)).toBe('INVALID_CATALOGUE');
      }
      for (const state of [null, '', 'Ready', 'active', 'old', 'cleaned']) {
        expect(await s.put(B, state), String(state)).toBe('INVALID_CATALOGUE');
      }
      for (const over of overs) {
        for (const release of [A, B]) {
          expect(await s.put(release, 'importing', over), JSON.stringify(over)).toBe(
            'INVALID_CATALOGUE',
          );
        }
      }
      // Without its number of places a release is not complete.
      expect(await s.put(B, 'ready', { places: null })).toBe('INVALID_CATALOGUE');
      expect(await s.image()).toBe(before);
    });
  });
});

describe('finder_catalogue_put: how much it takes (migration 3902)', () => {
  /** An object that has `bytes` bytes as the text of a jsonb: `{"x": "..."}`. */
  const sized = (bytes: number, letter = 'a'): string =>
    JSON.stringify({ x: letter.repeat((bytes - 9) / Buffer.byteLength(letter)) });

  it.each([
    ['countries', 32_768],
    ['measured', 524_288],
  ] as const)(
    '`%s` of %i bytes and not one more: CATALOGUE_TOO_LARGE, and nothing changes',
    async (member, most) => {
      await scene([{ release: B, state: 'importing' }], async (s) => {
        expect(await s.put(A, 'importing', { [member]: sized(most) })).toBe('importing');
        expect(await s.put(A, 'ready', { [member]: sized(most) })).toBe('ready');
        const before = await s.image();
        for (const [release, state] of [
          [C, 'importing'],
          [B, 'importing'],
          [B, 'ready'],
        ] as const) {
          const over = { [member]: sized(most + 1) };
          expect(await s.put(release, state, over), `${release} ${state}`).toBe(
            'CATALOGUE_TOO_LARGE',
          );
        }
        // Bytes, not characters.
        const wide = { [member]: sized(9 + 4 * (most / 4), '\u{1F30D}') };
        expect(await s.put(B, 'importing', wide)).toBe('CATALOGUE_TOO_LARGE');
        expect(await s.image()).toBe(before);
      });
    },
  );

  it('120 releases and no new one: TOO_MANY_CATALOGUES; one that is there is noted as before', async () => {
    await scene([{ release: A, state: 'importing' }], async (s) => {
      const fill = (rows: number) =>
        s.c.query(
          `insert into platform.finder_catalogues (release, source, state)
           select '2000-01-01.' || i, 'overture', 'ready' from generate_series(1, $1::int) i`,
          [rows],
        );
      await fill(118);
      expect(await s.put(B, 'importing')).toBe('importing');
      const before = await s.image();
      expect(await s.put(C, 'importing')).toBe('TOO_MANY_CATALOGUES');
      expect(await s.image()).toBe(before);
      expect(await s.put(A, 'importing')).toBe('importing');
      expect(await s.put(A, 'ready')).toBe('ready');
      // Room again: a cleaned row that is taken away by the owner.
      await s.c.query(`delete from platform.finder_catalogues where release = '2000-01-01.1'`);
      expect(await s.put(C, 'importing')).toBe('importing');
    });
  });
});

describe('finder_catalogue_activate: the release in use', () => {
  it('the first one, the next one and the way back: each answers the one before it', async () => {
    const given: Given[] = [
      { release: A, state: 'ready' },
      { release: B, state: 'ready' },
    ];
    await scene(given, async (s) => {
      expect(await answerOf(s.c.query(ACTIVE))).toBe(null);
      expect(await s.activate(A, null)).toBe(null);
      expect(await s.row(A)).toMatchObject({ state: 'active', activated_at: expect.any(String) });
      expect(await answerOf(s.c.query(ACTIVE))).toBe(A);
      expect(await s.activate(B, A)).toBe(A);
      expect(await s.states()).toEqual({ [A]: 'old', [B]: 'active' });
      expect(await answerOf(s.c.query(ACTIVE))).toBe(B);
      expect(await s.activate(A, B)).toBe(B);
      expect(await s.states()).toEqual({ [A]: 'active', [B]: 'old' });
      expect(await answerOf(s.c.query(ACTIVE))).toBe(A);
    });
  });

  it('null switches to none, the undo of a first activation, and the release can come back', async () => {
    await scene([{ release: A, state: 'ready' }], async (s) => {
      expect(await s.activate(A, null)).toBe(null);
      expect(await s.activate(null, A)).toBe(A);
      expect(await s.states()).toEqual({ [A]: 'old' });
      expect(await answerOf(s.c.query(ACTIVE))).toBe(null);
      expect(await s.activate(A, null)).toBe(null);
      expect(await s.states()).toEqual({ [A]: 'active' });
    });
  });

  it('what is in use already, or none when none is, changes nothing', async () => {
    const given: Given[] = [
      { release: A, state: 'old' },
      { release: B, state: 'active' },
    ];
    await scene(given, async (s) => {
      const before = await s.image();
      expect(await s.activate(B, B)).toBe(B);
      expect(await s.image()).toBe(before);
    });
    await scene([{ release: A, state: 'old' }], async (s) => {
      const before = await s.image();
      expect(await s.activate(null, null)).toBe(null);
      expect(await s.image()).toBe(before);
    });
  });

  it('another release in use than the caller believes: CATALOGUE_CHANGED', async () => {
    const given: Given[] = [
      { release: A, state: 'old' },
      { release: B, state: 'active' },
      { release: C, state: 'ready' },
    ];
    await scene(given, async (s) => {
      const before = await s.image();
      for (const release of [A, B, C, null]) {
        for (const expected of [null, A, C, D, 'latest']) {
          expect(await s.activate(release, expected), `${release} for ${expected}`).toBe(
            'CATALOGUE_CHANGED',
          );
        }
      }
      expect(await s.image()).toBe(before);
    });
    await scene([{ release: C, state: 'ready' }], async (s) => {
      expect(await s.activate(C, B)).toBe('CATALOGUE_CHANGED');
      expect(await s.activate(null, C)).toBe('CATALOGUE_CHANGED');
      expect(await s.states()).toEqual({ [C]: 'ready' });
    });
  });

  it('a release that is not complete or whose files are gone: CATALOGUE_NOT_READY', async () => {
    const given: Given[] = [
      { release: '2026-05-20.0', state: 'old', cleaned: true },
      { release: '2026-06-17.0', state: 'ready', cleaned: true },
      { release: A, state: 'importing', cleaned: true },
      { release: B, state: 'active' },
      { release: C, state: 'importing' },
    ];
    await scene(given, async (s) => {
      const before = await s.image();
      for (const { release } of given.filter((g) => g.state !== 'active')) {
        expect(await s.activate(release, B), release).toBe('CATALOGUE_NOT_READY');
      }
      expect(await s.image()).toBe(before);
    });
  });

  it('a release nobody knows: CATALOGUE_NOT_FOUND, whatever is in use', async () => {
    await scene([{ release: B, state: 'active' }], async (s) => {
      const before = await s.image();
      for (const release of [A, '', 'latest', `${B} `]) {
        for (const expected of [B, null, A]) {
          expect(await s.activate(release, expected), release).toBe('CATALOGUE_NOT_FOUND');
        }
      }
      expect(await s.image()).toBe(before);
    });
  });
});

describe('finder_catalogue_clean: whose files may be removed', () => {
  it('the active one and the last one before it stay; an older `old` one goes', async () => {
    const given: Given[] = [
      // Not the order of the releases but of their use decides: C was in use before B.
      { release: A, state: 'old', activated: '2026-02-01' },
      { release: C, state: 'old', activated: '2026-03-01' },
      { release: B, state: 'old', activated: '2026-04-01' },
      { release: D, state: 'active', activated: '2026-05-01' },
    ];
    await scene(given, async (s) => {
      expect(await s.clean(D)).toBe(false);
      expect(await s.clean(B)).toBe(false);
      expect(await s.clean(A)).toBe(true);
      expect(await s.clean(C)).toBe(true);
      // Marking the others never makes the way back the next one to go.
      expect(await s.clean(B)).toBe(false);
      expect(await s.states()).toEqual({
        [A]: 'old+cleaned',
        [B]: 'old',
        [C]: 'old+cleaned',
        [D]: 'active',
      });
      expect(await s.activate(A, D)).toBe('CATALOGUE_NOT_READY');
      expect(await s.activate(B, D)).toBe(D);
    });
  });

  it('a release marked before is answered true again and stays as it is', async () => {
    const given: Given[] = [
      { release: A, state: 'old', activated: '2026-06-01', cleaned: true },
      { release: B, state: 'ready', cleaned: true },
      { release: C, state: 'importing', cleaned: true },
    ];
    await scene(given, async (s) => {
      const before = await s.image();
      for (const { release } of given) expect(await s.clean(release), release).toBe(true);
      expect(await s.image()).toBe(before);
    });
  });

  it('the way back is the last one that still has its files', async () => {
    const given: Given[] = [
      { release: A, state: 'old', activated: '2026-02-01' },
      { release: B, state: 'old', activated: '2026-03-01', cleaned: true },
      { release: C, state: 'active', activated: '2026-04-01' },
    ];
    await scene(given, async (s) => {
      expect(await s.clean(A)).toBe(false);
      expect(await s.activate(A, C)).toBe(C);
    });
  });

  it('`ready` and `importing` ones older than the active one go, newer ones stay', async () => {
    const given: Given[] = [
      { release: '2026-06-17.0', state: 'ready' },
      { release: '2026-07-22.0', state: 'importing' },
      { release: B, state: 'active' },
      { release: C, state: 'ready' },
      { release: D, state: 'importing' },
    ];
    await scene(given, async (s) => {
      const answers: unknown[] = [];
      for (const { release } of given) answers.push(await s.clean(release));
      expect(answers).toEqual([true, true, false, false, false]);
      expect(await s.states()).toEqual({
        '2026-06-17.0': 'ready+cleaned',
        '2026-07-22.0': 'importing+cleaned',
        [B]: 'active',
        [C]: 'ready',
        [D]: 'importing',
      });
      expect(await s.activate('2026-06-17.0', B)).toBe('CATALOGUE_NOT_READY');
    });
  });

  it('the number after the dot is a number: .9 is older than .10', async () => {
    await scene(
      [
        { release: '2026-09-17.9', state: 'ready' },
        { release: '2026-09-17.10', state: 'active' },
        { release: '2026-09-17.11', state: 'ready' },
      ],
      async (s) => {
        expect(await s.clean('2026-09-17.9')).toBe(true);
        expect(await s.clean('2026-09-17.11')).toBe(false);
      },
    );
    await scene(
      [
        { release: '2026-09-17.9', state: 'active' },
        { release: '2026-09-17.10', state: 'importing' },
        // The day counts first.
        { release: '2026-09-16.10', state: 'importing' },
      ],
      async (s) => {
        expect(await s.clean('2026-09-17.10')).toBe(false);
        expect(await s.clean('2026-09-16.10')).toBe(true);
      },
    );
  });

  it('while none is in use, only an older `old` one goes', async () => {
    const given: Given[] = [
      { release: '2026-06-17.0', state: 'old', activated: '2026-02-01' },
      { release: A, state: 'old', activated: '2026-03-01' },
      { release: B, state: 'ready' },
      { release: C, state: 'importing' },
    ];
    await scene(given, async (s) => {
      const answers: unknown[] = [];
      for (const { release } of given) answers.push(await s.clean(release));
      expect(answers).toEqual([true, false, false, false]);
    });
  });

  it('an unknown release and null: false', async () => {
    await scene([{ release: B, state: 'active' }], async (s) => {
      for (const release of [A, '', null]) {
        expect(await s.clean(release), String(release)).toBe(false);
      }
      expect(await s.states()).toEqual({ [B]: 'active' });
    });
  });

  it('the order of use holds within one transaction and when the clock was set back', async () => {
    const given: Given[] = [
      { release: A, state: 'old', activated: '2199-01-01' },
      { release: B, state: 'ready' },
      { release: C, state: 'ready' },
      { release: D, state: 'ready' },
    ];
    await scene(given, async (s) => {
      expect(await s.activate(B, null)).toBe(null);
      expect(await s.activate(C, B)).toBe(B);
      expect(await s.activate(D, C)).toBe(C);
      expect([await s.clean(A), await s.clean(B), await s.clean(C)]).toEqual([true, true, false]);
    });
  });
});

describe('several at once', () => {
  it.each([
    ['one is in use', C],
    ['none is in use', null],
  ] as const)(
    '20 activations of two releases while %s: one wins, 19 hear CATALOGUE_CHANGED',
    async (_what, expected) => {
      // The connections are open before the lock is taken, so that it is held only for the race.
      // `false`: the race never came about, and nobody may switch anything.
      let start!: (race: boolean) => void;
      const started = new Promise<boolean>((resolve) => {
        start = resolve;
      });
      const opened: Promise<unknown>[] = [];
      const calls = Array.from({ length: 20 }, (_, i) => {
        let isOpen!: () => void;
        const open = new Promise<void>((resolve) => {
          isOpen = resolve;
        });
        const release = i % 2 === 0 ? A : B;
        const answer = withConn('admin', 'platform', async (c) => {
          await c.query('select 1');
          isOpen();
          return (await started) ? answerOf(c.query(ACTIVATE, [release, expected])) : 'not run';
        });
        opened.push(Promise.race([open, answer]));
        return answer.then((v) => ({ release, answer: v }));
      });
      const settled = Promise.allSettled(calls);
      try {
        await Promise.all(opened);
        const given: Given[] = [
          { release: A, state: 'ready' },
          { release: B, state: 'ready' },
          ...(expected ? [{ release: expected, state: 'active' as const }] : []),
        ];
        await committed(given, async (c) => {
          start(true);
          const answers = await Promise.all(calls);
          const won = answers.filter((a) => a.answer !== 'CATALOGUE_CHANGED');
          expect(won).toEqual([{ release: expect.any(String), answer: expected }]);
          const winner = won[0]?.release === A ? A : B;
          expect(await statesOf(c)).toEqual({
            [A]: winner === A ? 'active' : 'ready',
            [B]: winner === B ? 'active' : 'ready',
            ...(expected ? { [expected]: 'old' } : {}),
          });
        });
      } finally {
        start(false);
        await settled;
      }
    },
  );

  it('a release whose files are being given up is not activated: the switch waits, then hears it', async () => {
    const given: Given[] = [
      { release: A, state: 'old', activated: '2026-02-01' },
      { release: B, state: 'old', activated: '2026-03-01' },
      { release: C, state: 'active', activated: '2026-04-01' },
    ];
    await withConn('admin', 'platform', async (admin) => {
      const [own] = await admin.query('select pg_backend_pid() as pid');
      await committed(given, async (c) => {
        await c.query('begin');
        expect(await answerOf(c.query(CLEAN, [A]))).toBe(true);
        const answer = answerOf(admin.query(ACTIVATE, [A, C]));
        await pollUntil(async () => {
          const [row] = await c.query(
            'select exists (select 1 from pg_locks where pid = $1::int and not granted) as waits',
            [own?.pid],
          );
          return row?.waits === true;
        }, 2000);
        await c.query('commit');
        expect(await answer).toBe('CATALOGUE_NOT_READY');
        expect(await statesOf(c)).toEqual({ [A]: 'old+cleaned', [B]: 'old', [C]: 'active' });
      });
    });
  });
});

describe('who may do what', () => {
  const WRITERS: [string, unknown[]][] = [
    [
      PUT,
      [
        '2000-01-01.0',
        VALUES.source,
        'importing',
        VALUES.places,
        VALUES.countries,
        VALUES.measured,
      ],
    ],
    [CLEAN, ['2000-01-01.0']],
  ];
  const run = (role: DbRole, text: string, params: unknown[] = []) =>
    withConn(role, 'platform', (c) => answerOf(c.query(text, params)));

  it('erp_client reads which one is in use, and may run nothing else (42501)', async () => {
    for (const [text, params] of [...WRITERS, [ACTIVATE, ['2000-01-01.0', null]] as const]) {
      expect(await run('client', text, [...params]), text).toBe('42501');
    }
    await committed([{ release: B, state: 'active' }], async () => {
      expect(await run('client', ACTIVE)).toBe(B);
      expect(await platformApi('client').finder_catalogue_active()).toBe(B);
    });
    await committed([{ release: B, state: 'ready' }], async () => {
      expect(await platformApi('client').finder_catalogue_active()).toBe(null);
    });
  });

  it('erp_admin switches, and hears NOT_ALLOWED from the two functions of the import', async () => {
    for (const [text, params] of WRITERS) {
      expect(await run('admin', text, params), text).toBe('NOT_ALLOWED');
    }
    const given: Given[] = [
      { release: A, state: 'active' },
      { release: B, state: 'ready' },
    ];
    await committed(given, async (c) => {
      expect(await run('admin', ACTIVATE, [B, A])).toBe(A);
      expect(await run('admin', ACTIVE)).toBe(B);
      expect(await statesOf(c)).toEqual({ [A]: 'old', [B]: 'active' });
    });
  });

  it('the table: erp_admin and the import only read it, no other role holds anything', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`
        select pg_get_userbyid(t.relowner)::text as owner,
               array(select a.grantee::regrole::text || ' ' || a.privilege_type
                       from aclexplode(t.relacl) a where a.grantee <> t.relowner order by 1) as held
          from pg_class t where t.oid = 'platform.finder_catalogues'::regclass`),
    );
    expect(row).toEqual({
      owner: 'erp_migrator',
      held: ['erp_admin SELECT', 'erp_finder_import SELECT'],
    });
    expect(await run('admin', 'select count(*)::int as v from platform.finder_catalogues')).toEqual(
      expect.any(Number),
    );
    expect(await run('client', 'select release as v from platform.finder_catalogues')).toBe(
      '42501',
    );
    for (const statement of [
      `insert into platform.finder_catalogues (release, source, state)
         values ('2000-01-01.0', 'overture', 'importing')`,
      `update platform.finder_catalogues set state = 'old' where release = '2000-01-01.0'`,
      `delete from platform.finder_catalogues where release = '2000-01-01.0'`,
      'truncate platform.finder_catalogues',
    ]) {
      expect(await run('client', statement), statement).toBe('42501');
      expect(await run('admin', statement), statement).toBe('42501');
    }
  });

  it('the functions: SECURITY DEFINER, owned by erp_migrator, search_path fixed with pg_temp last, only `active` and `in_use` for erp_client', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(`
        select p.proname::text as name, p.prosecdef as definer,
               pg_get_userbyid(p.proowner)::text as owner, p.proconfig as config,
               has_function_privilege('public', p.oid, 'EXECUTE') as public,
               array(select r.rolname::text from pg_roles r
                      where r.rolname like 'erp\\_%' and r.oid <> p.proowner
                        and has_function_privilege(r.oid, p.oid, 'EXECUTE')
                      order by 1) as executors
          from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'platform_api' and p.proname like 'finder\\_catalogue\\_%'
         order by 1`),
    );
    const want = (name: string, executors: string[]) => ({
      name: `finder_catalogue_${name}`,
      definer: true,
      owner: 'erp_migrator',
      config: ['search_path=pg_catalog, platform, pg_temp'],
      public: false,
      executors,
    });
    expect(rows).toEqual([
      want('activate', ['erp_admin']),
      want('active', ['erp_admin', 'erp_client']),
      want('clean', ['erp_admin', 'erp_finder_import']),
      want('in_use', ['erp_admin', 'erp_client']),
      want('put', ['erp_admin', 'erp_finder_import']),
    ]);
  });
});

describe('platform.finder_catalogues itself', () => {
  // A temporary table is found before any schema for a name without one. The search_path of a
  // function is the same whoever calls it, so the owner's session proves it for all four; as
  // erp_client the case CF-1 of packages/server/test/isolation/client-functions.test.ts plants a
  // table of every name.
  it('a temporary table finder_catalogues of the caller stands in for it nowhere', async () => {
    const given: Given[] = [
      { release: A, state: 'old', activated: '2026-02-01' },
      { release: B, state: 'old', activated: '2026-03-01' },
      { release: C, state: 'ready' },
    ];
    await scene(given, async (s) => {
      await s.c.query('create temp table finder_catalogues (like platform.finder_catalogues)');
      await s.c.query(
        `insert into pg_temp.finder_catalogues
         select t.* from platform.finder_catalogues t where t.release = $1::text`,
        [A],
      );
      await s.c.query(
        `update pg_temp.finder_catalogues set release = '2098-01-01.0', state = 'active'`,
      );
      const planted = 'select release, state, cleaned_at from pg_temp.finder_catalogues';
      const before = await s.c.query(planted);
      expect(before).toHaveLength(1);
      // The premise: the bare name is the caller's table.
      expect(await s.c.query('select release from finder_catalogues')).toEqual([
        { release: '2098-01-01.0' },
      ]);

      expect(await answerOf(s.c.query(ACTIVE))).toBe(null);
      expect(await s.activate('2098-01-01.0', null)).toBe('CATALOGUE_NOT_FOUND');
      expect(await s.clean('2098-01-01.0')).toBe(false);
      expect(await s.put(D, 'importing')).toBe('importing');
      expect(await s.activate(C, null)).toBe(null);
      expect(await answerOf(s.c.query(ACTIVE))).toBe(C);
      expect(await s.clean(A)).toBe(true);
      expect(await s.states()).toEqual({
        [A]: 'old+cleaned',
        [B]: 'old',
        [C]: 'active',
        [D]: 'importing',
      });
      expect(await s.c.query(planted)).toEqual(before);
    });
  });

  it('refuses a malformed row and a second active one, whoever writes it', async () => {
    const columns = '(release, source, state, places, countries, measured, cleaned_at)';
    const cases: [string, string, string][] = [
      [
        'a release of another form',
        `('2026-08-19', 'overture', 'ready', 1, '{}', '{}', null)`,
        '23514',
      ],
      ['another source', `('${A}', 'other', 'ready', 1, '{}', '{}', null)`, '23514'],
      ['another state', `('${A}', 'overture', 'cleaned', 1, '{}', '{}', null)`, '23514'],
      ['places below 0', `('${A}', 'overture', 'ready', -1, '{}', '{}', null)`, '23514'],
      ['countries as a list', `('${A}', 'overture', 'ready', 1, '[]', '{}', null)`, '23514'],
      ['measured as a list', `('${A}', 'overture', 'ready', 1, '{}', '[]', null)`, '23514'],
      ['cleaned and in use', `('${A}', 'overture', 'active', 1, '{}', '{}', now())`, '23514'],
      ['a second one in use', `('${A}', 'overture', 'active', 1, '{}', '{}', null)`, '23505'],
      ['a release twice', `('${B}', 'overture', 'ready', 1, '{}', '{}', null)`, '23505'],
    ];
    await scene([{ release: B, state: 'active' }], async (s) => {
      for (const [what, values, code] of cases) {
        await s.c.query('savepoint bad_row');
        const answer = await answerOf(
          s.c.query(`insert into platform.finder_catalogues ${columns} values ${values}`),
        );
        expect(answer, what).toBe(code);
        await s.c.query('rollback to savepoint bad_row');
      }
      expect(await s.states()).toEqual({ [B]: 'active' });
    });
  });
});

describe('holdFinderCatalogue', () => {
  it('saves the rows and puts them back, every time to the microsecond', async () => {
    const given: Given[] = [
      { release: A, state: 'old' },
      { release: B, state: 'active' },
      { release: C, state: 'importing', cleaned: true },
    ];
    await scene(given, async (s) => {
      const rows = () =>
        s.c.query('select to_jsonb(t) as row from platform.finder_catalogues t order by release');
      const before = await rows();
      expect(before).toHaveLength(3);
      const saved = await savedRows(s.c);
      expect(await s.activate(A, B)).toBe(B);
      expect(await s.put(D, 'importing')).toBe('importing');
      expect(await rows()).not.toEqual(before);
      await writeSavedRows(s.c, saved);
      expect(await rows()).toEqual(before);
    });
  });

  it('lets one test in at a time', async () => {
    const order: string[] = [];
    const first = await holdFinderCatalogue();
    const second = holdFinderCatalogue().then((hold) => {
      order.push('second in');
      return hold;
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      order.push('first out');
    } finally {
      await first.release();
      await (await second).release();
    }
    expect(order).toEqual(['first out', 'second in']);
  });
});
