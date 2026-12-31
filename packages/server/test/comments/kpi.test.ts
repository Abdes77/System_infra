// The speed reading of comments (docs/design/part-07.md 9, KPI KC1), through the app as a signed-in
// member: the p95 of `comments.list` (first page) on a record with 5,000 comments, at most 50 ms.
// `pnpm test` (and so `pnpm verify`) runs a short form on 200 comments that proves the
// measurement works and prints its reading; with `COMMENTS_KPI=1` it seeds 5,000 comments (about
// 5 % replies, 2 % deleted, some deleted ones with a reply) and 20 activity rows, measures at
// least 50 calls after the warm-up calls and fails over the target.
//
// The rows are seeded in one `insert ... select generate_series` as the migrator, with ids from
// `gen_random_uuid()` (this test only: the rows never leave it), one second apart.
import { performance } from 'node:perf_hooks';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineActivityKind } from '../../src/activity/log.ts';
import { testApp } from '../../src/testing.ts';
import { AMOUNT, answer, DEAL, type Member, NAME, STAGE } from '../procedures/support.ts';
import { type CommentWorkspace, commentWorkspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.COMMENTS_KPI === '1';
/** Comments on the measured record. */
const ROWS = FULL ? 5_000 : 200;
/** Activity rows of the kind `test.kc1` on the same record. */
const EVENTS = 20;
const WARMUP = 5;
const CALLS = FULL ? 100 : 20;

export const KC1_TARGET_MS = 50;

defineActivityKind({ key: 'test.kc1', feature: 'records.comments', textKey: 'actor.unknown' });

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

const ms = (n: number) => n.toFixed(1);

/** Switches `records.comments` on for the tenant by an override row. */
async function switchOn(tenantId: string) {
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `insert into platform.features (key) values ('records.comments') on conflict do nothing`,
    );
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1::uuid, '{"records.comments": true}'::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId],
    );
  });
}

/**
 * Seeds `rows` comments on the record, one second apart, `n` = 1 the newest: every 20th a reply to
 * the next older comment, a top-level one (5 %); two in every 100 deleted (2 %): the 21st, 121st
 * ... (each the parent of a reply) and the 50th, 150th ... (top-level, no reply); and `EVENTS`
 * activity rows of `test.kc1` among the newest entries; then analyzes.
 */
async function seed(
  tenantId: string,
  typeId: string,
  recordId: string,
  authors: readonly string[],
  rows: number,
) {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await c.query(
      `with g as (select n, gen_random_uuid() as id from generate_series(1, $5::int) as n)
       insert into tenant.comments
         (tenant_id, id, type_id, record_id, parent_id, author_id, body, created_at, deleted_at)
       select $1::uuid, g.id, $2::uuid, $3::uuid,
              case when g.n % 20 = 0 then p.id end,
              ($4::uuid[])[1 + g.n % cardinality($4::uuid[])],
              'Comment number ' || g.n || ' of the speed reading',
              now() - make_interval(secs => g.n),
              case when g.n % 100 in (21, 50) then now() end
         from g left join g p on p.n = g.n + 1`,
      [tenantId, typeId, recordId, authors, rows],
    );
    await c.query(
      `insert into tenant.activity (tenant_id, id, type_id, record_id, kind, actor_user_id, at)
       select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, 'test.kc1', $4::uuid,
              now() - make_interval(secs => g * 3 + 0.5)
         from generate_series(1, $5::int) as g`,
      [tenantId, typeId, recordId, authors[0], EVENTS],
    );
    // The shape the reading claims: replies about 5 %, deleted 2 %, each reply younger than its
    // top-level parent, and deleted comments with a reply among them.
    const shape = await c.query<{
      replies: number;
      deleted: number;
      deletedParents: number;
      badReplies: number;
    }>(
      `select count(*) filter (where c.parent_id is not null)::int as replies,
              count(*) filter (where c.deleted_at is not null)::int as deleted,
              count(*) filter (where c.deleted_at is not null and exists (
                select 1 from tenant.comments r
                 where r.tenant_id = c.tenant_id and r.parent_id = c.id))::int as "deletedParents",
              count(*) filter (where c.parent_id is not null and not exists (
                select 1 from tenant.comments p
                 where p.tenant_id = c.tenant_id and p.id = c.parent_id and p.parent_id is null
                   and p.created_at < c.created_at))::int as "badReplies"
         from tenant.comments c
        where c.tenant_id = $1::uuid and c.type_id = $2::uuid and c.record_id = $3::uuid`,
      [tenantId, typeId, recordId],
    );
    expect(shape[0]).toEqual({
      replies: rows / 20 - 1,
      deleted: rows / 50,
      deletedParents: rows / 100,
      badReplies: 0,
    });
    await c.query('commit');
    await c.query('analyze tenant.comments');
    await c.query('analyze tenant.activity');
  });
}

let ws: CommentWorkspace;
let member: Member;
let record: string;
const app = testApp();

beforeAll(async () => {
  ws = await commentWorkspace();
  await switchOn(ws.tenantId);
  member = ws.members.admin;
  const created = await answer<{ id: string }>(
    app.as(member.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: {
        [NAME]: 'Speed deal',
        [STAGE]: 'lead',
        [AMOUNT]: { amount: 1000, currency: 'EUR' },
      },
    }),
  );
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  record = created.data.id;
  await seed(ws.tenantId, DEAL, record, [member.userId, ws.members.sales.userId], ROWS);
}, 300_000);

describe(`comments speed (${FULL ? 'KC1' : 'short form, 200 comments'})`, () => {
  it('KC1: comments.list, first page, on a record with many comments', async () => {
    const list = async () => {
      const res = await app
        .as(member.session, ws.host)
        .call('comments.list', { typeId: DEAL, recordId: record });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as { entries: { k: string }[]; nextCursor: string | null };
      expect(page.entries).toHaveLength(25);
      expect(page.nextCursor).not.toBeNull();
      expect(page.entries.some((e) => e.k === 'comment')).toBe(true);
    };
    for (let i = 0; i < WARMUP; i += 1) await list();
    const samples: number[] = [];
    for (let i = 0; i < Math.max(CALLS, FULL ? 50 : 0); i += 1) {
      const started = performance.now();
      await list();
      samples.push(performance.now() - started);
    }
    const reading = p95(samples);
    process.stdout.write(`KC1 p95 ${ms(reading)} ms over ${ROWS} comments\n`);
    expect(Number.isFinite(reading)).toBe(true);
    if (FULL) expect(reading, 'KC1 over its target').toBeLessThanOrEqual(KC1_TARGET_MS);
  }, 300_000);
});
