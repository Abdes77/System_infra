// The tables of what the AI proposes to test (TAB4S02a): `experiment_proposals` in schema `platform`
// (4330) and in schema `tenant` (4331), and the two platform tables of what the questions cost and
// whether they may be asked. Each check refuses a value that breaks only it; a subject has one
// unanswered proposal, also when two are written at once; the client role reaches nothing in
// schema `platform` and nothing of another tenant.
//
// Every test file of the database shares the settings, the use and the platform's proposals, so all
// this file writes there is rolled back. Two writers at once need a commit: the winner in schema
// `platform` is one row of a kind nobody registers, removed by its id and never read.
import { describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import * as drizzlePlatform from '../src/schema/platform.ts';
import { newTenantId, purgeTenant, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, inTenant } from './contract/support.ts';
import {
  appOf,
  attempt,
  brokenOf,
  checksOf,
  codeOf,
  expectDefined,
  type Home,
  homesOf,
  inHome,
  insert,
  insertText,
  rightsOf,
  shapeOf,
  update,
} from './experiment-homes.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const PROPOSALS = 'experiment_proposals';
const USE = 'experiment_ai_use';
const SETTINGS = 'experiment_ai_settings';
type Table = typeof PROPOSALS | typeof USE | typeof SETTINGS;

const homes = homesOf<Table>([PROPOSALS], [USE, SETTINGS]);
const tenantHomes = homes.filter((h) => h.schema === 'tenant');
const platformHome = homes[0] as Home<Table>;

const STATES = [
  'due',
  'asking',
  'written',
  'refused',
  'too_few',
  'waits',
  'started',
  'declined',
] as const;
const UNANSWERED = ['due', 'asking', 'written', 'waits'] as const;
const NOW = '2026-01-02T10:00:00Z';

/** What makes the factory's written proposal one in `state`. */
function inState(state: string): JsonObject {
  if (state === 'due') return { state, asked_at: null };
  if (state === 'asking') return { state, holder: newId(), lease_until: NOW };
  if (state === 'waits') return { state, test_id: newId(), test_rev: 1, waits_since: NOW };
  if (state === 'started') return { state, test_id: newId() };
  return { state };
}

/** A valid row of `table` in `home`, with `over` set on it. */
function rowOf(home: Home<Table>, table: Table, tenant: string, over: JsonObject = {}): JsonObject {
  if (table === USE) return { month: '2026-01', kind: 'test.kind', scope: 'platform', ...over };
  if (table === SETTINGS) return { id: 'one', ...over };
  const { tenant_id, ...row } = tenantRows[PROPOSALS]?.(tenant).row ?? {};
  return home.schema === 'tenant' ? { tenant_id, ...row, ...over } : { ...row, ...over };
}

/** The hash of a version nobody proposed before. */
const newHash = () => newId().replaceAll('-', '').repeat(2);

const A: JsonObject = { key: 'a', ref: 'now', content: { text: 'A' } };
const B: JsonObject = { key: 'b', ref: null, content: { text: 'B' } };
/** The codes of a floor and a cap for each of 20 currencies, and two more: 42. */
const LIMITS = [
  ...Array.from({ length: 20 }, (_, i) => `C${String.fromCharCode(65 + i)}X`).flatMap((c) => [
    `price_floor:${c}`,
    `price_cap:${c}`,
  ]),
  'by_staff',
  'rest',
];
/** 51 good codes that PostgreSQL writes as a list of `octets` octets (4,053 to 4,132). */
const codesOf = (octets: number) => [
  ...Array.from({ length: 50 }, () => 'c'.repeat(80)),
  'c'.repeat(octets - 4052),
];

/** Per check, the values that break it and no other check of the table. */
const BAD: Record<Table, Record<string, [string, JsonObject][]>> = {
  experiment_proposals: {
    experiment_proposals_kind_check: [
      ['a kind with a capital', { kind: 'Kind' }],
      ['a kind that starts with a digit', { kind: '1kind' }],
      ['a kind that ends in a newline', { kind: 'kind\n' }],
      ['an empty kind', { kind: '' }],
    ],
    experiment_proposals_kind_len: [['a kind of 81 characters', { kind: 'k'.repeat(81) }]],
    experiment_proposals_subject_len: [
      ['an empty subject', { subject: '' }],
      ['a subject of 201 characters', { subject: 's'.repeat(201) }],
    ],
    experiment_proposals_state_check: [['a state of a test', { state: 'running' }]],
    experiment_proposals_sha256_check: [
      ['63 digits', { sha256: 'a'.repeat(63) }],
      ['65 digits', { sha256: 'a'.repeat(65) }],
      ['a capital', { sha256: 'A'.repeat(64) }],
      ['a letter that is no digit', { sha256: 'g'.repeat(64) }],
    ],
    experiment_proposals_versions_check: [
      ['versions that are no list', { versions: { a: A, b: B } }],
      ['no version', { versions: [] }],
      ['one version', { versions: [A] }],
      ['three versions', { versions: [A, B, B] }],
      ['a version that is a text', { versions: [A, 'b'] }],
      ['a version that is a list', { versions: [A, []] }],
      ['a version that is null', { versions: [A, null] }],
    ],
    experiment_proposals_version_check: STATES.filter(
      (s) => !['due', 'asking', 'refused'].includes(s),
    ).flatMap((s): [string, JsonObject][] => [
      [`a ${s} one without a hash`, { ...inState(s), sha256: null }],
      [`a ${s} one without its versions`, { ...inState(s), versions: null }],
      [`a ${s} one without either`, { ...inState(s), sha256: null, versions: null }],
    ]),
    experiment_proposals_reason_len: [
      ['a reason of 1,001 characters', { reason: 'r'.repeat(1001) }],
    ],
    experiment_proposals_codes_check: [
      ['an empty code', { codes: [''] }],
      ['an empty code after a good one', { codes: ['shape', ''] }],
      ['a code that is missing', { codes: ['shape', null] }],
      ['a code that starts with a capital', { codes: ['Shape'] }],
      ['a code that starts with a digit', { codes: ['1shape'] }],
      ['a code of 81 characters', { codes: ['c'.repeat(81)] }],
      ['a code with a space', { codes: ['too few'] }],
      ['a code with a comma', { codes: ['shape,lost'] }],
      ['a code with a newline', { codes: ['shape\n'] }],
      ['a code with a hyphen', { codes: ['too-few'] }],
      ['a code with a quote', { codes: ['shape"'] }],
      ['a code with a brace', { codes: ['shape}'] }],
      ['a bad code after a good one', { codes: ['shape', 'Lost'] }],
      ['a list of lists', { codes: [['shape'], ['lost']] }],
    ],
    experiment_proposals_codes_len: [['a list of 4,097 octets', { codes: codesOf(4097) }]],
    experiment_proposals_use_check: [
      ['-1 requests', { requests: -1 }],
      ['-1 tokens in', { input_tokens: -1 }],
      ['-1 tokens out', { output_tokens: -1 }],
      ['a cost of -1', { cost_micro_usd: -1 }],
    ],
    experiment_proposals_asked_check: [
      ['a due one that was asked', { state: 'due' }],
      ...STATES.filter((s) => s !== 'due').map((s): [string, JsonObject] => [
        `a ${s} one that was not asked`,
        { ...inState(s), asked_at: null },
      ]),
    ],
    experiment_proposals_holder_check: [
      ['an asking one that nobody holds', { ...inState('asking'), holder: null }],
      ...STATES.filter((s) => s !== 'asking').map((s): [string, JsonObject] => [
        `a ${s} one that somebody holds`,
        { ...inState(s), holder: newId() },
      ]),
    ],
    experiment_proposals_lease_check: [
      ['an asking one without an end of the lease', { ...inState('asking'), lease_until: null }],
      ...STATES.filter((s) => s !== 'asking').map((s): [string, JsonObject] => [
        `a ${s} one with a lease`,
        { ...inState(s), lease_until: NOW },
      ]),
    ],
    experiment_proposals_test_check: [
      ['a waiting one without a test', { ...inState('waits'), test_id: null }],
      ['a started one without a test', { ...inState('started'), test_id: null }],
    ],
    experiment_proposals_test_rev_check: [
      ['a waiting one without the rev staff saw', { ...inState('waits'), test_rev: null }],
    ],
    experiment_proposals_waits_since_check: [
      ['a waiting one without its begin', { ...inState('waits'), waits_since: null }],
      ...STATES.filter((s) => s !== 'waits').map((s): [string, JsonObject] => [
        `a ${s} one that waits`,
        { ...inState(s), waits_since: NOW },
      ]),
    ],
    experiment_proposals_enter_after_check: STATES.filter((s) => s !== 'written').map((s) => [
      `a ${s} one that is entered later`,
      { ...inState(s), enter_after: NOW },
    ]),
  },
  experiment_ai_use: {
    experiment_ai_use_month_check: [
      ['a day', { month: '2026-01-01' }],
      ['month 00', { month: '2026-00' }],
      ['month 13', { month: '2026-13' }],
      ['a month of one digit', { month: '2026-1' }],
      ['a month with a newline', { month: '2026-01\n' }],
    ],
    experiment_ai_use_kind_check: [['a kind with a capital', { kind: 'Kind' }]],
    experiment_ai_use_kind_len: [['a kind of 81 characters', { kind: 'k'.repeat(81) }]],
    experiment_ai_use_scope_check: [['an unknown scope', { scope: 'staff' }]],
    experiment_ai_use_numbers_check: [
      ['-1 calls', { calls: -1 }],
      ['-1 tokens in', { input_tokens: -1 }],
      ['-1 tokens out', { output_tokens: -1 }],
      ['a cost of -1', { cost_micro_usd: -1 }],
    ],
  },
  experiment_ai_settings: {
    experiment_ai_settings_one_check: [['a second row', { id: 'two' }]],
    experiment_ai_settings_month_most_check: [
      ['less than nothing', { month_most_micro_usd: -1 }],
      ['more than 10,000 dollars', { month_most_micro_usd: 10_000_000_001 }],
    ],
  },
};

const BIG = 9_000_000_000_000;
/** Per table, the values at the limits of its checks. */
const GOOD: Record<Table, JsonObject[]> = {
  experiment_proposals: [
    ...STATES.map(inState),
    { kind: 'k'.repeat(80), subject: 's'.repeat(200), reason: 'r'.repeat(1000) },
    { kind: 'a1_.:', subject: '\u{1f600}'.repeat(200), reason: '\u{1f600}'.repeat(1000) },
    // Without a version that fits: not asked yet, being asked, or refused.
    ...['due', 'asking', 'refused'].map((s) => ({
      ...inState(s),
      sha256: null,
      versions: null,
      reason: null,
      codes: [],
    })),
    { sha256: '0123456789abcdef'.repeat(4), versions: [A, { ...B, ref: 'new' }] },
    // The code of a limit per currency has capitals (story PS04).
    { codes: ['price_floor:EUR', 'a', 'a1_.:Z', 'c'.repeat(80)] },
    { codes: LIMITS },
    { codes: codesOf(4096) },
    { requests: 2, input_tokens: 2_147_483_647, output_tokens: 4096, cost_micro_usd: BIG },
    { model: 'model', forecast: { days: 30 }, amounts: { EUR: 1 }, decided_by: newId() },
    { enter_after: NOW },
    { ...inState('refused'), test_id: newId(), test_rev: 3 },
    { ...inState('started'), test_rev: 3 },
  ],
  experiment_ai_use: [
    { month: '2026-12', kind: 'k'.repeat(80), scope: 'tenant' },
    { month: '2026-09', calls: BIG, input_tokens: BIG, output_tokens: BIG, cost_micro_usd: BIG },
  ],
  experiment_ai_settings: [
    { on: false, month_most_micro_usd: 0, rev: 2 },
    { on: true, month_most_micro_usd: 10_000_000_000 },
  ],
};

describe.each(homes)('the checks of the proposal tables in $name', (home) => {
  it.each(home.tables)('%s: each refuses the values that break only it', async (table) => {
    const tenant = newTenantId();
    await inHome(home, appOf(home), tenant, async (c) => {
      const checks = await checksOf(c, home, table);
      expect(Object.keys(BAD[table]).sort(), 'every check has a case').toEqual(
        checks.map((x) => x.name).sort(),
      );
      for (const [name, bad] of Object.entries(BAD[table])) {
        for (const [what, over] of bad) {
          const row = rowOf(home, table, tenant, over);
          expect(await brokenOf(c, home, table, checks, row), what).toBe(name);
          expect(await insert(c, home, table, row), what).toBe(`${CHECK} ${name}`);
        }
      }
    });
  });

  it.each(home.tables)('%s: they accept the values at their limits', async (table) => {
    const tenant = newTenantId();
    for (const role of home.apps) {
      await inHome(home, role, tenant, async (c) => {
        for (const over of GOOD[table]) {
          // The one row of the settings is there: it takes the values by a change.
          const got =
            table === SETTINGS
              ? await attempt(
                  c,
                  `update platform.${SETTINGS} t
                      set "on" = r."on", month_most_micro_usd = r.month_most_micro_usd
                     from jsonb_populate_record(null::platform.${SETTINGS}, $1::text::jsonb) r
                    where t.id = 'one'`,
                  [JSON.stringify(over)],
                )
              : await insert(c, home, table, rowOf(home, table, tenant, over));
          expect(got, `${role}: ${JSON.stringify(over).slice(0, 80)}`).toBe(1);
        }
      });
    }
  });

  it('a proposal of which only the first facts are known gets the defaults', async () => {
    const tenant = newTenantId();
    await inHome(home, appOf(home), tenant, async (c) => {
      const id = newId();
      const row: JsonObject = { id, kind: 'test.kind', subject: newId(), state: 'due' };
      if (home.schema === 'tenant') row.tenant_id = tenant;
      expect(await insert(c, home, PROPOSALS, row)).toBe(1);
      const [got] = await c.query<{ r: JsonObject }>(
        `select to_jsonb(t) as r from ${home.schema}.${PROPOSALS} t where t.id = $1::uuid`,
        [id],
      );
      const { at, updated_at, ...rest } = got?.r ?? {};
      expect(at).toEqual(expect.any(String));
      expect(updated_at).toBe(at);
      const known = { ...row, codes: [], rev: 1 };
      const zero = { requests: 0, input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 };
      expect(Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null))).toEqual({
        ...known,
        ...zero,
      });
    });
  });
});

