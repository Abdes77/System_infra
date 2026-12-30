// KINB4, Meta's webhook (autobuild/SPEC.md KINB4; step TINB2S06; docs/design/part-36.md 5 and 6):
//   1. Every recorded source fixture of WhatsApp, Messenger and Instagram (`whatsapp/fixtures.ts`
//      and `messenger/fixtures.ts`, ported from the owner's repository), posted signed to
//      `POST /api/inbox/hooks/meta` for a tenant's own accounts, is staged exactly as the
//      adapter's per-entry parser reads it, and the ingest stores every staged message.
//   2. Mixed webhooks (WhatsApp, Messenger and Instagram, some bodies naming accounts of two
//      tenants) over three tenants, every body of the third tenant delivered twice: 0 lost, 0
//      duplicates, 0 in a wrong tenant, and the p95 of the answer at most 150 ms, printed as
//      `KINB4 ...`.
// `pnpm test` (and so `pnpm verify`) runs the short form (30 webhooks, the counts checked, no timing
// target); with `INBOX_KPI=1` it posts 300 webhooks and fails over the target (the pattern of
// `test/inbox/kpi.test.ts`).
import { performance } from 'node:perf_hooks';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { FILL_DELAY_MS } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { NormalizedInbound } from '../../../src/inbox/channels/contract.ts';
import { metaAppIdFromEnv } from '../../../src/inbox/messenger/credentials.ts';
import { parseMetaMessagingEntry } from '../../../src/inbox/messenger/webhook.ts';
import { metaSignature } from '../../../src/inbox/meta/signature.ts';
import { parseWhatsAppEntry } from '../../../src/inbox/whatsapp/webhook.ts';
import { registerServerJobs } from '../../../src/index.ts';
import { registerRecordIndexFillJob } from '../../../src/jobs/records-index-fill.ts';
import { INBOX_META_HOOK_PATH } from '../../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../../src/testing.ts';
import { INBOUND_FIXTURES as MESSENGER_FIXTURES, mid } from '../messenger/fixtures.ts';
import {
  grantFeatures,
  type InboxTenant,
  inboxTenant,
  type MetaChannel,
  metaChannel,
  releaseFixtureRoutes,
  removeKpiRows,
  rows,
  uniqueGraphId,
} from '../support.ts';
import { INBOUND_FIXTURES as WHATSAPP_FIXTURES } from '../whatsapp/fixtures.ts';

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

const FULL = process.env.INBOX_KPI === '1';
/** Webhooks posted in part 2 (before the replays). */
const WEBHOOKS = FULL ? 300 : 30;
/** The tenant whose every body is delivered again. */
const REPLAYED = 2;
export const KINB4_ANSWER_TARGET_MS = 150;

const APP_SECRET = `kinb4-app-secret-${newId()}`;
const savedSecret = process.env.META_APP_SECRET;

interface KpiTenant extends InboxTenant {
  whatsapp: MetaChannel;
  messenger: MetaChannel;
  instagram: MetaChannel;
}

let app: TestApp;
const tenants: KpiTenant[] = [];

async function kpiTenant(index: number): Promise<KpiTenant> {
  const t = await inboxTenant(`kinb4${index}`);
  // Every job a stored message starts runs to its end: without the keys the runner skips
  // `inbox.reply` (the tenant's AI settings are off, so it answers nothing), `webhooks.fanout`
  // (the tenant has no endpoint, so it queues nothing) and `invoicing.recalc` (no invoices).
  // `totals.rollups` too: without it the job `totals.plan` of the tenant's publish ends `skipped`.
  await grantFeatures(t.tenantId, [
    'inbox.ai.reply',
    'webhooks.core',
    'totals.rollups',
    'invoicing.core',
  ]);
  const whatsapp = await metaChannel(t, 'whatsapp', { externalId: uniqueGraphId() });
  const messenger = await metaChannel(t, 'messenger', { externalId: uniqueGraphId() });
  const instagram = await metaChannel(t, 'instagram', { externalId: uniqueGraphId() });
  return { ...t, whatsapp, messenger, instagram };
}

beforeAll(async () => {
  process.env.META_APP_SECRET = APP_SECRET;
  resetJobs();
  // The index fill's clock is past its 60-second rule, so it ends `done` at once (KINB1's way).
  registerRecordIndexFillJob({ now: () => new Date(Date.now() + FILL_DELAY_MS + 1_000) });
  registerServerJobs();
  app = testApp();
  tenants.push(...(await Promise.all([0, 1, 2, 3].map((i) => kpiTenant(i)))));
}, 120_000);

afterAll(async () => {
  if (savedSecret === undefined) delete process.env.META_APP_SECRET;
  else process.env.META_APP_SECRET = savedSecret;
  await closeJobsHarness();
  await releaseFixtureRoutes();
  const ids = tenants.map((t) => t.tenantId);
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [ids]);
  });
  resetJobs();
  if (FULL) expect(await removeKpiRows(ids)).toBe(0);
}, 120_000);

