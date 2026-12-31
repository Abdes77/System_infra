// The platform tables of automations and their three functions (TSI1S03, docs/design/part-44.md
// sections 6 and 7, autobuild/archive/TSI1/steps/TSI1-contract.md A and B): `platform.automations`, its
// versions, events and switches of migration 4400, `platform.automation_totals` and
// `platform_api.automation_state`, `automation_content` and `automation_totals_put` of 4401. Each
// check refuses a bad row; erp_admin may not change a version's content nor an event; erp_client
// has no privilege on a table; no text of a tenant passes `automation_totals_put`.
//
// The rows belong to no tenant and every test worker shares one database, so each case uses a
// made-up key of its own and removes nothing. The cases of the state write the switch `all` and
// run in a platform database of their own (`createScratch`).
import { randomBytes } from 'node:crypto';
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AutomationFigureTotal,
  type AutomationTotals,
  type DbRole,
  PlatformApiError,
  type Row,
} from '../src/contract.ts';
import type { Env } from '../src/env.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import {
  automationEvents,
  automationSwitches,
  automations,
  automationTotals,
  automationVersions,
} from '../src/schema/platform.ts';
import { createTestTenant, newTenantId, withConn, withTempObjects } from '../src/testing.ts';
import { createScratch, dropScratch, envFor, SCRATCH_TIMEOUT_MS } from './registry/scratch.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN_KEY = '23503';
const NOT_NULL = '23502';
const DENIED = '42501';
const ZERO = '00000000-0000-0000-0000-000000000000';
const DEFINITIONS: Record<string, PgTable> = {
  automations,
  automation_versions: automationVersions,
  automation_events: automationEvents,
  automation_switches: automationSwitches,
  automation_totals: automationTotals,
};
const TABLES = Object.keys(DEFINITIONS);

const pa = (role: DbRole = 'client', env?: Env) => platformApi(role, env);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator', env?: Env) =>
  withConn(role, 'platform', (c) => c.query(text, params), env);
/** The PlatformApiError code a call fails with, the SQLSTATE of another error, or 'resolved'. */
const failure = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'resolved',
    (e: unknown) =>
      e instanceof PlatformApiError ? e.code : String((e as { code?: unknown }).code ?? e),
  );
/** A made-up key: `t<16 random letters>.unit`. */
const newKey = (): string =>
  `t${[...randomBytes(16)].map((b) => String.fromCharCode(97 + (b % 26))).join('')}.unit`;
const newSha = (): string => randomBytes(32).toString('hex');

