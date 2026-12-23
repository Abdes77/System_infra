// T11AS01: the two id/time functions of `1120_lifecycle_schema.sql` (docs/design/part-11.md 2.1,
// section 3.1). The parts of the dated tables are ranges of `id` whose bounds come from
// `tenant_fn.uuid7_floor`, so every id `newId()` makes at time t must fall in
// [uuid7_floor(t), uuid7_floor(t + 1 ms)): many times, many ids in one millisecond, and the ids
// on both sides of a millisecond edge. `uuid7_time` reads the time back to the millisecond.
//
// The clock of `newId()` is a spy on `Date.now` that only moves forward, so each id is made at a
// known millisecond. The spy is never undone in this file: `newId()` keeps the last millisecond
// it used, and the file therefore starts and ends with fresh modules (vitest.config.ts, "moves the
// clock"), so no other file sees ids from this clock.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../src/id.ts';
import { closeConnections, tenantDatabases, withConn } from '../../src/testing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const DBS = tenantDatabases();
const BASE_MS = Date.UTC(2031, 0, 1); // after the real clock of any run, so `newId()` follows it
const clock = { ms: BASE_MS };
vi.spyOn(Date, 'now').mockImplementation(() => clock.ms);

interface Made {
  ms: number;
  /** Microseconds after `ms` within the same millisecond, for the time handed to SQL. */
  micros: number;
  id: string;
}

/** Ids made by `newId()` at known milliseconds: `perMs` ids in each of the given milliseconds. */
function makeIds(times: number[], perMs: number): Made[] {
  const out: Made[] = [];
  for (const ms of times) {
    clock.ms = ms;
    for (let i = 0; i < perMs; i++) out.push({ ms, micros: (i * 37) % 1000, id: newId() });
  }
  return out;
}

const iso = (ms: number, micros: number): string =>
  `${new Date(ms).toISOString().slice(0, 23)}${String(micros % 1000).padStart(3, '0')}Z`;

