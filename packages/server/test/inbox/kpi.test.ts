// KINB1, the ingest of the unified inbox (autobuild/SPEC.md KINB1; docs/design/part-36.md 10): test-
// channel messages posted to `POST /api/inbox/hooks/test` of three tenants, every body of the third
// tenant delivered three times (the original and two replays), and the jobs run by the job
// harness between batches. Measured:
//   0 lost (every message posted has its staged row `stored` and its message record),
//   0 duplicates (one row and one record per provider message id, however often it came),
//   0 in a wrong tenant (a tenant's rows and records hold its own messages only);
//   the p95 of the webhook's answer, at most 150 ms;
//   the p95 from the webhook's call to the stored message record, at most 5 s.
// `pnpm test` (and so `pnpm verify`) runs a short form of 30 messages that proves the measurement
// works and prints its readings without timing targets; with `INBOX_KPI=1` it posts 600 messages
// (200 per tenant) and fails over a target. The three counts are checked in both forms.
import { performance } from 'node:perf_hooks';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { signTestWebhook, type TestWebhookBody } from '../../src/inbox/channels/test/webhook.ts';
import { registerServerJobs } from '../../src/index.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  removeKpiRows,
  rows,
} from './support.ts';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  configureJobs({});
});

const FULL = process.env.INBOX_KPI === '1';
/** Messages per tenant. */
const PER_TENANT = FULL ? 200 : 10;
/** Messages posted (to each tenant in turn) before the job harness runs. */
const BATCH = FULL ? 15 : 6;
/** The tenant whose every body is delivered again this many times. */
const REPLAYED = 2;
const REPLAYS = 2;
/** People writing to each tenant. */
const SENDERS = 20;

export const KINB1_ANSWER_TARGET_MS = 150;
export const KINB1_STORED_TARGET_MS = 5_000;

/** The 95th percentile of `samples` (nearest rank). */
export function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}
const ms = (n: number) => n.toFixed(1);

interface HookTenant extends InboxTenant {
  mark: string;
  account: string;
  secret: string;
}

let app: TestApp;
const tenants: HookTenant[] = [];

/** A bound CRM tenant with `inbox.core` and `inbox.test`, a test channel and its route. */
async function hookTenant(index: number): Promise<HookTenant> {
  const t = await inboxTenant(`kinb${index}`);
  await grantFeatures(t.tenantId, ['inbox.core', 'inbox.test', 'inbox.ai.reply']);
  const mark = `kinb${index}x${newId().replaceAll('-', '').slice(-8)}`;
  const channelId = newId();
  const account = `${mark}-account`;
  const secret = `${mark}-signing-secret`;
  const box = sealChannelSecrets(
    t.tenantId,
    { id: channelId, kind: 'test', externalId: account, settings: {} },
    { secret },
  );
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'test', 'KINB1 channel', $3, $4::jsonb, array['secret'])`,
      [tx.tenantId, channelId, account, JSON.stringify(box)],
    ),
  );
  await platformApi().inbox_route_claim(t.tenantId, 'test', account, channelId);
  return { ...t, mark, account, secret };
}

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  app = testApp();
  tenants.push(...(await Promise.all([0, 1, 2].map((i) => hookTenant(i)))));
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  for (const t of tenants) await platformApi().inbox_route_release(t.tenantId, 'test', t.account);
  const ids = tenants.map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
  if (FULL) expect(await removeKpiRows(ids)).toBe(0);
}, 120_000);

/** Posts one signed body; answers the status and how long the answer took. */
async function post(t: HookTenant, body: TestWebhookBody): Promise<{ status: number; ms: number }> {
  const raw = JSON.stringify(body);
  const started = performance.now();
  const res = await app.fetch(
    new Request(`https://app.erp.test${INBOX_TEST_HOOK_PATH}`, {
      method: 'POST',
      headers: signTestWebhook(t.secret, raw),
      body: raw,
    }),
  );
  await res.arrayBuffer();
  return { status: res.status, ms: performance.now() - started };
}

function body(t: HookTenant, id: string, n: number): TestWebhookBody {
  return {
    accountId: t.account,
    events: [
      {
        type: 'message',
        id,
        from: {
          id: `${t.mark}-visitor-${n % SENDERS}`,
          name: `${t.mark} visitor`,
          email: null,
          phone: null,
        },
        text: `${t.mark} message ${n}`,
        sentAt: new Date().toISOString(),
      },
    ],
  };
}

