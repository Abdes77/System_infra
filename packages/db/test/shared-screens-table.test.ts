// The tables of shared screens (track TAS5, migration 4640) as the client role sees them: the
// factory's row is accepted, each check refuses its bad value (sizes in bytes), a command makes
// one share, the indexes exist, and a row of another tenant is neither writable nor visible.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { DENIED, insertSql, tbl } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const NOT_NULL_VIOLATION = '23502';
const SHARES = 'shared_screens';
const OPENS = 'shared_screen_opens';
const tenant = newTenantId();
const other = newTenantId();
afterAll(async () => {
  await purgeTenant(tenant);
  await purgeTenant(other);
});

const setTenant = (c: SqlRunner, id: string) =>
  c.query(`select set_config('app.tenant_id', $1, true)`, [id]);

/** Runs `fn` as the client role with the tenant set, in a transaction that is rolled back. */
async function asClient<T>(fn: (c: SqlRunner) => Promise<T>): Promise<T[]> {
  const out: T[] = [];
  for (const { target } of tenantDatabases()) {
    out.push(
      await withConn('client', target, async (c) => {
        await c.query('begin');
        await setTenant(c, tenant);
        const r = await fn(c);
        await c.query('rollback');
        return r;
      }),
    );
  }
  expect(out.length).toBeGreaterThan(0);
  return out;
}

/** 'accepted', or the SQLSTATE and the constraint a statement fails with. */
async function attempt(c: SqlRunner, text: string, params: unknown[] = []): Promise<string> {
  await c.query('savepoint attempt');
  try {
    await c.query(text, params);
    await c.query('release savepoint attempt');
    return 'accepted';
  } catch (e) {
    await c.query('rollback to savepoint attempt');
    const { code, constraint_name: constraint } = e as Record<string, unknown>;
    return constraint ? `${String(code)} ${String(constraint)}` : String(code);
  }
}

function tryInsert(c: SqlRunner, table: string, row: JsonObject): Promise<string> {
  const { text, params } = insertSql(table, row);
  return attempt(c, text, params);
}

const base = (table: string, over: JsonObject = {}, tenantId = tenant): JsonObject => ({
  ...(tenantRows[table]?.(tenantId).row ?? {}),
  ...over,
});

const count = async (c: SqlRunner, text: string, params: unknown[]): Promise<number | undefined> =>
  (await c.query<{ n: number }>(text, params))[0]?.n;

/** What the tenant sees and changes of a row that `other` wrote. */
function reachOther(table: string, idColumn: string, set: string) {
  return asClient(async (c) => {
    await setTenant(c, other);
    const theirs = base(table, {}, other);
    const id = theirs[idColumn];
    const inserted = await tryInsert(c, table, theirs);
    const where = `${tbl(table)} where ${idColumn} = $1`;
    const own = await count(c, `select count(*)::int as n from ${where}`, [id]);
    await setTenant(c, tenant);
    const seen = await count(c, `select count(*)::int as n from ${where}`, [id]);
    const updated = await count(
      c,
      `with u as (update ${tbl(table)} set ${set} where ${idColumn} = $1 returning 1)
       select count(*)::int as n from u`,
      [id],
    );
    const deleted = await count(
      c,
      `with d as (delete from ${where} returning 1) select count(*)::int as n from d`,
      [id],
    );
    return { inserted, own, seen, updated, deleted };
  });
}
const UNREACHED = { inserted: 'accepted', own: 1, seen: 0, updated: 0, deleted: 0 };

// PostgreSQL prints `{"a": "..."}`: 9 bytes around the text; `["..."]`: 4 bytes around it.
const screenOf = (text: string): JsonObject => ({ a: text });
const SCREEN_MAX = 65536 - 9;
const RECIPIENTS_MAX = 8192 - 4;