describe.each(homes)('one unanswered proposal per subject in $name', (home) => {
  const add = (c: SqlRunner, tenant: string, over: JsonObject) =>
    insert(c, home, PROPOSALS, rowOf(home, PROPOSALS, tenant, over));
  const busy = `${UNIQUE} experiment_proposals_unanswered_idx`;
  const pairs = UNANSWERED.flatMap((a) => UNANSWERED.map((b) => [a, b] as const));

  it.each(pairs)('a %s one refuses a second one that is %s', async (first, second) => {
    const tenant = newTenantId();
    const thing = { kind: 'test.kind', subject: newId() };
    // A version of its own each, so that only the rule of the unanswered ones can refuse it.
    const one = (state: string, over: JsonObject = {}) => ({
      ...thing,
      sha256: newHash(),
      ...inState(state),
      ...over,
    });
    await inHome(home, appOf(home), tenant, async (c) => {
      expect(await add(c, tenant, one(first))).toBe(1);
      expect(await add(c, tenant, one(second))).toBe(busy);
      // Another kind or another subject is another thing to test.
      expect(await add(c, tenant, one(second, { kind: 'test.other' }))).toBe(1);
      expect(await add(c, tenant, one(second, { subject: newId() }))).toBe(1);
      // The answered ones of the subject may be as many as you like, and none comes back beside it.
      for (const state of ['refused', 'too_few', 'started', 'declined', 'refused']) {
        expect(await add(c, tenant, one(state)), state).toBe(1);
      }
      const few = rowOf(home, PROPOSALS, tenant, one('too_few'));
      expect(await insert(c, home, PROPOSALS, few)).toBe(1);
      expect(await update(c, home, PROPOSALS, few.id, inState('waits'))).toBe(busy);
    });
  });

  it('a version is proposed once for a subject, whatever became of it', async () => {
    const tenant = newTenantId();
    const same = { subject: newId(), sha256: 'b'.repeat(64) };
    const tried = `${UNIQUE} experiment_proposals_sha256_key`;
    await inHome(home, appOf(home), tenant, async (c) => {
      expect(await add(c, tenant, { ...same, ...inState('declined') })).toBe(1);
      for (const state of STATES) {
        expect(await add(c, tenant, { ...same, ...inState(state) }), state).toBe(tried);
      }
      expect(await add(c, tenant, { ...same, sha256: 'c'.repeat(64) })).toBe(1);
      expect(await add(c, tenant, { ...same, kind: 'test.other' })).toBe(1);
      expect(await add(c, tenant, { ...same, subject: newId() })).toBe(1);
      // Without a version that fits: as many as were refused.
      for (let i = 0; i < 2; i += 1) {
        expect(await add(c, tenant, { ...same, ...inState('refused'), sha256: null })).toBe(1);
      }
    });
  });

  it('a test belongs to one proposal; proposals without a test are as many as you like', async () => {
    const tenant = newTenantId();
    const test = { test_id: newId() };
    await inHome(home, appOf(home), tenant, async (c) => {
      expect(await add(c, tenant, { ...inState('started'), ...test })).toBe(1);
      for (const state of ['started', 'waits', 'declined']) {
        expect(await add(c, tenant, { ...inState(state), ...test }), state).toBe(
          `${UNIQUE} experiment_proposals_test_idx`,
        );
      }
      expect(await add(c, tenant, inState('started'))).toBe(1);
      expect(await add(c, tenant, { test_id: null })).toBe(1);
      expect(await add(c, tenant, { test_id: null })).toBe(1);
    });
  });

  it('of two written at once one wins', async () => {
    const tenant = newTenantId();
    const same = { kind: 'test.at_once', subject: newId(), sha256: null, ...inState('due') };
    const rows = [same, same].map((over) => rowOf(home, PROPOSALS, tenant, over));
    const role = appOf(home);
    const asWriter = <T>(fn: (c: SqlRunner, pid: number) => Promise<T>) =>
      withConn(role, home.target, async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
        const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
        return fn(c, own?.pid ?? 0);
      });
    try {
      await asWriter((one, onePid) =>
        asWriter(async (two, twoPid) => {
          const write = (c: SqlRunner, row?: JsonObject): Promise<string> =>
            c.query(insertText(home, PROPOSALS, row ?? {}), [JSON.stringify(row)]).then(
              () => 'written',
              (e: unknown) => codeOf(e),
            );
          const answers = [write(one, rows[0]), write(two, rows[1])] as const;
          const first = await Promise.race(
            answers.map((answer, i) => answer.then((said) => ({ i, said }))),
          );
          expect(first.said).toBe('written');
          const [winner, winnerPid, loserPid] =
            first.i === 0 ? [one, onePid, twoPid] : [two, twoPid, onePid];
          // The other waits for the first to say whether it stays.
          await expect
            .poll(
              () =>
                withConn('migrator', home.target, async (c) => {
                  const [row] = await c.query<{ waits: boolean }>(
                    'select $1::int = any (pg_blocking_pids($2::int)) as waits',
                    [winnerPid, loserPid],
                  );
                  return row?.waits;
                }),
              { timeout: 20_000, interval: 20 },
            )
            .toBe(true);
          await winner.query('commit');
          expect(await answers[1 - first.i]).toBe(busy);
          await (first.i === 0 ? two : one).query('rollback');
        }),
      );
    } finally {
      if (home.schema === 'tenant') await purgeTenant(tenant);
      else {
        // The right erp_admin has for exactly this: a row that was due and never asked.
        await withConn('admin', 'platform', (c) =>
          c.query(`delete from platform.${PROPOSALS} where id = any ($1::uuid[])`, [
            rows.map((r) => r.id),
          ]),
        );
      }
    }
  });
});

