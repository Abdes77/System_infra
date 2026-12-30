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
// Every job run between batches ends `done` in both forms, none excepted (TINB2S17): the record
// index fill (`records.index.fill`, started by the tenants' publishes) is registered with its
// test seam, a clock past its 60-second rule, so it fills the new tenants' few records at once
// instead of waiting with `again`. Both forms print a breakdown of the time to the stored record
// (`KINB1 breakdown ...`): the wait while the batch is posted, the runs before the message's own
// ingest (other ingests, the index fill, other jobs), the runner between runs and the own run up
// to the record, so a later rise shows its cause.
import { performance } from 'node:perf_hooks';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { configureJobs } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { FILL_DELAY_MS } from '@erp/records';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { signTestWebhook, type TestWebhookBody } from '../../src/inbox/channels/test/webhook.ts';
import { INBOX_INGEST_JOB } from '../../src/inbox/ingest.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  RECORD_INDEX_FILL_JOB,
  type RecordIndexFillRun,
  registerRecordIndexFillJob,
} from '../../src/jobs/records-index-fill.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  inChange,
  type JobTimer,
  removeKpiRows,
  rows,
  type TimedRun,
  timeJobRuns,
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
let timer: JobTimer;
/** The runs of `records.index.fill` (its `onRun` seam). */
const fillRuns: RecordIndexFillRun[] = [];

/** A bound CRM tenant with `inbox.core` and `inbox.test`, a test channel and its route. */
async function hookTenant(index: number): Promise<HookTenant> {
  const t = await inboxTenant(`kinb${index}`);
  // `totals.rollups` too: without it the job `totals.plan` of the tenant's publish ends `skipped`.
  const features = [
    'inbox.core',
    'inbox.test',
    'inbox.ai.reply',
    'webhooks.core',
    'totals.rollups',
    'invoicing.core',
  ];
  await grantFeatures(t.tenantId, features);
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
  // The index fill's seams first (`registerServerJobs()` then keeps this definition): its clock
  // is past the 60-second rule after a publish, so the fill ends `done` at once (TINB2S17).
  registerRecordIndexFillJob({
    now: () => new Date(Date.now() + FILL_DELAY_MS + 1_000),
    onRun: (run) => {
      fillRuns.push(run);
    },
  });
  registerServerJobs();
  timer = timeJobRuns();
  app = testApp();
  tenants.push(...(await Promise.all([0, 1, 2].map((i) => hookTenant(i)))));
}, 120_000);

