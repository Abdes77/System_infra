// KPI KINB12 (autobuild/SPEC.md; docs/design/part-36.md 13 L2-L4), through the app as a signed-in
// member:
//   - 3 tenants, 300 people (100 a tenant) each writing on 2 test channels with a shared email
//     address or phone number, through the test channel's webhook and the ingest run with more
//     than one worker at a time: every person has exactly one lead;
//   - then, in the first tenant, 10,000 leads and 2,000 messages of one lead: the p95 of
//     `inbox.leads.list` (first page of 50) at most 300 ms, and of a page of that lead's
//     `inbox.leads.timeline` at most 300 ms.
// `pnpm test` (and so `pnpm verify`) runs a short form (12 people, 200 leads, 150 messages) that
// proves the measurement works and prints its readings without judging them; with `INBOX_KPI=1`
// the full form measures at least 50 calls after the warm-up and fails over a target.
//
// The ingest runs as the queue's workers would: each staged message's handler `ingestStaged`
// with its own job context, `INGEST_WORKERS` of them at a time over all three tenants, a failed
// run tried again (the queue's retry). The bulk rows are seeded in one `insert ... select
// generate_series` each, as the migrator (the record store has no bulk create), with ids from
// `gen_random_uuid()` (this test only: rows that never leave it); the record index is then filled
// and every indexed field is `ready` before anything is timed (docs/HOWTO.md "Flag a field
// indexed").
import { performance } from 'node:perf_hooks';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { ensureRecordIndexFields, fillRecordIndex } from '@erp/records';
import { testIndexTable, testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { signTestWebhook, type TestWebhookBody } from '../../src/inbox/channels/test/webhook.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  removeKpiRows,
  rows,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.INBOX_KPI === '1';
const TENANTS = 3;
/** People per tenant. */
const PEOPLE = FULL ? 100 : 4;
/** Leads seeded in bulk in the first tenant, besides the people's. */
const LEADS = FULL ? 10_000 : 200;
/** Messages seeded in bulk on one lead of the first tenant. */
const MESSAGES = FULL ? 2_000 : 150;
const INGEST_WORKERS = 8;
const WARMUP = FULL ? 10 : 3;
const CALLS = FULL ? 60 : 10;

export const KINB12_LIST_TARGET_MS = 300;
export const KINB12_TIMELINE_TARGET_MS = 300;

/** The 95th percentile of `samples` (nearest rank). */
function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}
const ms = (n: number) => n.toFixed(1);

interface KpiTenant extends InboxTenant {
  ws: Workspace;
  channels: { id: string; account: string; secret: string }[];
}

const app = testApp();
const tenants: KpiTenant[] = [];
const hookHost = `app.${process.env.APP_DOMAIN ?? 'erp.test'}`;

/** A CRM tenant, bound, with `inbox.core` and `inbox.test` and two test channels with routes. */
async function kpiTenant(): Promise<KpiTenant> {
  const ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, ['inbox.core', 'inbox.test']);
  const bound = await answer(app.as(ws.members.admin.session, ws.host).call('inbox.settings.bind'));
  expect(bound.status, JSON.stringify(bound.data)).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  const t: KpiTenant = { ws, tenantId: ws.tenantId, db: ws.db, schema, bindings, channels: [] };
  for (let i = 0; i < 2; i += 1) {
    const id = newId();
    const account = `kinb12-${id}`;
    const secret = `secret-${newId()}`;
    const box = sealChannelSecrets(
      t.tenantId,
      { id, kind: 'test', externalId: account, settings: {} },
      { secret },
    );
    await inChange(t.db, (tx) =>
      tx.query(
        `insert into tenant.inbox_channels
           (tenant_id, id, kind, name, external_id, secret_box, secret_names)
         values ($1::uuid, $2::uuid, 'test', $3, $4, $5::jsonb, array['secret'])`,
        [tx.tenantId, id, `Channel ${i + 1}`, account, JSON.stringify(box)],
      ),
    );
    await platformApi().inbox_route_claim(t.tenantId, 'test', account, id);
    t.channels.push({ id, account, secret });
  }
  return t;
}

/** The person's shared key: even people an email address, odd people a phone number. */
const keyOf = (p: number) =>
  p % 2 === 0
    ? { email: `person${p}@kinb12.example.test`, phone: null }
    : { email: null, phone: `+1512555${String(100 + p).padStart(4, '0')}` };