it.each(tenantHomes)('another tenant has its own subjects and tests in $name', async (home) => {
  const same = { subject: newId(), ...inState('waits') };
  const [a, b] = [newTenantId(), newTenantId()];
  await inHome(home, 'migrator', a, async (c) => {
    expect(await insert(c, home, PROPOSALS, rowOf(home, PROPOSALS, a, same))).toBe(1);
    await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
    expect(await insert(c, home, PROPOSALS, rowOf(home, PROPOSALS, b, same))).toBe(1);
  });
});

describe('what the questions cost and whether they may be asked', () => {
  it('has one row per month and kind, which starts at nothing', async () => {
    await inHome(platformHome, 'admin', newTenantId(), async (c) => {
      const row = rowOf(platformHome, USE, '', { kind: 'test.use' });
      expect(await insert(c, platformHome, USE, row)).toBe(1);
      expect(await insert(c, platformHome, USE, { ...row, scope: 'tenant' })).toBe(
        `${UNIQUE} experiment_ai_use_pkey`,
      );
      expect(await insert(c, platformHome, USE, { ...row, month: '2026-02' })).toBe(1);
      expect(await insert(c, platformHome, USE, { ...row, kind: 'test.use_2' })).toBe(1);
      const [got] = await c.query<{ r: JsonObject }>(
        `select to_jsonb(t) as r from platform.${USE} t where t.month = $1 and t.kind = $2`,
        [row.month, row.kind],
      );
      const zero = { calls: 0, input_tokens: 0, output_tokens: 0, cost_micro_usd: 0 };
      expect(got?.r).toEqual({ ...row, ...zero });
    });
  });

  it('has the one row of the settings from the migration, and no second one', async () => {
    await inHome(platformHome, 'admin', newTenantId(), async (c) => {
      expect(await c.query(`select id from platform.${SETTINGS}`)).toEqual([{ id: 'one' }]);
      expect(await insert(c, platformHome, SETTINGS, { id: 'one' })).toBe(
        `${UNIQUE} experiment_ai_settings_pkey`,
      );
    });
  });

  it('starts switched on, with 50 dollars a month', async () => {
    // The owner of the table puts a new row in the place of the one that others may have changed.
    await inHome(platformHome, 'migrator', newTenantId(), async (c) => {
      expect(await attempt(c, `delete from platform.${SETTINGS}`, [])).toBe(1);
      const [row] = await c.query(
        `insert into platform.${SETTINGS} as t (id) values ('one')
         returning "on", month_most_micro_usd::float8 as most, rev, updated_at = now() as fresh`,
      );
      expect(row).toEqual({ on: true, most: 50_000_000, rev: 1, fresh: true });
    });
  });
});