describe('tenant.shared_screens', () => {
  it('takes the row of its factory, with the defaults of the table', async () => {
    const row = base(SHARES);
    for (const r of await asClient(async (c) => {
      const code = await tryInsert(c, SHARES, row);
      const [got] = await c.query<Record<string, unknown>>(
        `select kind, state, title, note, screen, permissions_version, time_zone, code, recipients,
                created_at = now() as created_now, sent_at, revoked_at
           from ${tbl(SHARES)} where id = $1`,
        [row.id],
      );
      return { code, got };
    })) {
      expect(r.code).toBe('accepted');
      expect(r.got).toEqual({
        kind: 'link',
        state: 'ready',
        title: null,
        note: null,
        screen: row.screen,
        permissions_version: null,
        time_zone: 'UTC',
        code: null,
        recipients: [],
        created_now: true,
        sent_at: null,
        revoked_at: null,
      });
    }
  });

  it('accepts a full copy with every column at its limit', async () => {
    const row = base(SHARES, {
      kind: 'copy',
      // Characters, not bytes: 120 and 500 two-byte characters pass.
      title: '\u00e9'.repeat(120),
      note: '\u00e9'.repeat(500),
      screen: screenOf('x'.repeat(SCREEN_MAX)),
      permissions_version: 7,
      lang: 'l'.repeat(35),
      time_zone: 't'.repeat(64),
      state: 'rights_changed',
      code: 'c'.repeat(60),
      recipients: ['x'.repeat(RECIPIENTS_MAX)],
      sent_at: '2026-12-23T00:00:00Z',
      revoked_at: '2026-12-24T00:00:00Z',
    });
    for (const r of await asClient(async (c) => {
      const code = await tryInsert(c, SHARES, row);
      const [size] = await c.query<{ screen: number; recipients: number }>(
        `select octet_length(screen::text) as screen, octet_length(recipients::text) as recipients
           from ${tbl(SHARES)} where id = $1`,
        [row.id],
      );
      return { code, size };
    })) {
      expect(r).toEqual({ code: 'accepted', size: { screen: 65536, recipients: 8192 } });
    }
  });

  it('accepts each state', async () => {
    for (const codes of await asClient(async (c) => {
      const out: string[] = [];
      for (const state of ['ready', 'queued', 'done', 'rights_changed', 'failed'])
        out.push(await tryInsert(c, SHARES, base(SHARES, { state })));
      return out;
    }))
      expect(codes).toEqual(Array(5).fill('accepted'));
  });

  const refused: [string, JsonObject, string][] = [
    ['an unknown kind', { kind: 'public' }, 'kind_check'],
    ['an unknown state', { state: 'running' }, 'state_check'],
    ['a 121-character title', { title: 't'.repeat(121) }, 'title_len'],
    ['a 501-character note', { note: 'n'.repeat(501) }, 'note_len'],
    ['a screen of 65,537 bytes', { screen: screenOf('x'.repeat(SCREEN_MAX + 1)) }, 'screen_size'],
    // Half as many characters: the check counts bytes (octet_length), not characters.
    [
      'a screen over 65,536 bytes in fewer characters',
      { screen: screenOf('\u00e9'.repeat(Math.ceil((SCREEN_MAX + 1) / 2))) },
      'screen_size',
    ],
    [
      'recipients of 8,193 bytes',
      { recipients: ['x'.repeat(RECIPIENTS_MAX + 1)] },
      'recipients_size',
    ],
    [
      'recipients over 8,192 bytes in fewer characters',
      { recipients: ['\u00e9'.repeat(RECIPIENTS_MAX / 2 + 1)] },
      'recipients_size',
    ],
    ['recipients that are no array', { recipients: { a: 1 } }, 'recipients_array'],
    ['a 36-character lang', { lang: 'l'.repeat(36) }, 'lang_len'],
    ['a 65-character time zone', { time_zone: 't'.repeat(65) }, 'time_zone_len'],
    ['a 61-character code', { code: 'c'.repeat(61) }, 'code_len'],
    ['a copy without a permissions version', { kind: 'copy' }, 'permissions_version_copy'],
  ];
  it.each(refused)('refuses %s', async (_label, over, constraint) => {
    const codes = await asClient((c) => tryInsert(c, SHARES, base(SHARES, over)));
    expect(codes).toEqual(codes.map(() => `${CHECK_VIOLATION} shared_screens_${constraint}`));
  });

  it('refuses a second row with the same command id, but not in another tenant', async () => {
    const command = { command_id: newId() };
    for (const codes of await asClient(async (c) => {
      const first = await tryInsert(c, SHARES, base(SHARES, command));
      const second = await tryInsert(c, SHARES, base(SHARES, command));
      await setTenant(c, other);
      return [first, second, await tryInsert(c, SHARES, base(SHARES, command, other))];
    }))
      expect(codes).toEqual([
        'accepted',
        `${UNIQUE_VIOLATION} shared_screens_command_idx`,
        'accepted',
      ]);
  });

  it('has its five indexes', async () => {
    for (const { target } of tenantDatabases()) {
      const rows = await withConn('client', target, (c) =>
        c.query<{ indexname: string; indexdef: string }>(
          `select indexname::text as indexname, indexdef from pg_indexes
            where schemaname = 'tenant' and tablename = 'shared_screens'`,
        ),
      );
      const def = (name: string) => rows.find((r) => r.indexname === name)?.indexdef ?? '';
      expect(def('shared_screens_command_idx')).toMatch(
        /^CREATE UNIQUE INDEX .*\(tenant_id, command_id\)$/,
      );
      expect(def('shared_screens_owner_idx')).toMatch(
        /\(tenant_id, owner_id, created_at DESC, id\)$/,
      );
      expect(def('shared_screens_expiry_idx')).toMatch(/\(tenant_id, expires_at\)$/);
      expect(def('shared_screens_queued_idx')).toMatch(
        /\(tenant_id, created_at\) WHERE \(state = 'queued'::text\)$/,
      );
      expect(def('shared_screens_recipients_idx')).toMatch(
        /\(tenant_id, created_at\) WHERE \(recipients <> '\[\]'::jsonb\)$/,
      );
    }
  });

  it('refuses a row of another tenant', async () => {
    const codes = await asClient((c) => tryInsert(c, SHARES, base(SHARES, {}, other)));
    expect(codes).toEqual(codes.map(() => DENIED));
  });

  it('neither shows, changes nor deletes a row of another tenant', async () => {
    for (const r of await reachOther(SHARES, 'id', `state = 'failed'`))
      expect(r).toEqual(UNREACHED);
  });
});