/** Posts the people's messages on channel `c` to the webhook, at most 50 events a body. */
async function postMessages(t: KpiTenant, c: number): Promise<void> {
  const channel = t.channels[c] as KpiTenant['channels'][number];
  for (let from = 0; from < PEOPLE; from += 50) {
    const body: TestWebhookBody = {
      accountId: channel.account,
      events: Array.from({ length: Math.min(50, PEOPLE - from) }, (_, k) => {
        const p = from + k;
        return {
          type: 'message' as const,
          id: `p${p}-c${c}`,
          from: { id: `person${p}-on-${c}`, name: `Person ${p}`, ...keyOf(p) },
          text: `Person ${p} writes on channel ${c + 1}`,
          sentAt: new Date(Date.now() - (PEOPLE - p) * 1000 - c * 500).toISOString(),
        };
      }),
    };
    const raw = JSON.stringify(body);
    const res = await app.fetch(
      new Request(`https://${hookHost}${INBOX_TEST_HOOK_PATH}`, {
        method: 'POST',
        headers: signTestWebhook(channel.secret, raw),
        body: raw,
      }),
    );
    expect(res.status).toBe(204);
  }
}

/** Runs the ingest of every staged message, `INGEST_WORKERS` at a time, retrying a failed run. */
async function ingestAll(): Promise<void> {
  const work: { t: KpiTenant; messageId: string }[] = [];
  for (const t of tenants) {
    const staged = await rows<{ message_id: string }>(
      t,
      `select message_id from tenant.inbox_messages
        where tenant_id = $1::uuid and state = 'staged' order by received_at, message_id`,
    );
    for (const r of staged) work.push({ t, messageId: r.message_id });
  }
  // Interleave the tenants and put each person's two messages close together.
  work.sort((x, y) => (x.messageId < y.messageId ? -1 : 1));
  let next = 0;
  const worker = async () => {
    for (;;) {
      const item = work[next++];
      if (!item) return;
      for (let attempt = 1; ; attempt += 1) {
        try {
          await ingestStaged(jobContext(item.t, item.messageId));
          break;
        } catch (error) {
          if (attempt >= 5) throw error;
        }
      }
    }
  };
  await Promise.all(Array.from({ length: INGEST_WORKERS }, worker));
}

/** As the migrator in the tenant: `fn` in one transaction. */
function asMigrator<T>(
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn((sql, params) => c.query(sql, params ?? []));
    await c.query('commit');
    return out;
  });
}