describe('who reaches the proposals', () => {
  it.each(platformHome.tables)(
    'TAB4 attack 3: the client role reads and writes nothing of platform.%s',
    async (table) => {
      const [first] = await withConn('migrator', 'platform', (c) =>
        c.query<{ name: string }>(
          `select attname::text as name from pg_attribute
            where attrelid = $1::regclass and attnum = 1`,
          [`platform.${table}`],
        ),
      );
      await inTenant('client', 'platform', newTenantId(), async (c) => {
        for (const text of [
          `select count(*)::int as n from platform.${table}`,
          `select ${first?.name} from platform.${table}`,
          `select 1 as n from platform.${table} for update`,
          `insert into platform.${table} default values`,
          `update platform.${table} set ${first?.name} = ${first?.name}`,
          `delete from platform.${table}`,
          `truncate platform.${table}`,
          `copy platform.${table} to stdout`,
        ]) {
          expect(await countOrCode(c, text), text).toBe(DENIED);
        }
      });
    },
  );

  it('TAB4 attack 3: no function of the platform names one of the three tables', async () => {
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select p.oid::regprocedure::text as name from pg_proc p
          join pg_namespace n on n.oid = p.pronamespace
         where n.nspname in ('platform', 'platform_api')
           and p.prosrc ~ 'experiment_(proposals|ai_use|ai_settings)'`,
      ),
    );
    expect(rows).toEqual([]);
  });

  it.each(tenantHomes)(
    'TAB4 attack 3: a proposal is not seen, changed or moved by another tenant, in $name',
    async (home) => {
      const [a, b] = [newTenantId(), newTenantId()];
      const rows = new Map([a, b].map((t) => [t, rowOf(home, PROPOSALS, t)]));
      const [ofA, ofB] = [rows.get(a)?.id, rows.get(b)?.id];
      const seen = (role: DbRole, tenant: string) =>
        inHome(home, role, tenant, async (c) =>
          (
            await c.query<{ id: string }>(
              `select id from tenant.${PROPOSALS} where id = any ($1::uuid[])`,
              [[ofA, ofB]],
            )
          ).map((r) => r.id),
        );
      const table = `tenant.${PROPOSALS}`;
      try {
        for (const [tenant, row] of rows) {
          await inTenant(
            'client',
            home.target,
            tenant,
            async (c) => expect(await insert(c, home, PROPOSALS, row)).toBe(1),
            true,
          );
        }
        for (const role of home.apps) {
          expect(await seen(role, a), role).toEqual([ofA]);
          expect(await seen(role, b), role).toEqual([ofB]);
          expect(await seen(role, newTenantId()), role).toEqual([]);
          await inHome(home, role, b, async (c) => {
            const reach = (text: string, params: unknown[]) => attempt(c, text, params);
            const change = `update ${table} set reason = 'forged' where id = $1::uuid`;
            expect(await reach(change, [ofA]), role).toBe(0);
            expect(await reach(change, [ofB]), role).toBe(1);
            // Neither its own row to another tenant nor that tenant's row to itself.
            const move = `update ${table} set tenant_id = $1::uuid where id = $2::uuid`;
            expect(await reach(move, [a, ofB]), role).toBe(DENIED);
            expect(await reach(move, [b, ofA]), role).toBe(0);
            // A row that names another tenant is refused, not stored.
            expect(await insert(c, home, PROPOSALS, rowOf(home, PROPOSALS, a)), role).toBe(DENIED);
            // Nobody deletes a proposal, its own neither.
            const remove = `delete from ${table} where id = $1::uuid`;
            for (const id of [ofA, ofB]) expect(await reach(remove, [id]), role).toBe(DENIED);
          });
        }
        await purgeTenant(a);
        expect(await seen('admin', a)).toEqual([]);
        expect(await seen('admin', b)).toEqual([ofB]);
      } finally {
        for (const tenant of [a, b]) await purgeTenant(tenant);
      }
    },
  );

  it.each(homes)('the rights are the ones of the design in $name', async (home) => {
    const rows = await rightsOf(home);
    const held = (t: string, role: string) => {
      if (home.schema === 'platform' && role === 'erp_client') return '';
      const some = 'select,insert,update';
      return home.schema === 'platform' && t === PROPOSALS ? `${some},delete` : some;
    };
    expect(rows).toHaveLength(home.tables.length * 2);
    for (const { t, role, verbs } of rows) expect(verbs, `${role} on ${t}`).toBe(held(t, role));
  });
});

describe('the shape of the proposal tables', () => {
  it('is the same in both homes, but for the tenant', async () => {
    const [platform, ...tenants] = await Promise.all(
      homes.map((home) => shapeOf({ ...home, tables: [PROPOSALS] })),
    );
    if (!platform) throw new Error('no platform home');
    const plain = (rows: { name: string; def: string }[]) =>
      rows.filter((r) => r.name !== 'tenant_id').map((r) => `${r.name} ${r.def}`);
    const checks = (s: typeof platform) => s.constraints.filter((o) => o.kind === 'c');
    for (const tenant of tenants) {
      expect(plain(tenant.columns)).toEqual(plain(platform.columns));
      expect(plain(checks(tenant))).toEqual(plain(checks(platform)));
      expect(tenant.columns[0]?.name).toBe('tenant_id');
    }
  });

  it('has the keys and indexes of the design and no foreign key', async () => {
    const open =
      "WHERE (state = ANY (ARRAY['due'::text, 'asking'::text, 'written'::text, 'waits'::text]))";
    const proposals = (k: string) => ({
      experiment_proposals_pkey: `(${k}id)`,
      experiment_proposals_sha256_key: `(${k}kind, subject, sha256)`,
      experiment_proposals_test_idx: `(${k}test_id) WHERE (test_id IS NOT NULL)`,
      experiment_proposals_unanswered_idx: `(${k}kind, subject) ${open}`,
    });
    const wanted = {
      tenant: proposals('tenant_id, '),
      platform: {
        ...proposals(''),
        experiment_ai_use_pkey: '(month, kind)',
        experiment_ai_settings_pkey: '(id)',
      },
    };
    for (const home of homes) {
      const { indexes, constraints } = await shapeOf(home);
      expect(
        Object.fromEntries(indexes.map((x) => [x.name, x.def.replace(/^.* USING btree /, '')])),
        home.name,
      ).toEqual(wanted[home.schema]);
      expect(indexes.filter((x) => !x.def.startsWith('CREATE UNIQUE'))).toEqual([]);
      expect(constraints.filter((o) => o.kind === 'f')).toEqual([]);
    }
  });

  // The definitions of schema `tenant` are compared with the catalog by tenant/base-tables.test.ts.
  it('is what the Drizzle definitions of schema platform say', async () => {
    await expectDefined(platformHome, drizzlePlatform);
  });

  it('the table of the platform says that it holds no word of a tenant', async () => {
    const [row] = await withConn('migrator', 'platform', (c) =>
      c.query(`select obj_description('platform.${PROPOSALS}'::regclass, 'pg_class') as said`),
    );
    expect(row?.said).toMatch(/^Platform kinds only, a tenant's words never/);
  });
});