describe('tenant.shared_screen_opens', () => {
  it('takes the row of its factory, with the time of the opening', async () => {
    const row = base(OPENS);
    for (const r of await asClient(async (c) => {
      const code = await tryInsert(c, OPENS, row);
      const [got] = await c.query<{ day: string; now: boolean }>(
        `select opened_on::text as day, opened_at = now() as now
           from ${tbl(OPENS)} where share_id = $1`,
        [row.share_id],
      );
      return { code, got };
    }))
      expect(r).toEqual({ code: 'accepted', got: { day: row.opened_on, now: true } });
  });

  it('keeps one row per share, person and day', async () => {
    const row = base(OPENS);
    for (const codes of await asClient(async (c) => [
      await tryInsert(c, OPENS, row),
      await tryInsert(c, OPENS, row),
      await tryInsert(c, OPENS, { ...row, opened_on: '2026-12-24' }),
      await tryInsert(c, OPENS, { ...row, user_id: newId() }),
      await tryInsert(c, OPENS, { ...row, share_id: newId() }),
    ]))
      expect(codes).toEqual([
        'accepted',
        `${UNIQUE_VIOLATION} shared_screen_opens_pkey`,
        'accepted',
        'accepted',
        'accepted',
      ]);
  });

  it('refuses a row without a day', async () => {
    const codes = await asClient((c) => tryInsert(c, OPENS, base(OPENS, { opened_on: null })));
    expect(codes).toEqual(codes.map(() => NOT_NULL_VIOLATION));
  });

  it('refuses a row of another tenant', async () => {
    const codes = await asClient((c) => tryInsert(c, OPENS, base(OPENS, {}, other)));
    expect(codes).toEqual(codes.map(() => DENIED));
  });

  it('neither shows, changes nor deletes a row of another tenant', async () => {
    for (const r of await reachOther(OPENS, 'share_id', 'opened_at = now()'))
      expect(r).toEqual(UNREACHED);
  });
});