const STAMP = `to_char((%s) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const stamp = (expr: string) => STAMP.replace('%s', expr);

/** `LEADS` lead records and their inbox state, one second apart, every third one unread. */
async function seedLeads(t: KpiTenant): Promise<void> {
  const f = t.bindings.lead.fields;
  await asMigrator(t.tenantId, async (q) => {
    await q(
      `with seeded as (
         insert into ${testRecordTable()} (tenant_id, id, type_id, data)
         select $1::uuid, gen_random_uuid(), $2::uuid,
                jsonb_build_object(
                  $3::text, 'KPI lead ' || g,
                  $4::text, jsonb_build_array(case when g % 2 = 0 then 'email' else 'test' end),
                  $5::text, ${stamp("now() - interval '1 hour' - make_interval(secs => g)")},
                  $6::text, 'KPI message ' || g,
                  $7::text, case when g % 2 = 0 then 'email' else 'test' end)
           from generate_series(1, $8::int) as g
         returning id, (data ->> $5::text)::timestamptz as at
       )
       insert into tenant.inbox_lead_state
         (tenant_id, lead_id, type_id, unread_count, last_inbound_at, last_message_at)
       select $1::uuid, id, $2::uuid,
              case when row_number() over (order by at desc) % 3 = 0 then 2 else 0 end, at, at
         from seeded`,
      [
        t.tenantId,
        t.bindings.lead.typeId,
        f.name,
        f.channels,
        f.last_message_at,
        f.last_message_preview,
        f.last_channel,
        LEADS,
      ],
    );
  });
}

/** `MESSAGES` inbound messages of the lead's two conversations, two at each `sent_at`. */
async function seedMessages(
  t: KpiTenant,
  threads: { conversation_id: string; channel_id: string }[],
): Promise<void> {
  const [one, two] = threads as [(typeof threads)[0], (typeof threads)[0]];
  const m = t.bindings.inbox_message.fields;
  await asMigrator(t.tenantId, async (q) => {
    await q(
      `with seeded as (
         insert into ${testRecordTable()} (tenant_id, id, type_id, data)
         select $1::uuid, gen_random_uuid(), $2::uuid,
                jsonb_build_object(
                  $3::text, case when g % 2 = 0 then $11::text else $13::text end,
                  $4::text, 'in',
                  $5::text, 'customer',
                  $6::text, 'KPI message body ' || g,
                  $7::text, 'KPI message ' || g,
                  $8::text, ${stamp("now() - interval '2 hours' - make_interval(secs => g / 2)")},
                  $9::text, 'text')
           from generate_series(1, $10::int) as g
         returning id, (data ->> $3::text)::uuid as conversation_id,
                   (data ->> $8::text)::timestamptz as at
       )
       insert into tenant.inbox_messages
         (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
          command_id, received_at)
       select $1::uuid, id, $2::uuid, conversation_id,
              case when conversation_id = $11::uuid then $12::uuid else $14::uuid end,
              'in', 'stored', gen_random_uuid(), at
         from seeded`,
      [
        t.tenantId,
        t.bindings.inbox_message.typeId,
        m.conversation,
        m.direction,
        m.author,
        m.body,
        m.preview,
        m.sent_at,
        m.kind,
        MESSAGES,
        one.conversation_id,
        one.channel_id,
        two.conversation_id,
        two.channel_id,
      ],
    );
  });
}

/** Every indexed field of the tenant's types `ready`: the fill run with a clock past its rule. */
async function fillIndex(t: KpiTenant): Promise<void> {
  await ensureRecordIndexFields(t.db, t.schema);
  const budget = { remainingMs: () => 60_000, expired: () => false };
  for (let i = 0; i < 100; i += 1) {
    const result = await fillRecordIndex(t.db, t.schema, budget, {
      now: () => new Date(Date.now() + 120_000),
    });
    if (result.done) break;
  }
  const notReady = await rows<{ n: number }>(
    t,
    `select count(*)::int as n from tenant.record_index_fields
      where tenant_id = $1::uuid and not ready`,
  );
  expect(Number(notReady[0]?.n)).toBe(0);
  await asMigrator(t.tenantId, async (q) => {
    await q(`analyze ${testRecordTable()}`);
    await q(`analyze ${testIndexTable()}`);
    await q('analyze tenant.inbox_lead_state');
    await q('analyze tenant.inbox_messages');
  });
}

/** The durations of `calls` calls of `fn` after `warmup` calls; each call checks its answer. */
async function timed(fn: () => Promise<void>, warmup: number, calls: number): Promise<number[]> {
  for (let i = 0; i < warmup; i += 1) await fn();
  const out: number[] = [];
  for (let i = 0; i < calls; i += 1) {
    const started = performance.now();
    await fn();
    out.push(performance.now() - started);
  }
  return out;
}

beforeAll(async () => {
  tenants.push(...(await Promise.all(Array.from({ length: TENANTS }, () => kpiTenant()))));
}, 300_000);

/**
 * Removes the bulk rows again and analyzes, so the database the other test files share keeps the
 * shape of their own data (the plans `packages/records/test/index-plan-statements.test.ts` checks
 * depend on it).
 */
async function removeBulk(t: KpiTenant): Promise<void> {
  const lead = t.bindings.lead;
  const message = t.bindings.inbox_message;
  await asMigrator(t.tenantId, async (q) => {
    await q(
      `create temp table kinb12_bulk on commit drop as
         select id from ${testRecordTable()}
          where tenant_id = $1::uuid
            and ((type_id = $2::uuid and data ->> $3::text like 'KPI lead %')
              or (type_id = $4::uuid and data ->> $5::text like 'KPI message body %'))`,
      [t.tenantId, lead.typeId, lead.fields.name, message.typeId, message.fields.body],
    );
    for (const [table, column] of [
      [testIndexTable(), 'record_id'],
      ['tenant.inbox_lead_state', 'lead_id'],
      ['tenant.inbox_messages', 'message_id'],
      [testRecordTable(), 'id'],
    ] as const) {
      await q(
        `delete from ${table} where tenant_id = $1::uuid
            and ${column} in (select id from kinb12_bulk)`,
        [t.tenantId],
      );
    }
  });
  await asMigrator(t.tenantId, async (q) => {
    await q(`analyze ${testRecordTable()}`);
    await q(`analyze ${testIndexTable()}`);
  });
}

afterAll(async () => {
  if (tenants[0]) await removeBulk(tenants[0]);
  for (const t of tenants) {
    for (const c of t.channels)
      await platformApi().inbox_route_release(t.tenantId, 'test', c.account);
  }
  if (FULL) expect(await removeKpiRows(tenants.map((t) => t.tenantId))).toBe(0);
}, 120_000);

describe(`inbox leads (KINB12${FULL ? '' : ', short form'})`, () => {
  it('every person writing on two channels with one address or number has exactly one lead', async () => {
    for (const t of tenants) {
      await Promise.all([postMessages(t, 0), postMessages(t, 1)]);
    }
    await ingestAll();
    for (const t of tenants) {
      const stored = await rows<{ state: string; n: number }>(
        t,
        `select state, count(*)::int as n from tenant.inbox_messages
          where tenant_id = $1::uuid group by state`,
      );
      expect(stored.map((r) => [r.state, Number(r.n)])).toEqual([['stored', PEOPLE * 2]]);
      const identities = await rows<{ external_id: string; lead_id: string | null }>(
        t,
        `select external_id, lead_id from tenant.inbox_identities where tenant_id = $1::uuid`,
      );
      expect(identities).toHaveLength(PEOPLE * 2);
      const leadOf = new Map<number, Set<string>>();
      for (const i of identities) {
        const p = Number(/^person(\d+)-on-/.exec(i.external_id)?.[1]);
        const set = leadOf.get(p) ?? new Set<string>();
        set.add(String(i.lead_id));
        leadOf.set(p, set);
      }
      expect(leadOf.size).toBe(PEOPLE);
      for (const [p, leads] of leadOf) expect(leads.size, `person ${p}`).toBe(1);
      const distinct = new Set([...leadOf.values()].map((s) => [...s][0]));
      expect(distinct.size, 'one lead per person, none shared').toBe(PEOPLE);
      const records = await rows<{ n: number }>(
        t,
        `select count(*)::int as n from ${testRecordTable()}
          where tenant_id = $1::uuid and type_id = $2::uuid and deleted_at is null`,
        [t.bindings.lead.typeId],
      );
      expect(Number(records[0]?.n)).toBe(PEOPLE);
    }
  }, 600_000);

  it('inbox.leads.list (first page of 50) and a timeline page answer within their targets', async () => {
    const t = tenants[0] as KpiTenant;
    // Person 0's lead: two conversations, one per channel.
    const threads = await rows<{ conversation_id: string; channel_id: string; lead_id: string }>(
      t,
      `select th.conversation_id, th.channel_id, i.lead_id
         from tenant.inbox_threads th
         join tenant.inbox_identities i on i.tenant_id = th.tenant_id and i.id = th.identity_id
        where th.tenant_id = $1::uuid and i.external_id in ('person0-on-0', 'person0-on-1')
        order by th.channel_id`,
    );
    expect(threads).toHaveLength(2);
    const leadId = threads[0]?.lead_id as string;
    await seedLeads(t);
    await seedMessages(t, threads);
    await fillIndex(t);

    const session = t.ws.members.admin.session;
    const host = t.ws.host;
    const list = async () => {
      const res = await app.as(session, host).call('inbox.leads.list', { limit: 50 });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as { items: { lastMessageAt: string | null }[]; nextCursor: string };
      expect(page.items).toHaveLength(50);
      expect(page.nextCursor).not.toBeNull();
      const times = page.items.map((i) => Date.parse(i.lastMessageAt as string));
      expect(times).toEqual([...times].sort((a, b) => b - a));
    };
    const timeline = async () => {
      const res = await app.as(session, host).call('inbox.leads.timeline', { leadId });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const page = res.data as { items: { channel: string | null }[]; nextCursor: string };
      expect(page.items).toHaveLength(100);
      expect(page.nextCursor).not.toBeNull();
      expect(new Set(page.items.map((i) => i.channel))).toEqual(new Set(['test']));
    };
    const listSamples = await timed(list, WARMUP, CALLS);
    const timelineSamples = await timed(timeline, WARMUP, CALLS);
    const listP95 = p95(listSamples);
    const timelineP95 = p95(timelineSamples);
    console.log(
      `KINB12 leads.list p95 ${ms(listP95)} ms over ${LEADS + PEOPLE} leads; timeline p95 ${ms(timelineP95)} ms over ${MESSAGES + 2} messages (${CALLS} calls each)`,
    );
    expect(Number.isFinite(listP95) && Number.isFinite(timelineP95)).toBe(true);
    if (FULL) {
      expect(listP95, 'KINB12 leads.list over its target').toBeLessThanOrEqual(
        KINB12_LIST_TARGET_MS,
      );
      expect(timelineP95, 'KINB12 timeline over its target').toBeLessThanOrEqual(
        KINB12_TIMELINE_TARGET_MS,
      );
    }
  }, 600_000);
});