/** Posts one body signed with the app secret; answers the status and the answer's time. */
async function post(body: unknown): Promise<{ status: number; ms: number }> {
  const raw = JSON.stringify(body);
  const started = performance.now();
  const res = await app.fetch(
    new Request(`https://app.erp.test${INBOX_META_HOOK_PATH}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-hub-signature-256': metaSignature(APP_SECRET, raw),
      },
      body: raw,
    }),
  );
  await res.arrayBuffer();
  return { status: res.status, ms: performance.now() - started };
}

/** The 95th percentile of `samples` (nearest rank). */
function p95(samples: readonly number[]): number {
  if (samples.length === 0) return Number.NaN;
  const sorted = [...samples].sort((x, y) => x - y);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] as number;
}

type Envelope = { object: string; entry: Record<string, unknown>[] };

/** A recorded WhatsApp fixture for the tenant's number, its message ids made new. */
function forNumber(body: Record<string, unknown>, phoneNumberId: string): Envelope {
  const copy = structuredClone(body) as unknown as Envelope;
  for (const entry of copy.entry) {
    for (const change of entry.changes as { value: Record<string, unknown> }[]) {
      (change.value.metadata as Record<string, unknown>).phone_number_id = phoneNumberId;
      for (const message of (change.value.messages ?? []) as Record<string, unknown>[]) {
        message.id = `wamid.${newId()}`;
      }
    }
  }
  return copy;
}

/** What the adapter's per-entry parser reads of a body: the messages the route should stage. */
function expected(body: Envelope, now: Date): NormalizedInbound[] {
  const appId = metaAppIdFromEnv();
  return body.entry.flatMap((entry) =>
    body.object === 'whatsapp_business_account'
      ? parseWhatsAppEntry(entry, now).messages
      : parseMetaMessagingEntry(entry, {
          channel: body.object === 'page' ? 'messenger' : 'instagram',
          appId,
          now,
        }).messages,
  );
}

/** Every inbound row of the tenant: provider id, channel, state and the staged payload. */
const inbound = (t: InboxTenant) =>
  rows<{ external_id: string; channel_id: string; state: string; payload: unknown }>(
    t,
    `select external_id, channel_id, state, payload from tenant.inbox_messages
      where tenant_id = $1::uuid and direction = 'in'`,
  );

/** The parts of a normalized message the source's tests check. */
const shape = (m: NormalizedInbound) => ({
  channel: m.channel,
  externalAccountId: m.externalAccountId,
  externalMessageId: m.externalMessageId,
  sender: m.sender.externalId,
  kind: m.kind,
  text: m.text,
  attachments: m.attachments.map((x) => x.kind),
  interactiveReply: m.interactiveReply,
  reaction: m.reaction,
  location: m.location,
  replyTo: m.replyToExternalMessageId,
});

describe(`Meta webhook (${FULL ? 'KINB4, 300 webhooks' : 'short form, 30 webhooks'})`, () => {
  it('every recorded source fixture posted signed is staged as the adapter reads it and stored by the ingest', async () => {
    const t = tenants[3] as KpiTenant;
    const now = new Date();
    const bodies: Envelope[] = [];
    for (const make of Object.values(WHATSAPP_FIXTURES)) {
      bodies.push(forNumber(make(), t.whatsapp.externalId));
    }
    const target = mid('target');
    for (const [name, make] of Object.entries(MESSENGER_FIXTURES)) {
      const instagramOnly = ['storyReply', 'storyMention', 'ephemeral', 'unsupported', 'deleted'];
      const channels = instagramOnly.includes(name)
        ? [t.instagram]
        : name === 'adminText' || name === 'likeSticker'
          ? [t.messenger]
          : [t.messenger, t.instagram];
      for (const channel of channels) {
        const options = {
          channel: channel.kind as 'messenger' | 'instagram',
          accountId: channel.externalId,
        };
        const body =
          name === 'inlineReply' || name === 'reaction' || name === 'unreaction'
            ? (make as (x: string, o: typeof options) => Record<string, unknown>)(target, options)
            : (make as (o: typeof options) => Record<string, unknown>)(options);
        bodies.push(body as unknown as Envelope);
      }
    }
    const channelOf: Record<string, string> = {
      whatsapp: t.whatsapp.id,
      messenger: t.messenger.id,
      instagram: t.instagram.id,
    };
    // In parts, the jobs run after each: every message stored starts several jobs of one tenant
    // (each event of its records has its own), and the harness takes a few of a tenant per pass,
    // so all of them at once need more passes than `runJobsUntilIdle` allows before it says stuck.
    const PART = 10;
    const want: NormalizedInbound[] = [];
    for (let from = 0; from < bodies.length; from += PART) {
      const posted: NormalizedInbound[] = [];
      for (const body of bodies.slice(from, from + PART)) {
        posted.push(...expected(body, now));
        expect((await post(body)).status).toBe(200);
      }
      want.push(...posted);
      const staged = await inbound(t);
      expect(staged).toHaveLength(want.length);
      for (const message of posted) {
        const row = staged.find(
          (r) =>
            r.external_id === message.externalMessageId &&
            r.channel_id === channelOf[message.channel],
        );
        expect(row, `${message.channel} ${message.kind} staged`).toBeDefined();
        expect(shape(row?.payload as NormalizedInbound)).toEqual(shape(message));
      }
      const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
      expect(ran.filter((r) => r.outcome !== 'done').map((r) => `${r.job} ${r.outcome}`)).toEqual(
        [],
      );
    }
    // The source's fixtures that carry a customer message: most of them.
    expect(want.length).toBeGreaterThan(30);
    const states = new Map<string, number>();
    for (const row of await inbound(t)) states.set(row.state, (states.get(row.state) ?? 0) + 1);
    expect(Object.fromEntries(states)).toEqual({ stored: want.length });
    console.log(
      `KINB4 fixtures: ${bodies.length} recorded webhooks, ${want.length} messages staged and stored`,
    );
  }, 120_000);

  it('KINB4: mixed webhooks over three tenants, one replayed: 0 lost, 0 duplicates, 0 in a wrong tenant; the answer in time', async () => {
    const three = tenants.slice(0, 3);
    /** The provider ids each tenant must hold, by channel id. */
    const sent = three.map(() => new Map<string, string>());
    const answers: number[] = [];
    const statuses = new Map<number, number>();
    const record = (answer: { status: number; ms: number }) => {
      answers.push(answer.ms);
      statuses.set(answer.status, (statuses.get(answer.status) ?? 0) + 1);
    };

    /** One body for tenant `i`'s channel of `kind`, with a new message. */
    const bodyFor = (i: number, kind: number): Envelope => {
      const t = three[i] as KpiTenant;
      const map = sent[i] as Map<string, string>;
      if (kind === 0) {
        const body = forNumber(WHATSAPP_FIXTURES.text(), t.whatsapp.externalId);
        const entry = body.entry[0] as { changes: { value: { messages: { id: string }[] } }[] };
        map.set(entry.changes[0]?.value.messages[0]?.id as string, t.whatsapp.id);
        return body;
      }
      const channel = kind === 1 ? t.messenger : t.instagram;
      const body = MESSENGER_FIXTURES.text(`KINB4 ${i}`, {
        channel: channel.kind as 'messenger' | 'instagram',
        accountId: channel.externalId,
        from: `${i}${uniqueGraphId().slice(0, 12)}`,
      }) as unknown as Envelope;
      const entry = body.entry[0] as { messaging: { message: { mid: string } }[] };
      map.set(entry.messaging[0]?.message.mid as string, channel.id);
      return body;
    };

    const replays: Envelope[] = [];
    for (let n = 0; n < WEBHOOKS; n += 1) {
      const i = n % 3;
      const kind = Math.floor(n / 3) % 3;
      let body = bodyFor(i, kind);
      // Every fifth body also names the next tenant's account of the same kind.
      if (n % 5 === 4) {
        const next = (i + 1) % 3;
        const other = bodyFor(next, kind);
        body = { object: body.object, entry: [...body.entry, ...other.entry] };
        if (next === REPLAYED) replays.push(body);
      }
      if (i === REPLAYED) replays.push(body);
      record(await post(body));
    }
    for (const body of replays) record(await post(body));

    let lost = 0;
    let duplicates = 0;
    let wrongTenant = 0;
    for (const [i, t] of three.entries()) {
      const own = sent[i] as Map<string, string>;
      const held = await inbound(t);
      const counted = new Map<string, number>();
      for (const row of held) {
        counted.set(row.external_id, (counted.get(row.external_id) ?? 0) + 1);
        if (own.get(row.external_id) !== row.channel_id) wrongTenant += 1;
      }
      for (const id of own.keys()) if (!counted.has(id)) lost += 1;
      for (const n of counted.values()) if (n > 1) duplicates += n - 1;
    }
    const answerP95 = p95(answers);
    console.log(
      `KINB4 ${FULL ? 'full' : 'short'}: ${WEBHOOKS} webhooks + ${replays.length} replays over 3 tenants, ${sent.reduce((s, m) => s + m.size, 0)} messages; lost ${lost}, duplicates ${duplicates}, wrong tenant ${wrongTenant}; answer p95 ${answerP95.toFixed(1)} ms (target ${KINB4_ANSWER_TARGET_MS} ms); statuses ${JSON.stringify(Object.fromEntries(statuses))}`,
    );
    expect(Object.fromEntries(statuses)).toEqual({ 200: WEBHOOKS + replays.length });
    expect({ lost, duplicates, wrongTenant }).toEqual({ lost: 0, duplicates: 0, wrongTenant: 0 });
    if (FULL) expect(answerP95).toBeLessThanOrEqual(KINB4_ANSWER_TARGET_MS);
    // The routes of these tenants answer only their own accounts.
    for (const t of three) {
      expect(
        (await platformApi().inbox_route_find('whatsapp', t.whatsapp.externalId))?.tenantId,
      ).toBe(t.tenantId);
    }
  }, 300_000);
});
