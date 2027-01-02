// `insertBeacon` (docs/contracts/tenancy.md 5.1; autobuild/SPEC.md Q45.305): page views go into
// `tenant.site_beacons` without an audit row and without an event, for a visitor of this tenant and
// site who is still there, with the whole source only while his or her consent to advertising holds
// under the lock. Real transactions are held against each other here.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { Row, TenantDb, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  type BeaconRow,
  commitChange,
  getTenantDb,
  insertBeacon,
  setTenantWorkLimit,
  TenantBusyError,
  tenantWorkInUse,
} from '../../src/index.ts';
import {
  createTestTenant,
  pollUntil,
  purgeTenant,
  setTenantWorkWaitMs,
  withConn,
} from '../../src/testing.ts';
import { insertSql } from '../contract/support.ts';
import { tenantRows } from '../tenant-rows.ts';
import { inTenantAs, testChange } from './support.ts';

const WHOLE = { from: '/?gclid=made-up&utm_source=test', ref: 'search.example.test' };
const CUT = { from: '/?utm_source=test', ref: 'search.example.test' };

describe('insertBeacon', () => {
  let a: TestTenant;
  let b: TestTenant;
  let site: string;
  let otherSite: string;
  let theirSite: string;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
    [site, otherSite, theirSite] = [await addSite(a), await addSite(a), await addSite(b)];
  });
  afterAll(async () => {
    await purgeTenant(a.tenantId);
    await purgeTenant(b.tenantId);
  });

  /** Commits the factory row of `table` with `over` set on it; its id. */
  const add = async (t: TestTenant, table: string, over: Record<string, string | boolean>) => {
    const made = tenantRows[table]?.(t.tenantId);
    if (!made) throw new Error(`no row factory for ${table}`);
    const row = { ...made.row, ...over };
    const { text, params } = insertSql(table, row);
    await withConn('client', t.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
      await c.query(text, params);
      await c.query('commit');
    });
    return row.id as string;
  };
  const addSite = (t: TestTenant) => add(t, 'sites', {});
  const visitorOf = (t: TestTenant, siteId: string, marketing: boolean, id = newId()) =>
    add(t, 'site_visitors', { id, site_id: siteId, marketing });

  const beacon = (visitorId: string, over: Partial<BeaconRow> = {}): BeaconRow => ({
    siteId: site,
    visitorId,
    versionId: newId(),
    pageKey: 'home',
    at: new Date('2026-12-31T10:00:00.123Z'),
    events: ['view', 'seen:hero'],
    whole: WHOLE,
    cut: CUT,
    ...over,
  });
  const db = (t: TestTenant = a): TenantDb => getTenantDb(t.tenantId, 'client');
  const stored = <R extends Row = Row>(visitorId: string, columns = 'source', t = a) =>
    inTenantAs('admin', t, (q) =>
      q<R>(`select ${columns} from tenant.site_beacons where visitor_id = $1::uuid order by id`, [
        visitorId,
      ]),
    );
  const sources = async (visitorId: string) => (await stored(visitorId)).map((r) => r.source);

  it('writes the rows as they were given, each with an id of its own', async () => {
    const visitor = await visitorOf(a, site, true);
    const [one, two] = [
      beacon(visitor),
      beacon(visitor, { events: [], pageKey: 'p'.repeat(100), whole: null, cut: null }),
    ];
    // A member that is none of a page view's, the tenant of somebody else too, is not taken.
    const more = { ...one, tenant_id: b.tenantId, tenantId: b.tenantId, id: newId() };
    expect(await insertBeacon(db(), [more, two])).toBe(2);
    const rows = await stored<{ id: string; page_key: string }>(
      visitor,
      `tenant_id::text, id::text, site_id::text, version_id::text, page_key, events, source,
       to_char(at at time zone 'UTC', 'YYYY-MM-DD HH24:MI:SS.MS') as at`,
    );
    const expected = (row: BeaconRow) => ({
      tenant_id: a.tenantId,
      id: expect.any(String),
      site_id: site,
      version_id: row.versionId,
      page_key: row.pageKey,
      events: row.events,
      source: row.whole,
      at: '2026-12-31 10:00:00.123',
    });
    expect(rows).toHaveLength(2);
    expect(rows).toEqual(expect.arrayContaining([expected(one), expected(two)]));
    expect(new Set([...rows.map((r) => r.id), more.id]).size).toBe(3);
  });

  it('leaves the audit log, both outbox tables, jobs.due, the change log and feed.ticks as they were', async () => {
    const visitor = await visitorOf(a, site, true);
    /** Rows of the tenant in every table of its schema, and its pointers and ticks. */
    const counts = async () => {
      const out: Record<string, number> = {};
      await inTenantAs('admin', a, async (q) => {
        const tables = await q<{ name: string }>(
          `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relkind in ('r', 'p')
              and has_table_privilege(c.oid, 'select')`,
        );
        for (const { name } of tables) {
          out[name] = (await q<{ n: number }>(`select count(*)::int as n from tenant."${name}"`))[0]
            ?.n as number;
        }
        const ticks = 'select count(*)::int as n from feed.ticks where tenant_id = $1::uuid';
        out['feed.ticks'] = (await q<{ n: number }>(ticks, [a.tenantId]))[0]?.n as number;
      });
      await withConn('dispatch', a.target, async (c) => {
        const due = 'select count(*)::int as n from jobs.due where tenant_id = $1::uuid';
        out['jobs.due'] = Number((await c.query(due, [a.tenantId]))[0]?.n);
      });
      return out;
    };
    // One change first, so that a count that reads nothing would be seen. Its event is due in the far
    // future: no dispatcher of another test file takes its pointer meanwhile.
    const event = { topic: 'test.beacons', payload: {}, availableAt: new Date('2099-01-01') };
    await commitChange(db(), testChange('before-beacons', { events: () => [event] }));
    const before = await counts();
    expect(before).toMatchObject({
      site_beacons: expect.any(Number),
      change_log: expect.any(Number),
    });
    expect(before['feed.ticks']).toBeGreaterThan(0);
    expect((before.audit_log ?? 0) + (before.audit_log_v2 ?? 0)).toBeGreaterThan(0);
    expect((before.outbox ?? 0) + (before.outbox_v2 ?? 0)).toBeGreaterThan(0);
    expect(before['jobs.due']).toBeGreaterThan(0);
    const row = async () =>
      (
        await inTenantAs('admin', a, (q) =>
          q('select to_jsonb(v)::text as row from tenant.site_visitors v where id = $1::uuid', [
            visitor,
          ]),
        )
      )[0];
    const visitorBefore = await row();
    expect(await insertBeacon(db(), [beacon(visitor), beacon(visitor), beacon(newId())])).toBe(2);
    expect(await counts()).toEqual({
      ...before,
      site_beacons: (before.site_beacons as number) + 2,
    });
    expect(await row()).toEqual(visitorBefore);
  });

  it('keeps the whole source with advertising, the cut one without, the cut one when no whole one was given, and null for none', async () => {
    const [yes, no] = [await visitorOf(a, site, true), await visitorOf(a, site, false)];
    const given = [
      { whole: WHOLE, cut: CUT },
      { whole: null, cut: CUT },
      { whole: WHOLE, cut: null },
      { whole: null, cut: null },
    ];
    for (const source of given) {
      expect(await insertBeacon(db(), [beacon(yes, source), beacon(no, source)])).toBe(2);
    }
    // The ids are in the order of the calls, except within one millisecond; so as sets.
    const text = (list: unknown[]) => list.map((s) => JSON.stringify(s)).sort();
    const as = (s: typeof CUT | null) => (s === null ? null : { ref: s.ref, from: s.from });
    expect(text(await sources(yes))).toEqual(text([as(WHOLE), as(CUT), as(WHOLE), null]));
    expect(text(await sources(no))).toEqual(text([as(CUT), as(CUT), null, null]));
  });

  it('takes of a source its two members alone', async () => {
    const visitor = await visitorOf(a, site, true);
    const source = { ...CUT, from: null, address: '192.0.2.1' };
    await insertBeacon(db(), [beacon(visitor, { whole: source })]);
    expect(await sources(visitor)).toEqual([{ from: null, ref: CUT.ref }]);
  });

  it('writes nothing for a visitor who is gone, of another site or of the neighbour, also under the very same ids', async () => {
    const elsewhere = await visitorOf(a, otherSite, true);
    const theirs = await visitorOf(b, theirSite, true);
    const here = await visitorOf(a, site, true);
    expect(await insertBeacon(db(), [beacon(newId())])).toBe(0);
    expect(await insertBeacon(db(), [beacon(elsewhere)])).toBe(0);
    expect(await insertBeacon(db(), [beacon(theirs)])).toBe(0);
    expect(await insertBeacon(db(), [beacon(theirs, { siteId: theirSite })])).toBe(0);
    // One that is there beside the three that are not.
    const mixed = [beacon(newId()), beacon(elsewhere), beacon(here), beacon(theirs)];
    expect(await insertBeacon(db(), mixed)).toBe(1);
    expect(await stored(here)).toHaveLength(1);
    for (const t of [a, b]) {
      for (const id of [elsewhere, theirs]) expect(await stored(id, 'id', t)).toEqual([]);
    }
    // The neighbour has a site and a visitor of the same ids, with advertising: A's row decides.
    const [twinSite, twin] = [newId(), newId()];
    for (const t of [a, b]) {
      await add(t, 'sites', { id: twinSite });
      await visitorOf(t, twinSite, t === b, twin);
    }
    expect(await insertBeacon(db(), [beacon(twin, { siteId: twinSite })])).toBe(1);
    expect(await stored(twin)).toEqual([{ source: CUT }]);
    expect(await stored(twin, 'id', b)).toEqual([]);
  });

  /**
   * Runs `change` on the visitor's row in a transaction of its own, lets `insertBeacon` come while
   * the row is held, sees that it waits for that lock, commits, and answers what was written.
   */
  const during = (visitor: string, change: string, rows: BeaconRow[]) =>
    withConn('client', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const [self] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query(change, [visitor]);
      const writing = insertBeacon(db(), rows);
      // Handled at once, so that a failure while the lock is waited for is reported once, below.
      const settled = writing.catch(() => {});
      try {
        await waiting(self?.pid as number);
      } finally {
        await c.query('commit');
        await settled;
      }
      return writing;
    });
  /** Until a session waits for the one with this process id. */
  const waiting = (pid: number) =>
    withConn('migrator', a.target, async (c) => {
      const blocked = `select count(*)::int as n from pg_stat_activity
         where datname = current_database() and $1::int = any (pg_blocking_pids(pid))`;
      await vi.waitFor(
        async () => expect(Number((await c.query(blocked, [pid]))[0]?.n)).toBeGreaterThan(0),
        { timeout: 4000, interval: 20 },
      );
    });

  it('a withdrawal that holds the row while the page view waits: nothing after a deletion', async () => {
    const gone = await visitorOf(a, site, true);
    const stays = await visitorOf(a, site, true);
    const deletion = 'delete from tenant.site_visitors where id = $1::uuid';
    expect(await during(gone, deletion, [beacon(gone), beacon(stays), beacon(gone)])).toBe(1);
    expect(await stored(gone)).toEqual([]);
    expect(await stored(stays)).toHaveLength(1);
  });

  it('a withdrawal of advertising alone: the cut source, and with no cut one none', async () => {
    const visitor = await visitorOf(a, site, true);
    const off = 'update tenant.site_visitors set marketing = false where id = $1::uuid';
    expect(await during(visitor, off, [beacon(visitor)])).toBe(1);
    expect(await sources(visitor)).toEqual([CUT]);
    const second = await visitorOf(a, site, true);
    expect(await during(second, off, [beacon(second, { cut: null })])).toBe(1);
    expect(await sources(second)).toEqual([null]);
  });

  it('a yes to advertising given while the page view waits: the whole source', async () => {
    const visitor = await visitorOf(a, site, false);
    const on = 'update tenant.site_visitors set marketing = true where id = $1::uuid';
    expect(await during(visitor, on, [beacon(visitor)])).toBe(1);
    expect(await sources(visitor)).toEqual([WHOLE]);
  });

  it('holds the row until it is written: a withdrawal that comes after it finds the page view', async () => {
    const visitor = await visitorOf(a, site, true);
    // A lock on the site's row stops the write at its foreign key, after the visitor was locked.
    await withConn('client', a.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [a.tenantId]);
      const [self] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('select 1 from tenant.sites where id = $1::uuid for update', [site]);
      const writing = insertBeacon(db(), [beacon(visitor)]);
      const settled = writing.catch(() => {});
      try {
        await waiting(self?.pid as number);
        const taken = inTenantAs('client', a, (q) =>
          q('select 1 from tenant.site_visitors where id = $1::uuid for update nowait', [visitor]),
        );
        await expect(taken).rejects.toMatchObject({ code: '55P03' });
      } finally {
        await c.query('commit');
        await settled;
      }
      expect(await writing).toBe(1);
    });
    expect(await stored(visitor)).toHaveLength(1);
  });

  it('two at once for one visitor do not wait for each other', async () => {
    const visitor = await visitorOf(a, site, true);
    await inTenantAs('client', a, async (q) => {
      await q('select 1 from tenant.site_visitors where id = $1::uuid for share', [visitor]);
      const both = [1, 2].map(() => insertBeacon(db(), [beacon(visitor)]));
      expect(await Promise.all(both)).toEqual([1, 1]);
    });
    expect(await stored(visitor)).toHaveLength(2);
  });

  it('many at once, each in another order, beside withdrawals that lock in the order of the ids: no deadlock', async () => {
    const visitors: string[] = [];
    for (let i = 0; i < 12; i += 1) visitors.push(await visitorOf(a, site, true));
    const shuffled = (by: number) =>
      visitors.map((_, i) => beacon(visitors[(i * by + by) % visitors.length] as string));
    // 1, 5, 7 and 11 have no divisor in common with 12: each order names every visitor once.
    const writes = [1, 5, 7, 11, 1, 5, 7, 11].flatMap((by) => [
      insertBeacon(db(), shuffled(by)),
      commitChange(
        db(),
        testChange<string>('beacons-and-withdrawal', {
          apply: async (tx) => {
            await tx.query(
              `select 1 from tenant.site_visitors where id = any ($1::uuid[]) order by id for update`,
              [`{${visitors.join(',')}}`],
            );
            return 'x';
          },
        }),
      ),
    ]);
    const ended = await Promise.allSettled(writes);
    const failed = ended.flatMap((e) => (e.status === 'rejected' ? [String(e.reason)] : []));
    expect(failed).toEqual([]);
    expect(ended.filter((e) => e.status === 'fulfilled' && e.value === 12)).toHaveLength(8);
  });

  it('takes 1 to 500 rows, and refuses none and 501', async () => {
    const visitor = await visitorOf(a, site, true);
    const many = (n: number) => Array.from({ length: n }, () => beacon(visitor));
    await expect(insertBeacon(db(), [])).rejects.toBeInstanceOf(RangeError);
    await expect(insertBeacon(db(), many(501))).rejects.toBeInstanceOf(RangeError);
    expect(await stored(visitor)).toEqual([]);
    expect(await insertBeacon(db(), many(500))).toBe(500);
    expect(await stored(visitor)).toHaveLength(500);
  });

  it('refuses a handle that is not from getTenantDb, and one of the reporting copy', async () => {
    const visitor = await visitorOf(a, site, true);
    const real = db();
    const forged = { tenantId: real.tenantId, read: real.read } as TenantDb;
    await expect(insertBeacon(forged, [beacon(visitor)])).rejects.toBeInstanceOf(TypeError);
    const copy = getTenantDb(a.tenantId, 'client', { copy: 'reporting' });
    await expect(insertBeacon(copy, [beacon(visitor)])).rejects.toThrow(
      new TypeError('the reporting copy is read-only'),
    );
    expect(await stored(visitor)).toEqual([]);
  });

  it("stands under the tenant's cap on database work", async () => {
    const visitor = await visitorOf(a, site, true);
    try {
      setTenantWorkWaitMs(50);
      setTenantWorkLimit(a.tenantId, { max: 1, enforce: true });
      const held = await holdPlace();
      await expect(insertBeacon(db(), [beacon(visitor)])).rejects.toBeInstanceOf(TenantBusyError);
      await held();
      expect(await insertBeacon(db(), [beacon(visitor)])).toBe(1);
    } finally {
      setTenantWorkWaitMs(null);
      setTenantWorkLimit(a.tenantId, { max: 0, enforce: false });
    }
  });
  /** Takes the tenant's one place with a read; the answer gives it back. */
  const holdPlace = async () => {
    let end = () => {};
    const until = new Promise<void>((resolve) => {
      end = resolve;
    });
    const reading = db().read(() => until);
    await pollUntil(async () => tenantWorkInUse(a.tenantId) === 1);
    return async () => {
      end();
      await reading;
    };
  };

  const SECRET = 'visitor@example.test';
  const malformed: [string, unknown][] = [
    ['rows[1]', null],
    ['rows[1]', [SECRET]],
    ['rows[1].siteId', { siteId: SECRET }],
    ['rows[1].visitorId', { visitorId: undefined }],
    ['rows[1].versionId', { versionId: `${newId()} ` }],
    ['rows[1].pageKey', { pageKey: '' }],
    ['rows[1].pageKey', { pageKey: SECRET.repeat(6) }],
    ['rows[1].pageKey', { pageKey: `${SECRET}\0` }],
    ['rows[1].at', { at: SECRET }],
    ['rows[1].at', { at: new Date(Number.NaN) }],
    ['rows[1].at', { at: new Date(8.64e15) }],
    ['rows[1].events', { events: SECRET }],
    ['rows[1].events[1]', { events: ['view', { SECRET }] }],
    ['rows[1].events[0]', { events: [`${SECRET}\ud800`] }],
    // As PostgreSQL writes it: two texts, four quotes, two brackets, a comma and a blank.
    ['rows[1].events', { events: ['e'.repeat(3990), 'eee'] }],
    ['rows[1].whole', { whole: undefined }],
    ['rows[1].whole', { whole: SECRET }],
    ['rows[1].whole.from', { whole: { from: 7, ref: null } }],
    ['rows[1].whole.from', { whole: { from: 'f'.repeat(2001), ref: null } }],
    ['rows[1].cut', { cut: [SECRET] }],
    ['rows[1].cut.ref', { cut: { from: null } }],
    ['rows[1].cut.ref', { cut: { from: null, ref: 'h'.repeat(254) } }],
  ];
  it('names the member of a malformed row and never its value, before anything is opened', async () => {
    const visitor = await visitorOf(a, site, true);
    // A tenant nobody knows: whatever asked the database for it would answer with another error.
    const nowhere = getTenantDb(newId(), 'client');
    await expect(insertBeacon(nowhere, 'rows' as never)).rejects.toThrow(TypeError);
    for (const [member, over] of malformed) {
      const bad = over !== null && !Array.isArray(over) ? { ...beacon(visitor), ...over } : over;
      const error = await insertBeacon(nowhere, [beacon(visitor), bad as BeaconRow]).then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error, member).toBeInstanceOf(TypeError);
      expect(error?.message, member).toMatch(/^insertBeacon: rows\[1\]/);
      expect(
        error?.message.startsWith(`insertBeacon: ${member} `),
        `${member}: ${error?.message}`,
      ).toBe(true);
      expect(error?.message, member).not.toContain('example');
    }
  });

  it('takes what lies just inside each limit', async () => {
    const visitor = await visitorOf(a, site, true);
    const full = beacon(visitor, {
      events: ['e'.repeat(3989), 'eee'],
      at: new Date('0001-01-01T00:00:00Z'),
      // The characters that take the most room in JSON.
      whole: { from: '\u0001'.repeat(2000), ref: 'h'.repeat(253) },
    });
    expect(await insertBeacon(db(), [full])).toBe(1);
    const quoted = beacon(visitor, { events: ['"\\\n\u0001\u007f\u00e5\u{1f600}'.repeat(150)] });
    expect(await insertBeacon(db(), [quoted])).toBe(1);
    const rows = await stored<{ events: string[]; n: number }>(
      visitor,
      'events, octet_length(events::text) as n',
    );
    expect(rows.find((r) => r.events.length === 2)?.n).toBe(4000);
    expect(rows.find((r) => r.events.length === 1)).toEqual({
      events: [...quoted.events],
      n: Buffer.byteLength(JSON.stringify(quoted.events)),
    });
  });
});