afterAll(async () => {
  timer?.stop();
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

/** One `runJobsUntilIdle` between batches: when it started and ended (epoch ms) and what ran. */
interface Loop {
  start: number;
  end: number;
  /** When the batch's first post started (epoch ms). */
  posting: number;
  posts: number;
  ran: RanJob[];
}

/** A message as the breakdown sees it: its first post, its loop, its record's time (epoch ms). */
interface Stored {
  messageId: string;
  postedAt: number;
  loop: number;
  createdAt: number;
}

/** Where one message's time from its first post to its stored record went, in ms. */
interface Parts {
  total: number;
  /** Its batch still being posted (the loop starts after the batch's last post). */
  posting: number;
  /** Runs of `inbox.ingest` for other messages, in its loop before its own run. */
  otherIngest: number;
  /** Runs of `records.index.fill` in its loop before its own run. */
  indexFill: number;
  /** Runs of every other job in its loop before its own run. */
  otherJobs: number;
  /** The loop's time outside handlers before its own run: dispatch, fetch, runner. */
  runner: number;
  /** Its own run, from its start to the message record (assigning, the lead, the conversation). */
  ownRun: number;
}

const PART_NAMES = [
  'posting',
  'otherIngest',
  'indexFill',
  'otherJobs',
  'runner',
  'ownRun',
] as const;

/** The parts of one message's time, from the loop it was posted in and the timed runs. */
export function partsOf(m: Stored, loop: Loop, runs: readonly TimedRun[]): Parts {
  const own =
    runs.find(
      (r) => r.job === INBOX_INGEST_JOB && r.messageId === m.messageId && r.start <= m.createdAt,
    ) ?? null;
  const ownStart = own ? Math.min(own.start, m.createdAt) : m.createdAt;
  const before = runs.filter((r) => r !== own && r.start >= loop.start && r.end <= ownStart);
  const sum = (pick: (r: TimedRun) => boolean) =>
    before.filter(pick).reduce((total, r) => total + (r.end - r.start), 0);
  const otherIngest = sum((r) => r.job === INBOX_INGEST_JOB);
  const indexFill = sum((r) => r.job === RECORD_INDEX_FILL_JOB);
  const otherJobs = sum((r) => r.job !== INBOX_INGEST_JOB && r.job !== RECORD_INDEX_FILL_JOB);
  return {
    total: m.createdAt - m.postedAt,
    posting: loop.start - m.postedAt,
    otherIngest,
    indexFill,
    otherJobs,
    runner: ownStart - loop.start - otherIngest - indexFill - otherJobs,
    ownRun: m.createdAt - ownStart,
  };
}

const mean = (xs: readonly number[]) =>
  xs.length === 0 ? Number.NaN : xs.reduce((a, b) => a + b, 0) / xs.length;
const ms0 = (n: number) => (Number.isFinite(n) ? n.toFixed(0) : '-');

/** The breakdown lines the test prints (`KINB1 breakdown ...`). */
export function breakdown(input: {
  stored: readonly Stored[];
  loops: readonly Loop[];
  runs: readonly TimedRun[];
  steps: JobTimer['steps'];
  fills: readonly RecordIndexFillRun[];
}): string[] {
  const parts = input.stored.map((m) => partsOf(m, input.loops[m.loop] as Loop, input.runs));
  const cut = p95(parts.map((p) => p.total));
  const top = parts.filter((p) => p.total >= cut);
  const line = (of: readonly Parts[]) =>
    `${ms0(mean(of.map((p) => p.total)))} ms = ${PART_NAMES.map(
      (k) => `${k} ${ms0(mean(of.map((p) => p[k])))}`,
    ).join(' + ')}`;
  const byJob = new Map<string, number[]>();
  for (const r of input.runs) byJob.set(r.job, [...(byJob.get(r.job) ?? []), r.end - r.start]);
  const jobs = [...byJob]
    .sort((a, b) => b[1].reduce((x, y) => x + y, 0) - a[1].reduce((x, y) => x + y, 0))
    .map(
      ([job, t]) =>
        `${job} ${t.length} runs ${ms0(t.reduce((x, y) => x + y, 0))} ms (p50 ${ms0(median(t))}, p95 ${ms0(p95(t))})`,
    );
  const ingest = input.runs.filter((r) => r.job === INBOX_INGEST_JOB && r.messageId);
  const phase = (
    from: (r: TimedRun) => number | undefined,
    to: (r: TimedRun) => number | undefined,
  ) =>
    ms0(
      median(
        ingest
          .map((r) => {
            const a = from(r);
            const b = to(r);
            return a === undefined || b === undefined ? Number.NaN : b - a;
          })
          .filter(Number.isFinite),
      ),
    );
  const st = (r: TimedRun) => input.steps.get(r.messageId as string);
  const loopMs = input.loops.map((l) => l.end - l.start);
  const postMs = input.loops.map((l) => l.start - l.posting);
  return [
    `KINB1 breakdown, mean of all ${parts.length}: ${line(parts)}`,
    `KINB1 breakdown, mean of the ${top.length} at or over the p95 (${ms0(cut)} ms): ${line(top)}`,
    `KINB1 breakdown, batches: ${input.loops.length} of ${BATCH} messages per tenant x ${tenants.length} tenants (${input.loops[0]?.posts ?? 0} posts), posting p50 ${ms0(median(postMs))} ms max ${ms0(Math.max(...postMs))} ms; loop p50 ${ms0(median(loopMs))} ms p95 ${ms0(p95(loopMs))} ms max ${ms0(Math.max(...loopMs))} ms; index fill runs ${input.fills.length} (${input.fills.filter((f) => f.fill.done).length} done, ${ms0(input.fills.reduce((a, f) => a + f.ms, 0))} ms)`,
    `KINB1 breakdown, inbox.ingest run p50 by step: assign ${phase(
      (r) => r.start,
      (r) => st(r)?.[2],
    )} ms, records ${phase(
      (r) => st(r)?.[2],
      (r) => st(r)?.[3],
    )} ms, updates ${phase(
      (r) => st(r)?.[3],
      (r) => st(r)?.[4],
    )} ms, commit ${phase(
      (r) => st(r)?.[4],
      (r) => r.end,
    )} ms`,
    `KINB1 breakdown, job runs: ${jobs.join('; ')}`,
  ];
}

/** The median of `samples`. */
function median(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.floor((sorted.length - 1) / 2)] as number;
}

describe(`inbox ingest (${FULL ? 'KINB1, 600 messages' : 'short form, 30 messages'})`, () => {
  it('KINB1: messages over three tenants, one replayed twice: 0 lost, 0 duplicates, 0 in a wrong tenant; the webhook answer and the stored record in time; every job run done', async () => {
    const answers: number[] = [];
    /** When each message was first posted (epoch ms), by tenant and provider id. */
    const postedAt = tenants.map(() => new Map<string, number>());
    const statuses = new Map<number, number>();
    const tenantIds = tenants.map((t) => t.tenantId);
    const loops: Loop[] = [];
    // The publishes of the setup (provision, binding) start the index fill and other jobs: run
    // them before the first batch, so the first batch does not wait for the setup's work.
    const setup = await runJobsUntilIdle({ tenantIds });
    expect(setup.filter((r) => r.outcome !== 'done').map((r) => `${r.job} ${r.outcome}`)).toEqual(
      [],
    );
    const setupRuns = timer.runs.length;
    for (let start = 0; start < PER_TENANT; start += BATCH) {
      const posting = Date.now();
      let posts = 0;
      for (let n = start; n < Math.min(start + BATCH, PER_TENANT); n += 1) {
        for (const [i, t] of tenants.entries()) {
          const id = `${t.mark}-m${n}`;
          postedAt[i]?.set(id, Date.now());
          const deliveries = i === REPLAYED ? 1 + REPLAYS : 1;
          for (let d = 0; d < deliveries; d += 1) {
            const answer = await post(t, body(t, id, n));
            answers.push(answer.ms);
            posts += 1;
            statuses.set(answer.status, (statuses.get(answer.status) ?? 0) + 1);
          }
        }
      }
      const loopStart = Date.now();
      const ran = await runJobsUntilIdle({ tenantIds });
      loops.push({ start: loopStart, end: Date.now(), posting, posts, ran });
      expect(ran.every((r) => tenantIds.includes(r.tenantId))).toBe(true);
      // Every run ends done: no job, no outcome excepted (TINB2S17).
      expect(ran.filter((r) => r.outcome !== 'done').map((r) => `${r.job} ${r.outcome}`)).toEqual(
        [],
      );
    }
    expect([...statuses.keys()]).toEqual([204]);
    // The seam took effect: the fill ran for every tenant and its last run ended done.
    for (const tenantId of tenantIds) {
      expect(fillRuns.filter((r) => r.tenantId === tenantId).at(-1)?.fill.done).toBe(true);
    }

    let lost = 0;
    let duplicates = 0;
    let wrongTenant = 0;
    const toStored: number[] = [];
    const stored: Stored[] = [];
    for (const [i, t] of tenants.entries()) {
      const posted = postedAt[i] as Map<string, number>;
      const found = await rows<{
        external_id: string;
        message_id: string;
        state: string;
        record_id: string | null;
        created_at: Date | null;
        record: string | null;
      }>(
        t,
        `select m.external_id, m.message_id::text as message_id, m.state, r.id::text as record_id,
                r.created_at, r::text as record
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
        const createdAt = new Date(row.created_at).getTime();
        toStored.push(createdAt - at);
        const n = Number(id.slice(id.lastIndexOf('-m') + 2));
        stored.push({
          messageId: row.message_id,
          postedAt: at,
          loop: Math.floor(n / BATCH),
          createdAt,
        });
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
    const lines = breakdown({
      stored,
      loops,
      runs: timer.runs.slice(setupRuns),
      steps: timer.steps,
      fills: fillRuns,
    });
    console.log(lines.join('\n'));
    expect(lines.length).toBeGreaterThan(0);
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