/** Inserts one row; every column is quoted (`freeze` is a key word of SQL). */
async function insert(table: string, row: Row, role: DbRole = 'migrator', env?: Env) {
  const names = Object.keys(row);
  const values = names.map((n) => {
    const v = row[n];
    return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
  });
  await sql(
    `insert into platform.${table} (${names.map((n) => `"${n}"`).join(', ')})
     values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
    values,
    role,
    env,
  );
}

const versionRow = (key: string, number: number, over: Row = {}): Row => ({
  key,
  number,
  origin: 'code',
  format: 1,
  content: { text: `version ${number}` },
  sha256: newSha(),
  state: 'in_use',
  ...over,
});
/** An automation with version 1 in use. */
async function plant(key = newKey(), env?: Env): Promise<string> {
  await insert('automations', { key, in_use: 1, base: 1 }, 'migrator', env);
  await insert('automation_versions', versionRow(key, 1), 'migrator', env);
  return key;
}
const totalsRow = (key: string, over: Row = {}): Row => ({
  key,
  number: 1,
  trial_id: ZERO,
  stage: 0,
  tenant_id: newTenantId(),
  day: '2026-12-01',
  seq: 1,
  units: 1,
  counted: 1,
  runs: 1,
  failures: 0,
  touches: 0,
  mosts: 0,
  quiet: {},
  figures: {},
  ...over,
});
/** Each named change of the good row is refused with its code; the good row itself is taken. */
async function refuses(table: string, good: () => Row, bad: Record<string, [Row, string]>) {
  const outcomes: Record<string, string> = {};
  const expected: Record<string, string> = {};
  for (const [name, [over, code]] of Object.entries(bad)) {
    outcomes[name] = await failure(insert(table, { ...good(), ...over }));
    expected[name] = code;
  }
  expect(outcomes).toEqual(expected);
  expect(await failure(insert(table, good()))).toBe('resolved');
}

/** The keys no table takes, by what is wrong with them. */
const BAD_KEYS: Record<string, [Row, string]> = Object.fromEntries(
  Object.entries({
    'a key without a dot': 'knowledge',
    'a key with a capital': 'Knowledge.extract',
    'a key with a space': 'knowledge.ex tract',
    'a key with a digit': 'knowledge.extract2',
    'a key with a line after it': 'knowledge.extract\n',
    'a key of 61 characters': `a.${'b'.repeat(59)}`,
  }).map(([name, key]) => [name, [{ key }, CHECK]]),
);

// ---------- 4400: the tables ----------

describe('the tables of automations', () => {
  it('are the tables that schema/platform.ts describes: columns, types and null', async () => {
    for (const [name, definition] of Object.entries(DEFINITIONS)) {
      const real = await sql(
        `select a.attname::text as name, format_type(a.atttypid, a.atttypmod) as type,
                a.attnotnull as "notNull"
           from pg_attribute a
          where a.attrelid = $1::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum`,
        [`platform.${name}`],
      );
      const described = getTableConfig(definition).columns.map((c) => ({
        name: c.name,
        type: c.getSQLType(),
        notNull: c.notNull,
      }));
      expect(described, name).toEqual(real);
      const checks = await sql(
        `select conname::text as name from pg_constraint
          where conrelid = $1::regclass and contype = 'c' order by 1`,
        [`platform.${name}`],
      );
      expect(
        getTableConfig(definition)
          .checks.map((c) => c.name)
          .sort(),
        name,
      ).toEqual(checks.map((c) => c.name));
    }
  });

  it('platform.automations refuses a bad row', async () => {
    await refuses('automations', () => ({ key: newKey(), base_seen: newSha() }), {
      ...BAD_KEYS,
      'an empty key': [{ key: '' }, CHECK],
      'no key': [{ key: null }, NOT_NULL],
      'in_use 0': [{ in_use: 0 }, CHECK],
      'previous 0': [{ in_use: 1, previous: 0 }, CHECK],
      'base 0': [{ base: 0 }, CHECK],
      'burst_least below 0': [{ burst_least: -1 }, CHECK],
      'burst_put_in_use below 0': [{ burst_put_in_use: -1 }, CHECK],
      'burst_returned below 0': [{ burst_returned: -1 }, CHECK],
      'an obstacle of 501 characters': [{ obstacle: 'x'.repeat(501) }, CHECK],
      'base_seen of 63 characters': [{ base_seen: 'a'.repeat(63) }, CHECK],
      'base_seen in capitals': [{ base_seen: 'A'.repeat(64) }, CHECK],
      'rev below 0': [{ rev: -1 }, CHECK],
    });
    const longest = `${newKey().slice(0, 17)}.${'b'.repeat(42)}`;
    expect(longest).toHaveLength(60);
    await insert('automations', { key: longest, obstacle: 'x'.repeat(500) });
    expect(await failure(insert('automations', { key: longest }))).toBe(UNIQUE);
  });

  it('platform.automation_versions refuses a bad row and the same content twice', async () => {
    const key = await plant();
    let number = 1;
    // `{"t": "…"}` prints as 9 bytes besides the text.
    const sized = (bytes: number) => ({ t: 'x'.repeat(bytes - 9) });
    await refuses(
      'automation_versions',
      () => versionRow(key, ++number, { content: sized(98_304) }),
      {
        'an unknown automation': [{ key: newKey() }, FOREIGN_KEY],
        'number 0': [{ number: 0 }, CHECK],
        'a number that is there': [{ number: 1 }, UNIQUE],
        'parent 0': [{ parent: 0 }, CHECK],
        'an unknown origin': [{ origin: 'tenant' }, CHECK],
        'format 0': [{ format: 0 }, CHECK],
        'a list as content': [{ content: [] }, CHECK],
        'a text as content': [{ content: '"text"' }, CHECK],
        'no content': [{ content: null }, NOT_NULL],
        'content of 98,305 bytes': [{ content: sized(98_305) }, CHECK],
        'a short hash': [{ sha256: 'abc' }, CHECK],
        'a hash with a letter beyond f': [{ sha256: 'g'.repeat(64) }, CHECK],
        'an unknown state': [{ state: 'live' }, CHECK],
        'attempt below 0': [{ attempt: -1 }, CHECK],
        'limits_rev below 0': [{ limits_rev: -1 }, CHECK],
      },
    );
    for (const state of [
      'written',
      'checking',
      'refused',
      'ready',
      'trial',
      'in_use',
      'kept',
      'returned',
      'no_better',
      'undecided',
      'waits_for_staff',
    ]) {
      await insert('automation_versions', versionRow(key, ++number, { state }));
    }
    const sha256 = newSha();
    await insert('automation_versions', versionRow(key, ++number, { sha256 }));
    expect(
      await failure(insert('automation_versions', versionRow(key, ++number, { sha256 }))),
    ).toBe(UNIQUE);
    // The same content under a higher format, or of another automation, is another version.
    await insert('automation_versions', versionRow(key, ++number, { sha256, format: 2 }));
    const other = await plant();
    await insert('automation_versions', versionRow(other, 2, { sha256 }));
  });

  it('platform.automation_events refuses a bad row', async () => {
    const key = newKey();
    const sized = (bytes: number) => ({ t: 'x'.repeat(bytes - 9) });
    await refuses(
      'automation_events',
      () => ({
        id: newId(),
        key,
        number: 1,
        event: 'put_in_use',
        code: 'c'.repeat(64),
        detail: sized(4096),
      }),
      {
        ...BAD_KEYS,
        'number 0': [{ number: 0 }, CHECK],
        'an event with a space': [{ event: 'put in use' }, CHECK],
        'an event that begins with _': [{ event: '_put' }, CHECK],
        'an event of 41 characters': [{ event: 'e'.repeat(41) }, CHECK],
        'an empty event': [{ event: '' }, CHECK],
        'a code of 65 characters': [{ code: 'c'.repeat(65) }, CHECK],
        'a list as detail': [{ detail: [] }, CHECK],
        'detail of 4,097 bytes': [{ detail: sized(4097) }, CHECK],
        'no id': [{ id: null }, NOT_NULL],
      },
    );
    // Key '' is about all automations; `detail` is an empty object by itself.
    const id = newId();
    await insert('automation_events', { id, key: '', event: 'switch_set' });
    const [row] = await sql('select detail, at from platform.automation_events where id = $1', [
      id,
    ]);
    expect(row).toMatchObject({ detail: {}, at: expect.any(Date) });
  });

  it('platform.automation_switches takes the three scopes in their form only', async () => {
    const key = newKey();
    const tenantId = newTenantId();
    await refuses('automation_switches', () => ({ scope: 'tenant', key, tenant_id: tenantId }), {
      ...BAD_KEYS,
      'an unknown scope': [{ scope: 'plan' }, CHECK],
      'all with a key': [{ scope: 'all', tenant_id: ZERO }, CHECK],
      'all with a tenant': [{ scope: 'all', key: '' }, CHECK],
      'automation without a key': [{ scope: 'automation', key: '', tenant_id: ZERO }, CHECK],
      'automation with a tenant': [{ scope: 'automation' }, CHECK],
      'tenant without a tenant': [{ tenant_id: ZERO }, CHECK],
      'tenant null': [{ tenant_id: null }, NOT_NULL],
      'rev below 0': [{ rev: -1 }, CHECK],
      'auto_base_for 0': [{ auto_base_for: 0 }, CHECK],
    });
    await insert('automation_switches', { scope: 'tenant', key: '', tenant_id: tenantId });
    await insert('automation_switches', { scope: 'automation', key, tenant_id: ZERO });
    const [row] = await sql(
      `select "freeze", base, rev, auto_base_for, auto_base_until
         from platform.automation_switches where scope = 'automation' and key = $1`,
      [key],
    );
    expect(row).toEqual({
      freeze: false,
      base: false,
      rev: 0,
      auto_base_for: null,
      auto_base_until: null,
    });
  });

  it('platform.automation_totals refuses a bad row', async () => {
    const key = newKey();
    const counts = ['units', 'counted', 'runs', 'failures', 'touches', 'mosts'];
    await refuses('automation_totals', () => totalsRow(key), {
      ...BAD_KEYS,
      'number 0': [{ number: 0 }, CHECK],
      'stage below 0': [{ stage: -1 }, CHECK],
      'stage 5': [{ stage: 5 }, CHECK],
      'pairs below 0': [{ pairs: -1 }, CHECK],
      'pairs 6': [{ pairs: 6 }, CHECK],
      'a list as quiet': [{ quiet: [] }, CHECK],
      'a list as figures': [{ figures: [] }, CHECK],
      'no trial': [{ trial_id: null }, NOT_NULL],
      ...Object.fromEntries(
        counts.map((c): [string, [Row, string]] => [`${c} below 0`, [{ [c]: -1 }, CHECK]]),
      ),
    });
  });

  it('erp_client gets 42501 on all five tables for every verb', async () => {
    const outcomes: Record<string, string> = {};
    for (const table of TABLES) {
      const column = table === 'automation_events' ? 'at' : 'key';
      for (const [verb, text] of Object.entries({
        select: `select 1 from platform.${table}`,
        insert: `insert into platform.${table} default values`,
        update: `update platform.${table} set ${column} = ${column} where false`,
        delete: `delete from platform.${table} where false`,
      })) {
        outcomes[`${table} ${verb}`] = await failure(sql(text, [], 'client'));
      }
    }
    expect(Object.keys(outcomes)).toHaveLength(20);
    expect(new Set(Object.values(outcomes)), JSON.stringify(outcomes)).toEqual(new Set([DENIED]));
  });

  it('erp_admin may not delete an automation or a version, nor change what a version is, nor touch an event', async () => {
    const key = newKey();
    await insert('automations', { key, in_use: 1 }, 'admin');
    await insert('automation_versions', versionRow(key, 1), 'admin');
    const eventId = newId();
    await insert('automation_events', { id: eventId, key, event: 'put_in_use' }, 'admin');
    const admin = (text: string, params: unknown[]) => failure(sql(text, params, 'admin'));
    const version = 'platform.automation_versions';

    expect(await admin('update platform.automations set rev = 1 where key = $1', [key])).toBe(
      'resolved',
    );
    expect(await admin('delete from platform.automations where key = $1', [key])).toBe(DENIED);
    expect(await admin(`delete from ${version} where key = $1`, [key])).toBe(DENIED);
    // Every column of a version, from the catalog: exactly five may be set.
    const columns = await sql(
      `select attname::text as name from pg_attribute
        where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum`,
      [version],
    );
    const settable: string[] = [];
    for (const { name } of columns) {
      const outcome = await admin(`update ${version} set ${name} = ${name} where key = $1`, [key]);
      if (outcome === 'resolved') settable.push(String(name));
      else expect(outcome, String(name)).toBe(DENIED);
    }
    expect(columns.length).toBeGreaterThan(10);
    expect(settable).toEqual(['state', 'set_aside', 'attempt', 'limits_rev', 'last_in_use_at']);
    expect(await admin(`update ${version} set last_in_use_at = now() where key = $1`, [key])).toBe(
      'resolved',
    );
    // Nor by an insert that meets the row.
    expect(
      await admin(
        `insert into ${version} (key, number, origin, format, content, sha256, state)
         values ($1, 1, 'staff', 1, '{}', $2, 'ready')
         on conflict (key, number) do update set content = excluded.content`,
        [key, newSha()],
      ),
    ).toBe(DENIED);
    const [row] = await sql(`select content, last_in_use_at from ${version} where key = $1`, [key]);
    expect(row).toEqual({ content: { text: 'version 1' }, last_in_use_at: expect.any(Date) });

    const events = 'platform.automation_events';
    expect(await admin(`select 1 from ${events} where id = $1`, [eventId])).toBe('resolved');
    expect(await admin(`update ${events} set code = 'x' where id = $1`, [eventId])).toBe(DENIED);
    expect(await admin(`delete from ${events} where id = $1`, [eventId])).toBe(DENIED);
    for (const table of TABLES) {
      expect(await admin(`truncate platform.${table} cascade`, []), table).toBe(DENIED);
    }
  });
});

// ---------- 4401: the functions ----------

describe('the functions of automations', () => {
  it('are security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.proname::text as name, p.prosecdef as definer, p.provolatile::text as volatile,
              l.lanname::text as language,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         join pg_language l on l.oid = p.prolang
        where n.nspname = 'platform_api'
          and p.proname in ('automation_state', 'automation_content', 'automation_totals_put')
        order by 1`,
    );
    const house = {
      definer: true,
      owner: 'erp_migrator',
      config: 'search_path=pg_catalog, platform, pg_temp',
      client: true,
      admin: true,
      public: false,
    };
    expect(rows).toEqual([
      { name: 'automation_content', volatile: 's', language: 'sql', ...house },
      { name: 'automation_state', volatile: 's', language: 'sql', ...house },
      { name: 'automation_totals_put', volatile: 'v', language: 'plpgsql', ...house },
    ]);
  });

  it('automation_content answers the format, content and hash of one version, or null', async () => {
    const key = await plant();
    const sha256 = newSha();
    const content = { texts: { intro: 'a "quoted" text' }, numbers: { most: 3 } };
    await insert('automation_versions', versionRow(key, 2, { format: 4, content, sha256 }));
    expect(await pa().automation_content(key, 2)).toEqual({ format: 4, content, sha256 });
    expect(await pa().automation_content(key, 3)).toBeNull();
    expect(await pa().automation_content(newKey(), 1)).toBeNull();
  });
});

