// KPI KU17.4 (autobuild/SPEC.md): `inbox.conversations.replyOptions` through the app as a signed-in
// member, on a WhatsApp conversation whose channel has 200 approved templates, with rows of 1,000
// other tenants in the tables it reads: p95 of 50 calls after the warm-up at most 150 ms, and no
// sequential scan of those tables in the plans of its queries.
//
// `pnpm test` (and so `pnpm verify`) runs a short form (3 tenants, 5 calls) that proves the
// measurement works and prints its reading without judging it; `INBOX_KPI=1` runs the full form
// and fails over the target.
//
// The other tenants are ids that exist in these rows only, seeded as the migrator in one
// `insert ... select generate_series` a table with ids from `gen_random_uuid()` (this test only:
// rows that never leave it). They are removed again and the tables analyzed, so the shared
// database keeps the shape of the other files' data. The plans are those of the statements the
// real call sends: `replyOptions` runs on a handle that writes each one down, then each is
// explained in the tenant with its own parameters.
import { performance } from 'node:perf_hooks';
import type { TenantDb, TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { testRecordTable } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type InboxBindings, publishedSchema, readBinding } from '../../src/inbox/binding.ts';
import { ingestStaged } from '../../src/inbox/ingest.ts';
import { boundInbox } from '../../src/inbox/leads.ts';
import { type ReplyOptions, replyOptions } from '../../src/inbox/reply-options.ts';
import { stageInbound } from '../../src/inbox/stage.ts';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  addChannel,
  grantFeatures,
  type InboxTenant,
  inChange,
  jobContext,
  messageRow,
  testMessage,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.INBOX_KPI === '1';
const OTHER_TENANTS = FULL ? 1_000 : 3;
/** Rows of each other tenant: conversations with their identity and key, and templates. */
const THREADS = 10;
const OTHER_TEMPLATES = 10;
const TEMPLATES = 200;
const WARMUP = FULL ? 10 : 2;
const CALLS = FULL ? 50 : 5;
export const KU17_4_TARGET_MS = 150;

/** The inbox tables the call reads; the record table is the fifth (`testRecordTable()`). */
const INBOX_TABLES = [
  'inbox_settings',
  'inbox_channels',
  'inbox_identities',
  'inbox_identity_keys',
  'inbox_threads',
  'inbox_wa_templates',
] as const;
const FEATURES = ['inbox.core', 'inbox.whatsapp', 'inbox.ai.reply'];

const app = testApp();
const others = Array.from({ length: OTHER_TENANTS }, () => newId());
let ws: Workspace;
let t: InboxTenant;
let conversationId = '';

type Query = (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;
/** As the migrator: `fn` in each tenant of `ids`, all in one transaction. */
const inTenants = (ids: readonly string[], fn: (q: Query, id: string) => Promise<void>) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    for (const id of ids) {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [id]);
      await fn((sql, params) => c.query(sql, params ?? []), id);
    }
    await c.query('commit');
  });
const tables = () => [...INBOX_TABLES.map((name) => `tenant.${name}`), testRecordTable()];
const analyze = () =>
  withConn('migrator', 'tenant', async (c) => {
    for (const table of tables()) await c.query(`analyze ${table}`);
  });

/** One other tenant's rows in every table the call reads. */
async function seedOther(q: Query, id: string): Promise<void> {
  const channel = newId();
  await q('insert into tenant.inbox_settings (tenant_id) values ($1::uuid)', [id]);
  await q(
    `insert into tenant.inbox_channels (tenant_id, id, kind, name, external_id)
     values ($1::uuid, $2::uuid, 'whatsapp', 'KPI channel', 'kpi')`,
    [id, channel],
  );
  await q(
    `with people as (
       insert into tenant.inbox_identities
         (tenant_id, id, channel_id, external_id, channel_kind, lead_id)
       select $1::uuid, gen_random_uuid(), $2::uuid, 'person ' || g, 'whatsapp', gen_random_uuid()
         from generate_series(1, $3::int) g
       returning id, external_id, lead_id
     ), keys as (
       insert into tenant.inbox_identity_keys (tenant_id, kind, value, identity_id, lead_id)
       select $1::uuid, 'phone', external_id, id, lead_id from people
     ), records as (
       insert into ${testRecordTable()} (tenant_id, id, type_id, data)
       select $1::uuid, gen_random_uuid(), $4::uuid, jsonb_build_object('person', id) from people
       returning id, (data ->> 'person')::uuid as person
     )
     insert into tenant.inbox_threads
       (tenant_id, conversation_id, type_id, channel_id, identity_id, last_inbound_at)
     select $1::uuid, id, $4::uuid, $2::uuid, person, now() from records`,
    [id, channel, THREADS, t.bindings.inbox_conversation.typeId],
  );
  await seedTemplates(q, id, channel, OTHER_TEMPLATES);
}

const seedTemplates = (q: Query, id: string, channelId: string, count: number) =>
  q(
    `insert into tenant.inbox_wa_templates
       (tenant_id, channel_id, name, language, status, components)
     select $1::uuid, $2::uuid, 'kpi_' || lpad(g::text, 4, '0'), 'en_US', 'approved',
            jsonb_build_array(jsonb_build_object('type', 'BODY', 'text',
              'Dear {{1}}, your appointment ' || g || ' is on {{2}}. ' || repeat('Welcome! ', 40)))
       from generate_series(1, $3::int) g`,
    [id, channelId, count],
  );