describe.each(DBS)('tenant_fn.uuid7_floor and uuid7_time in tenant database $id', ({ target }) => {
  const admin = <T>(text: string, params: unknown[] = []) =>
    withConn('admin', target, (c) => c.query(text, params) as Promise<T[]>);

  it('puts every id of newId() made at t in [uuid7_floor(t), uuid7_floor(t + 1 ms)), across many times and millisecond edges', async () => {
    // 400 milliseconds spread over more than a year, then 50 consecutive milliseconds (each edge between
    // them crossed), each with several ids; the clock only moves forward.
    // Each run starts after the last millisecond of the run before (one per tenant database).
    const start = clock.ms + 1_000;
    const spread = Array.from({ length: 400 }, (_, k) => start + k * 86_400_037 + (k % 7));
    const last = spread[spread.length - 1] ?? start;
    const consecutive = Array.from({ length: 50 }, (_, k) => last + 1_000 + k);
    const made = [...makeIds(spread, 3), ...makeIds(consecutive, 40)];
    // The ids carry the millisecond they were made in (no counter overflow moved one on).
    for (const m of made) {
      expect(Number.parseInt(m.id.replaceAll('-', '').slice(0, 12), 16), m.id).toBe(m.ms);
    }
    const rows = made.map((m) => ({ t: iso(m.ms, m.micros), id: m.id }));
    const bad = await admin(
      `select r.t, r.id,
              tenant_fn.uuid7_floor(r.t::timestamptz) as lo,
              tenant_fn.uuid7_floor(r.t::timestamptz + '1 millisecond'::interval) as hi,
              tenant_fn.uuid7_time(r.id::uuid) as at
         from jsonb_to_recordset($1::jsonb) as r(t text, id text)
        where not (tenant_fn.uuid7_floor(r.t::timestamptz) <= r.id::uuid
                   and r.id::uuid < tenant_fn.uuid7_floor(r.t::timestamptz + '1 millisecond'::interval)
                   and tenant_fn.uuid7_time(r.id::uuid) = date_trunc('milliseconds', r.t::timestamptz))`,
      [JSON.stringify(rows)],
    );
    expect(bad).toEqual([]);
    // Across an edge: the last id of one millisecond is below the floor of the next, which is at
    // most the first id of the next.
    const edge = await admin<{ n: number }>(
      `select count(*)::int as n
         from jsonb_to_recordset($1::jsonb) as r(t text, last_id text, next_first text)
        where not (r.last_id::uuid < tenant_fn.uuid7_floor(r.t::timestamptz + '1 millisecond'::interval)
                   and tenant_fn.uuid7_floor(r.t::timestamptz + '1 millisecond'::interval) <= r.next_first::uuid)`,
      [
        JSON.stringify(
          consecutive.slice(0, -1).map((ms, k) => {
            const mine = made.filter((m) => m.ms === ms);
            const next = made.filter((m) => m.ms === consecutive[k + 1]);
            return { t: iso(ms, 999), last_id: mine[mine.length - 1]?.id, next_first: next[0]?.id };
          }),
        ),
      ],
    );
    expect(edge[0]?.n).toBe(0);
  });

  it('reads back the millisecond: uuid7_time(uuid7_floor(t)) = date_trunc(milliseconds, t), and the floor has zeros after 48 bits', async () => {
    const bad = await admin(
      `select t, tenant_fn.uuid7_floor(t) as floor, tenant_fn.uuid7_time(tenant_fn.uuid7_floor(t)) as back
         from (select '1970-01-01T00:00:00Z'::timestamptz
                      + (n::float8 * 7919.123457) * '1 second'::interval as t
                 from generate_series(0, 20000) as n
               union all
               select x::timestamptz from unnest(array[
                 '1970-01-01T00:00:00Z', '1970-01-01T00:00:00.000999Z', '1999-12-31T23:59:59.999999Z',
                 '2026-12-31T23:59:59.999500Z', '2027-01-01T00:00:00Z', '2038-01-19T03:14:07.999999Z',
                 '10889-08-02T05:31:50.655999Z']) as x) as s
        where tenant_fn.uuid7_time(tenant_fn.uuid7_floor(t)) <> date_trunc('milliseconds', t)
           or right(replace(tenant_fn.uuid7_floor(t)::text, '-', ''), 20) <> repeat('0', 20)
           or tenant_fn.uuid7_floor(t) <> tenant_fn.uuid7_floor(date_trunc('milliseconds', t))`,
    );
    expect(bad).toEqual([]);
  });

  it('gives known values, and clamps times outside the 48-bit range', async () => {
    const [row] = await admin<Record<string, string>>(
      `select tenant_fn.uuid7_floor('2026-12-17T10:11:12.345678Z')::text as known,
              (tenant_fn.uuid7_time('01937a3b-1234-7abc-8def-0123456789ab') at time zone 'UTC')::text as back,
              tenant_fn.uuid7_floor('1969-07-20T20:17:00Z')::text as before_1970,
              tenant_fn.uuid7_floor('-infinity')::text as minus_infinity,
              tenant_fn.uuid7_floor('infinity')::text as infinity,
              (tenant_fn.uuid7_time('ffffffff-ffff-7fff-bfff-ffffffffffff') at time zone 'UTC')::text as top,
              tenant_fn.uuid7_floor(null) is null and tenant_fn.uuid7_time(null) is null as nulls`,
    );
    expect(row).toEqual({
      known: `${Date.UTC(2026, 11, 17, 10, 11, 12, 345)
        .toString(16)
        .padStart(12, '0')
        .replace(/^(.{8})(.{4})$/, '$1-$2')}-0000-0000-000000000000`,
      back: '2024-11-29 23:21:51.924',
      before_1970: '00000000-0000-0000-0000-000000000000',
      minus_infinity: '00000000-0000-0000-0000-000000000000',
      infinity: 'ffffffff-ffff-0000-0000-000000000000',
      top: '10889-08-02 05:31:50.655',
      nulls: true,
    });
  });
});