describe('automation_state, in a database of its own', () => {
  let db = '';
  let env: Env;
  beforeAll(async () => {
    db = await createScratch('erp_ts6a_automations_');
    env = envFor(db);
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => dropScratch(db), SCRATCH_TIMEOUT_MS);

  const run = (text: string, params: unknown[] = []) => sql(text, params, 'migrator', env);
  const state = (key: string, tenantId: string) =>
    pa('client', env).automation_state(key, tenantId);
  const flags = async (key: string, tenantId: string) => {
    const s = await state(key, tenantId);
    return [s?.freeze, s?.base];
  };
  const add = (key: string, number: number, over: Row) =>
    insert('automation_versions', versionRow(key, number, over), 'migrator', env);

  it('is null for an unknown key and for one without a version in use', async () => {
    expect(await state(newKey(), newTenantId())).toBeNull();
    const key = newKey();
    await insert('automations', { key }, 'migrator', env);
    expect(await state(key, newTenantId())).toBeNull();
    await add(key, 1, { state: 'ready' });
    expect(await state(key, newTenantId())).toBeNull();
  });

  it('answers the version in use, with and without a previous one, and never a content', async () => {
    const key = newKey();
    const [one, two] = [newSha(), newSha()];
    await insert('automations', { key, in_use: 1, rev: 3 }, 'migrator', env);
    await add(key, 1, { sha256: one });
    const before = Date.now();
    const first = await state(key, newTenantId());
    expect(first).toEqual({
      rev: 3,
      inUse: {
        number: 1,
        origin: 'code',
        sha256: one,
        format: 1,
        state: 'in_use',
        limitsRev: 0,
      },
      previous: null,
      freeze: false,
      base: false,
      returnedBases: [],
      now: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
    });
    // The database's clock, in UTC.
    expect(Math.abs(Date.parse(String(first?.now)) - before)).toBeLessThan(60_000);

    await add(key, 2, { sha256: two, origin: 'staff', format: 2, limits_rev: 7 });
    await run(
      `update platform.automation_versions set state = 'kept' where key = $1 and number = 1`,
      [key],
    );
    await run('update platform.automations set in_use = 2, previous = 1, rev = 4 where key = $1', [
      key,
    ]);
    const second = await state(key, newTenantId());
    expect(second).toMatchObject({
      rev: 4,
      inUse: { number: 2, origin: 'staff', sha256: two, format: 2, state: 'in_use', limitsRev: 7 },
      previous: { number: 1, origin: 'code', sha256: one, format: 1, state: 'kept', limitsRev: 0 },
    });
    expect(JSON.stringify([first, second])).not.toContain('version 1');
  });

  it('each of the four switch rows alone freezes or asks for the base, and no other row does', async () => {
    const key = await plant(newKey(), env);
    const other = await plant(newKey(), env);
    const [a, b] = [newTenantId(), newTenantId()];
    const rows: { row: Row; reached: [string, string][] }[] = [
      {
        row: { scope: 'all', key: '', tenant_id: ZERO },
        reached: [
          [key, a],
          [key, b],
          [other, a],
          [other, b],
        ],
      },
      {
        row: { scope: 'automation', key, tenant_id: ZERO },
        reached: [
          [key, a],
          [key, b],
        ],
      },
      {
        row: { scope: 'tenant', key: '', tenant_id: a },
        reached: [
          [key, a],
          [other, a],
        ],
      },
      { row: { scope: 'tenant', key, tenant_id: a }, reached: [[key, a]] },
    ];
    const everyone: [string, string][] = [
      [key, a],
      [key, b],
      [other, a],
      [other, b],
    ];
    for (const { row, reached } of rows) {
      for (const [name, on] of [
        ['freeze', [true, false]],
        ['base', [false, true]],
      ] as const) {
        await insert('automation_switches', { ...row, [name]: true }, 'migrator', env);
        for (const [k, t] of everyone) {
          const hit = reached.some(([rk, rt]) => rk === k && rt === t);
          expect(await flags(k, t), `${row.scope} "${row.key}" ${name}`).toEqual(
            hit ? on : [false, false],
          );
        }
        await run('delete from platform.automation_switches');
      }
      // A row that says neither changes nothing.
      await insert('automation_switches', row, 'migrator', env);
      expect(await flags(key, a)).toEqual([false, false]);
      await run('delete from platform.automation_switches');
    }
    // One row freezes, another asks for the base: both hold.
    await insert(
      'automation_switches',
      { scope: 'tenant', key: '', tenant_id: a, freeze: true },
      'migrator',
      env,
    );
    await insert(
      'automation_switches',
      { scope: 'automation', key, tenant_id: ZERO, base: true },
      'migrator',
      env,
    );
    expect(await flags(key, a)).toEqual([true, true]);
    expect(await flags(key, b)).toEqual([false, true]);
    await run('delete from platform.automation_switches');
  });

  it('the tick’s own switch asks for the base for the version in use only, until it runs out', async () => {
    const key = await plant(newKey(), env);
    await add(key, 2, { state: 'kept' });
    const [a, b] = [newTenantId(), newTenantId()];
    const set = async (row: Row, version: number, until: string | null) => {
      await run('delete from platform.automation_switches');
      await insert(
        'automation_switches',
        { ...row, auto_base_for: version, auto_base_until: until },
        'migrator',
        env,
      );
    };
    const [later, earlier] = [60_000, -60_000].map((ms) =>
      new Date(Date.now() + ms * 60).toISOString(),
    ) as [string, string];
    const mine = { scope: 'tenant', key, tenant_id: a };
    await set(mine, 1, later);
    expect(await flags(key, a)).toEqual([false, true]);
    expect(await flags(key, b)).toEqual([false, false]);
    await set(mine, 2, later);
    expect(await flags(key, a), 'of another version').toEqual([false, false]);
    await set(mine, 1, earlier);
    expect(await flags(key, a), 'run out').toEqual([false, false]);
    await set(mine, 1, null);
    expect(await flags(key, a), 'without an end').toEqual([false, false]);
    // It counts in the tenant's row for this key alone.
    await set({ scope: 'tenant', key: '', tenant_id: a }, 1, later);
    expect(await flags(key, a), 'in the row of every automation').toEqual([false, false]);
    await run('delete from platform.automation_switches');
  });

  it('returnedBases holds every version returned, refused or set aside, whoever wrote it', async () => {
    const key = await plant(newKey(), env);
    const other = await plant(newKey(), env);
    const expected: string[] = [];
    let number = 1;
    for (const origin of ['code', 'staff', 'improver']) {
      for (const over of [
        { state: 'returned' },
        { state: 'refused' },
        { state: 'kept', set_aside: true },
      ]) {
        const sha256 = newSha();
        expected.push(sha256);
        await add(key, ++number, { origin, sha256, ...over });
      }
      for (const st of [
        'written',
        'checking',
        'ready',
        'trial',
        'kept',
        'no_better',
        'undecided',
      ]) {
        await add(key, ++number, { origin, state: st });
      }
    }
    await add(other, 2, { state: 'returned' });
    expect((await state(key, newTenantId()))?.returnedBases).toEqual(expected);
  });
});

// ---------- the totals ----------

const today = (days = 0): string =>
  new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const figure = (over: Partial<AutomationFigureTotal> = {}): AutomationFigureTotal => ({
  n: 4,
  sum: -2.5,
  squares: 9.25,
  nonZero: 3,
  ...over,
});
const totals = (over: Partial<Record<keyof AutomationTotals, unknown>> = {}): AutomationTotals =>
  ({
    units: 5,
    counted: 4,
    runs: 9,
    failures: 1,
    touches: 2,
    mosts: 0,
    quiet: { stopped: 1, taken_over: 2 },
    dueAt: '2026-12-24T08:30:00.000Z',
    pairs: 3,
    figures: { answered: { counted: figure(), all: figure({ n: 5 }) } },
    ...over,
  }) as AutomationTotals;

describe('automation_totals_put', () => {
  interface Call {
    tenantId: string;
    key: string;
    number?: number;
    trial?: string;
    stage?: number;
    day?: string;
    seq?: number;
    totals?: AutomationTotals;
  }
  const put = (c: Call) =>
    pa().automation_totals_put(
      c.tenantId,
      c.key,
      c.number ?? 1,
      c.trial ?? ZERO,
      c.stage ?? 0,
      c.day ?? today(),
      c.seq ?? 1,
      c.totals === undefined ? totals() : c.totals,
    );
  /** The rows of a key, without their time of writing. */
  const stored = async (key: string): Promise<Row[]> =>
    (
      await sql(
        `select (to_jsonb(x) - 'updated_at') as r from platform.automation_totals x
          where x.key = $1 order by x.tenant_id, x.trial_id, x.stage, x.day`,
        [key],
      )
    ).map((r) => r.r as Row);

  it('sets the row and never adds: an equal seq writes, a lower one changes nothing', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const day = today();
    expect(await put({ tenantId, key, day, seq: 10 })).toBe(true);
    const first = {
      key,
      number: 1,
      trial_id: ZERO,
      stage: 0,
      tenant_id: tenantId,
      day,
      seq: 10,
      units: 5,
      counted: 4,
      runs: 9,
      failures: 1,
      touches: 2,
      mosts: 0,
      quiet: { stopped: 1, taken_over: 2 },
      due_at: expect.stringMatching(/^2026-12-24T/),
      pairs: 3,
      figures: { answered: { counted: figure(), all: figure({ n: 5 }) } },
    };
    expect(await stored(key)).toEqual([first]);
    // The same again leaves the same, not the double.
    expect(await put({ tenantId, key, day, seq: 10 })).toBe(true);
    expect(await stored(key)).toEqual([first]);
    // An equal seq writes the whole row, what is gone included.
    const less = totals({ units: 6, quiet: {}, figures: {}, dueAt: null, pairs: 0 });
    expect(await put({ tenantId, key, day, seq: 10, totals: less })).toBe(true);
    const second = { ...first, units: 6, quiet: {}, figures: {}, due_at: null, pairs: 0 };
    expect(await stored(key)).toEqual([second]);
    expect(await put({ tenantId, key, day, seq: 9 })).toBe(false);
    expect(await stored(key)).toEqual([second]);
    expect(await put({ tenantId, key, day, seq: 11 })).toBe(true);
    expect(await stored(key)).toEqual([{ ...first, seq: 11 }]);
  });

  it('keeps one row per tenant, version, trial, stage and day', async () => {
    const key = await plant();
    await insert('automation_versions', versionRow(key, 2));
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const base = { tenantId: a.tenantId, key };
    expect(await put(base)).toBe(true);
    const [mine] = await stored(key);
    for (const over of [
      { tenantId: b.tenantId },
      { number: 2 },
      { trial: newId(), stage: 1 },
      { trial: newId(), stage: 4 },
      { day: today(-1) },
    ]) {
      expect(await put({ ...base, ...over, totals: totals({ runs: 50 }) })).toBe(true);
    }
    const rows = await stored(key);
    expect(rows).toHaveLength(6);
    expect(rows).toContainEqual(mine);
    expect(await failure(put({ ...base, stage: 5 }))).toBe(CHECK);
    expect(await stored(key)).toHaveLength(6);
  });

  it('false, and nothing written, for a closed or unknown tenant, an unknown version, and a day too old or too late', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const closed = await createTestTenant({ status: 'closed' });
    expect(await put({ tenantId: closed.tenantId, key })).toBe(false);
    expect(await put({ tenantId: newTenantId(), key })).toBe(false);
    expect(await put({ tenantId: ZERO, key })).toBe(false);
    expect(await put({ tenantId, key, number: 2 })).toBe(false);
    const unknown = newKey();
    expect(await put({ tenantId, key: unknown })).toBe(false);
    // One day beyond each end, and one more in case midnight passes between the two clocks.
    for (const day of [today(3), today(-183), 'infinity', '-infinity']) {
      expect(await put({ tenantId, key, day }), day).toBe(false);
    }
    expect(await stored(key)).toEqual([]);
    expect(await stored(unknown)).toEqual([]);

    // The exact ends, by the clock of the database.
    const at = async (days: number) => {
      const [r] = await sql(
        `select platform_api.automation_totals_put($1::uuid, $2, 1, $3::uuid, 0,
                  (timezone('UTC', now()))::date + $4::int, 1, $5::jsonb) as written`,
        [tenantId, key, ZERO, days, JSON.stringify(totals())],
      );
      return r?.written;
    };
    expect([await at(2), await at(-182)]).toEqual([false, false]);
    expect(await stored(key)).toEqual([]);
    expect([await at(1), await at(-181)]).toEqual([true, true]);
    expect(await stored(key)).toHaveLength(2);
  });

  it('holds the tenant’s row against its deletion until it is done', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    await withConn('client', 'platform', async (c) => {
      await c.query('begin');
      const [r] = await c.query(
        `select platform_api.automation_totals_put($1::uuid, $2, 1, $3::uuid, 0, $4::date, 1,
                  $5::jsonb) as written`,
        [tenantId, key, ZERO, today(), JSON.stringify(totals())],
      );
      expect(r?.written).toBe(true);
      const meets = await withConn('migrator', 'platform', async (other) => {
        await other.query(`set lock_timeout = '100ms'`);
        return failure(
          other.query('select 1 from platform.tenants where id = $1::uuid for update', [tenantId]),
        );
      });
      expect(meets).toBe('55P03');
      await c.query('rollback');
    });
    expect(await stored(key)).toEqual([]);
  });

  it('takes the largest totals the rules allow', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const name = (c: string) => c.repeat(40);
    const most = totals({
      units: 2_147_483_647,
      counted: 2_147_483_647,
      failures: 2_147_483_647,
      pairs: 5,
      quiet: { [name('a')]: 2_147_483_647, b_c: 0 },
      dueAt: null,
      figures: Object.fromEntries(
        ['a', 'b', 'c', 'd'].map((c) => [
          name(c),
          { counted: figure({ sum: -1e200 }), all: figure({ n: 0, nonZero: 0, squares: 0 }) },
        ]),
      ),
    });
    expect(await put({ tenantId, key, totals: most })).toBe(true);
    const [row] = await stored(key);
    expect(row).toMatchObject({ units: 2_147_483_647, quiet: most.quiet, figures: most.figures });
  });

  it('takes every number JavaScript can hold as a sum, and stores that number', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const numbers = [
      0.1 + 0.2,
      1 / 3,
      2 / 3e7,
      1e21 / 7,
      2 ** 69,
      Number.MAX_SAFE_INTEGER,
      Number.MAX_VALUE,
      Number.MIN_VALUE,
      0,
      ...Array.from(
        { length: 20 },
        () => Math.random() * 10 ** Math.floor(Math.random() * 40 - 20),
      ),
    ];
    for (const n of numbers) {
      const figures = {
        answered: { counted: figure({ sum: -n }), all: figure({ sum: n, squares: n }) },
      };
      expect(await put({ tenantId, key, totals: totals({ figures }) }), String(n)).toBe(true);
      const [row] = await sql(
        `select (figures #>> '{answered,all,squares}')::float8 as n
           from platform.automation_totals where key = $1`,
        [key],
      );
      expect(row?.n).toBe(n);
    }
  });

  it('INVALID_TOTALS for each rule about the totals, and nothing is written', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const one = (over: Record<string, unknown>) => ({
      figures: { answered: { counted: { ...figure(), ...over }, all: figure() } },
    });
    const without = (name: string) => {
      const { [name as keyof AutomationTotals]: _gone, ...rest } = totals();
      return rest;
    };
    const five = Object.fromEntries(
      ['a', 'b', 'c', 'd', 'e'].map((c) => [c, { counted: figure(), all: figure() }]),
    );
    const bad: Record<string, unknown> = {
      'null as a whole': null,
      'a list as a whole': [],
      'a text as a whole': 'units',
      'an unknown member': { ...totals(), note: 1 },
      'a missing member': without('mosts'),
      'a missing dueAt': without('dueAt'),
      'an unknown member in place of a known one': { ...without('mosts'), most: 0 },
      'a text as a count': totals({ runs: '9' }),
      'null as a count': totals({ runs: null }),
      'a truth value as a count': totals({ mosts: true }),
      'a negative count': totals({ runs: -1 }),
      'a part of a unit': totals({ runs: 1.5 }),
      'a count beyond an int': totals({ runs: 2_147_483_648 }),
      'units below 0': totals({ units: -1 }),
      'counted over units': totals({ counted: 6 }),
      'failures over units': totals({ failures: 6 }),
      'touches over units': totals({ touches: 6 }),
      'mosts over units': totals({ mosts: 6 }),
      'pairs 6': totals({ pairs: 6 }),
      'pairs below 0': totals({ pairs: -1 }),
      'quiet as a list': totals({ quiet: [] }),
      'quiet null': totals({ quiet: null }),
      'a third reason': totals({ quiet: { a: 1, b: 1, c: 1 } }),
      'a reason over units': totals({ quiet: { stopped: 6 } }),
      'a reason with a negative count': totals({ quiet: { stopped: -1 } }),
      'a reason with a text': totals({ quiet: { stopped: 'the customer said so' } }),
      'a reason with a space in its name': totals({ quiet: { 'called Ann': 1 } }),
      'a reason with a capital': totals({ quiet: { Stopped: 1 } }),
      'a reason with a digit': totals({ quiet: { room_12: 1 } }),
      'a reason with a line after its name': totals({ quiet: { 'stopped\n': 1 } }),
      'a reason with no name': totals({ quiet: { '': 1 } }),
      'a reason of 41 characters': totals({ quiet: { ['a'.repeat(41)]: 1 } }),
      'a text as dueAt': totals({ dueAt: 'call Ann on Monday' }),
      'a word PostgreSQL takes for a time': totals({ dueAt: 'tomorrow' }),
      'infinity as dueAt': totals({ dueAt: 'infinity' }),
      'a time with a text behind it': totals({ dueAt: '2026-12-24T08:30:00Z Ann' }),
      'a time without a zone': totals({ dueAt: '2026-12-24T08:30:00' }),
      'a day that does not exist': totals({ dueAt: '2026-02-30T08:30:00Z' }),
      'a number as dueAt': totals({ dueAt: 1_766_000_000 }),
      'an object as dueAt': totals({ dueAt: {} }),
      'figures as a list': totals({ figures: [] }),
      'a fifth figure': totals({ figures: five }),
      'a figure with a space in its name': totals({ figures: { 'a b': five.a } }),
      'a figure with a capital': totals({ figures: { Answered: five.a } }),
      'a figure as a number': totals({ figures: { answered: 1 } }),
      'a figure without all': totals({ figures: { answered: { counted: figure() } } }),
      'a figure with a third part': totals({
        figures: { answered: { ...five.a, note: figure() } },
      }),
      'a part as a text': totals({ figures: { answered: { counted: 'Ann', all: figure() } } }),
      'a part without squares': totals({
        figures: { answered: { counted: { n: 1, sum: 1, nonZero: 1 }, all: figure() } },
      }),
      'a part with a fifth number': totals(one({ median: 1 })),
      'NaN as a text': totals(one({ sum: 'NaN' })),
      'NaN, which JSON writes as null': totals(one({ sum: Number.NaN })),
      'n over units': totals(one({ n: 6 })),
      'n below 0': totals(one({ n: -1, nonZero: -1 })),
      'n of a part of a unit': totals(one({ n: 3.5 })),
      'nonZero over n': totals(one({ n: 2, nonZero: 3 })),
      'nonZero below 0': totals(one({ nonZero: -1 })),
      'nonZero of a part of a unit': totals(one({ nonZero: 0.5 })),
      'squares below 0': totals(one({ squares: -0.1 })),
    };
    const outcomes: Record<string, string> = {};
    for (const [name, value] of Object.entries(bad)) {
      outcomes[name] = await failure(put({ tenantId, key, totals: value as AutomationTotals }));
    }
    // What JavaScript cannot hold: a number beyond a double, and one of more than 17 digits, in
    // which a text could be written.
    const text = (json: string) =>
      failure(
        sql(
          `select platform_api.automation_totals_put($1::uuid, $2, 1, $3::uuid, 0, $4::date, 1,
                    $5::text::jsonb)`,
          [tenantId, key, ZERO, today(), json],
          'client',
        ),
      );
    for (const n of [
      '1e309',
      '-1e309',
      '1e-400',
      '123456789012345678',
      '0.065110110032066111505',
    ]) {
      for (const member of ['sum', 'squares']) {
        const json = JSON.stringify(totals(one({ [member]: 77 }))).replace('77', n);
        expect(await text(json), `${member} ${n}`).toBe('P0001');
      }
    }
    // Over 4,096 bytes although every other rule holds: a long number.
    const digits = `0.${'1'.repeat(4000)}`;
    expect(
      await text(JSON.stringify(totals(one({ sum: 77 }))).replace('77', digits)),
      'over 4,096 bytes',
    ).toBe('P0001');
    expect(await text('null')).toBe('P0001');
    expect(outcomes).toEqual(
      Object.fromEntries(Object.keys(bad).map((name) => [name, 'INVALID_TOTALS'])),
    );
    expect(await stored(key)).toEqual([]);
  });

  it('reaches no temporary type of its caller, in any line of its body', async () => {
    // The suite of packages/server/test/isolation/definer-temp-types.test.ts calls the function for
    // an unknown version, so there the body ends before it reads the totals.
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const put = `select platform_api.automation_totals_put($1::pg_catalog.uuid, $2::pg_catalog.text,
      1, $3::pg_catalog.uuid, 0, $4::pg_catalog.date, 1, $5::pg_catalog.text::pg_catalog.jsonb)
      as written`;
    const params = [tenantId, key, ZERO, today(), JSON.stringify(totals())];
    await withTempObjects('client', 'platform', async (c) => {
      for (const name of [
        'text',
        'uuid',
        'date',
        'jsonb',
        'numeric',
        'int4',
        'int8',
        'bool',
        'timestamptz',
      ]) {
        await c.query(
          `create domain pg_temp."${name}" as pg_catalog.text check (value operator(pg_catalog.=) 'k')`,
        );
      }
      // The shadows are live: a bare name is the caller's own type.
      expect(await c.attempt(`select '{}'::jsonb`)).toMatchObject({ ok: false, code: CHECK });
      expect(await c.query(put, params)).toEqual([{ written: true }]);
      expect(await c.query(put, params), 'the row that is there').toEqual([{ written: true }]);
    });
    // The time that `withTempObjects` asks for: a session may wait up to 30 s for another one.
  }, 40_000);

  it('20 writers at once with different seq leave the highest', async () => {
    const key = await plant();
    const { tenantId } = await createTestTenant();
    const seqs = Array.from({ length: 20 }, (_, i) => ((i * 7) % 20) + 1);
    expect(new Set(seqs).size).toBe(20);
    const answers = await Promise.all(
      seqs.map((seq) =>
        withConn('client', 'platform', async (c) => {
          const [r] = await c.query(
            `select platform_api.automation_totals_put($1::uuid, $2, 1, $3::uuid, 0, $4::date,
                      $5::bigint, $6::jsonb) as written`,
            [tenantId, key, ZERO, today(), seq, JSON.stringify(totals({ runs: seq }))],
          );
          return { seq, written: r?.written };
        }),
      ),
    );
    expect(answers.find((a) => a.seq === 20)?.written).toBe(true);
    const rows = await stored(key);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ seq: 20, runs: 20 });
  });
});