describe(`inbox ingest (${FULL ? 'KINB1, 600 messages' : 'short form, 30 messages'})`, () => {
  it('KINB1: messages over three tenants, one replayed twice: 0 lost, 0 duplicates, 0 in a wrong tenant; the webhook answer and the stored record in time', async () => {
    const answers: number[] = [];
    /** When each message was first posted (epoch ms), by tenant and provider id. */
    const postedAt = tenants.map(() => new Map<string, number>());
    const statuses = new Map<number, number>();
    const tenantIds = tenants.map((t) => t.tenantId);
    for (let start = 0; start < PER_TENANT; start += BATCH) {
      for (let n = start; n < Math.min(start + BATCH, PER_TENANT); n += 1) {
        for (const [i, t] of tenants.entries()) {
          const id = `${t.mark}-m${n}`;
          postedAt[i]?.set(id, Date.now());
          const deliveries = i === REPLAYED ? 1 + REPLAYS : 1;
          for (let d = 0; d < deliveries; d += 1) {
            const answer = await post(t, body(t, id, n));
            answers.push(answer.ms);
            statuses.set(answer.status, (statuses.get(answer.status) ?? 0) + 1);
          }
        }
      }
      const ran = await runJobsUntilIdle({ tenantIds });
      expect(ran.every((r) => tenantIds.includes(r.tenantId))).toBe(true);
      // The record index fill of main (records.index.fill) waits out its 60-second rule with
      // `again` after a publish; every other run, the ingest's above all, ends done.
      const waiting = (r: (typeof ran)[number]) =>
        r.job === 'records.index.fill' && r.outcome === 'again';
      expect(
        ran.filter((r) => r.outcome !== 'done' && !waiting(r)).map((r) => `${r.job} ${r.outcome}`),
      ).toEqual([]);
    }
    expect([...statuses.keys()]).toEqual([204]);

    let lost = 0;
    let duplicates = 0;
    let wrongTenant = 0;
    const toStored: number[] = [];
    for (const [i, t] of tenants.entries()) {
      const posted = postedAt[i] as Map<string, number>;
      const found = await rows<{
        external_id: string;
        state: string;
        record_id: string | null;
        created_at: Date | null;
        record: string | null;
      }>(
        t,
        `select m.external_id, m.state, r.id::text as record_id, r.created_at, r::text as record
           from tenant.inbox_messages m
           left join ${testRecordTable()} r
             on r.tenant_id = m.tenant_id and r.id = m.message_id and r.deleted_at is null
          where m.tenant_id = $1::uuid and m.direction = 'in'`,
      );
      const [records] = await rows<{ n: number }>(
        t,
        `select count(*)::int as n from ${testRecordTable()}
          where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null`,
        [t.bindings.inbox_message.typeId],
      );
      const byId = new Map<string, number>();
      for (const row of found) byId.set(row.external_id, (byId.get(row.external_id) ?? 0) + 1);
      duplicates += [...byId.values()].reduce((sum, count) => sum + (count - 1), 0);
      duplicates += Math.max(0, Number(records?.n ?? 0) - posted.size);
      for (const [id, at] of posted) {
        const row = found.find((r) => r.external_id === id);
        if (row?.state !== 'stored' || row.record_id === null || row.created_at === null) {
          lost += 1;
          continue;
        }
        toStored.push(new Date(row.created_at).getTime() - at);
      }
      const others = tenants.filter((o) => o !== t).map((o) => o.mark);
      for (const row of found) {
        const own = posted.has(row.external_id);
        const foreign = others.some((m) => row.external_id.includes(m) || row.record?.includes(m));
        if (!own || foreign) wrongTenant += 1;
      }
    }
    const answerP95 = p95(answers);
    const storedP95 = p95(toStored);
    console.log(
      `KINB1 ${PER_TENANT * tenants.length} messages (${answers.length} posts): lost ${lost}, duplicates ${duplicates}, wrong tenant ${wrongTenant}; webhook answer p95 ${ms(answerP95)} ms; to stored record p95 ${ms(storedP95)} ms`,
    );
    expect({ lost, duplicates, wrongTenant }).toEqual({ lost: 0, duplicates: 0, wrongTenant: 0 });
    expect(toStored).toHaveLength(PER_TENANT * tenants.length);
    expect(Number.isFinite(answerP95) && Number.isFinite(storedP95)).toBe(true);
    if (FULL) {
      expect(answerP95, 'the webhook answer over its target').toBeLessThanOrEqual(
        KINB1_ANSWER_TARGET_MS,
      );
      expect(storedP95, 'webhook to stored record over its target').toBeLessThanOrEqual(
        KINB1_STORED_TARGET_MS,
      );
    }
  }, 900_000);
});