beforeAll(async () => {
  ws = await crmWorkspace();
  await grantFeatures(ws.tenantId, FEATURES);
  const bind = await answer(app.as(ws.members.admin.session, ws.host).call('inbox.settings.bind'));
  expect(bind.status, JSON.stringify(bind.data)).toBe(200);
  const schema = await publishedSchema(ws.tenantId);
  const bindings = (await readBinding(ws.db, schema)).bindings as InboxBindings;
  t = { tenantId: ws.tenantId, db: ws.db, schema, bindings };
  const channel = await addChannel(t, 'whatsapp');
  const { messageId } = await stageInbound(t.db, channel, {
    ...testMessage({ phone: '+15125550177' }),
    channel: 'whatsapp',
  });
  await ingestStaged(jobContext(t, messageId));
  conversationId = (await messageRow(t, messageId))?.conversation_id as string;
  // Held, so that the longest way is measured: the state and the end of the hold.
  await inChange(t.db, (tx) =>
    tx.query(
      `update tenant.inbox_threads
          set ai_paused_until = now() + interval '1 day', ai_paused_reason = 'member'
        where tenant_id = $1::uuid and conversation_id = $2::uuid`,
      [tx.tenantId, conversationId],
    ),
  );
  await inTenants([t.tenantId], async (q, id) => {
    await seedTemplates(q, id, channel.id, TEMPLATES);
  });
  await inTenants(others, seedOther);
  await analyze();
}, 300_000);

afterAll(async () => {
  let left = 0;
  const reversed = tables().reverse();
  await inTenants(others, async (q, id) => {
    for (const table of reversed) {
      await q(`delete from ${table} where tenant_id = $1::uuid`, [id]);
      const [row] = await q(`select count(*)::int as n from ${table} where tenant_id = $1::uuid`, [
        id,
      ]);
      left += Number(row?.n);
    }
  });
  if (t) {
    await inTenants([t.tenantId], async (q, id) => {
      await q('delete from tenant.inbox_wa_templates where tenant_id = $1::uuid', [id]);
    });
  }
  await analyze();
  expect(left).toBe(0);
}, 300_000);

interface Plan {
  'Node Type': string;
  'Relation Name'?: string;
  Plans?: Plan[];
}
const scansOf = (plan: Plan): string[] => [
  ...(plan['Node Type'] === 'Seq Scan' ? [String(plan['Relation Name'])] : []),
  ...(plan.Plans ?? []).flatMap(scansOf),
];

describe(`inbox.conversations.replyOptions (KU17.4${FULL ? '' : ', short form'})`, () => {
  it(`answers ${TEMPLATES} templates within its target`, async () => {
    const samples: number[] = [];
    for (let i = 0; i < WARMUP + CALLS; i += 1) {
      const started = performance.now();
      const res = await answer<ReplyOptions>(
        app
          .as(ws.members.admin.session, ws.host)
          .call('inbox.conversations.replyOptions', { id: conversationId }),
      );
      const took = performance.now() - started;
      if (i >= WARMUP) samples.push(took);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data.templates).toHaveLength(TEMPLATES);
      expect(res.data).toMatchObject({ maySend: true, ai: { state: 'paused' } });
    }
    samples.sort((x, y) => x - y);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1] as number;
    console.log(
      `KU17.4 replyOptions p95 ${p95.toFixed(1)} ms with ${TEMPLATES} templates and ${OTHER_TENANTS} other tenants (${CALLS} calls)`,
    );
    expect(samples).toHaveLength(CALLS);
    if (FULL) expect(p95, 'KU17.4 over its target').toBeLessThanOrEqual(KU17_4_TARGET_MS);
  }, 120_000);

  it('scans none of the tables it reads', async () => {
    const sent: { sql: string; params: readonly unknown[] }[] = [];
    const recording: TenantDb = {
      ...t.db,
      read: (fn) =>
        t.db.read((tx) => {
          const query = ((sql: string, params: readonly unknown[] = []) => {
            sent.push({ sql, params });
            return tx.query(sql, params as unknown[]);
          }) as TenantReadTx['query'];
          return fn({ ...tx, query });
        }),
    };
    const policy = systemPolicy();
    const store = createRecordStore({
      db: recording,
      schema: t.schema,
      policy,
      actor: { userId: ws.members.admin.userId, staffId: null, requestId: 'ku17.4' },
    });
    const options = await replyOptions(
      { db: recording, store, policy, features: FEATURES },
      await boundInbox(recording),
      conversationId,
    );
    expect(options.templates).toHaveLength(TEMPLATES);

    const text = sent.map((s) => s.sql).join('\n');
    for (const table of tables()) expect(text, `no statement reads ${table}`).toContain(table);
    const scanned: string[] = [];
    for (const { sql, params } of sent) {
      const [row] = await t.db.read((tx) =>
        tx.query<{ 'QUERY PLAN': { Plan: Plan }[] }>(
          `explain (format json) ${sql}`,
          params as unknown[],
        ),
      );
      const plan = row?.['QUERY PLAN'][0]?.Plan;
      expect(plan, sql).toBeDefined();
      scanned.push(...scansOf(plan as Plan));
    }
    const own = tables().map((table) => table.split('.').at(-1));
    // Over the few rows of the short form a scan can be the cheaper plan: only the full one judges.
    if (FULL) expect(scanned.filter((name) => own.includes(name))).toEqual([]);
  }, 60_000);
});
