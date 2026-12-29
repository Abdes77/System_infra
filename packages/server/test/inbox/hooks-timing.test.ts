// The uniform refusals of the test channel's webhook (step TINB2S15b; autobuild/SPEC.md, "Must-close
// points handed over by TINB", item 2; QINB.37, QINB.38). An unknown account, a refused (shut)
// tenant, a known account with a bad signature and a tenant that takes no hooks all get the same
// answer (status, headers apart from `x-request-id`, body) after the same work: one secret box
// opened and one HMAC computed, observed through the seam `refusalHooks`. Each refusal is sent no
// earlier than `INBOX_REFUSAL_FLOOR_MS` after its request started (this file sets the real floor
// for a few requests; the shared helpers set it to 0 for every other file), and a valid request
// is never delayed. The seam cannot change the floor outside `APP_ENV=test`.
// `pnpm test` runs a short timing form of 5 refusals of each kind and prints its medians; with
// `INBOX_KPI=1` it posts 100 of each kind, prints `TINB2 refusal timing ...` and fails when the
// medians differ by 5 ms or more, or when the p99 of the work of a refusal reaches the floor.
import { performance } from 'node:perf_hooks';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { sealChannelSecrets } from '../../src/inbox/channels/secrets.ts';
import { signTestWebhook, type TestWebhookBody } from '../../src/inbox/channels/test/webhook.ts';
import {
  INBOX_REFUSAL_FLOOR_MS,
  type RefusalTiming,
  type RefusalWork,
  refusalFloorMs,
  refusalHooks,
} from '../../src/inbox/refusal.ts';
import { INBOX_TEST_HOOK_PATH } from '../../src/routes/inbox-hooks.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { grantFeatures, type InboxTenant, inboxTenant, inChange, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const FULL = process.env.INBOX_KPI === '1';
/** Refusals of each kind in the timing form. */
const PER_KIND = FULL ? 100 : 5;
/** The largest difference of the medians of two kinds, in milliseconds. */
export const TINB2_REFUSAL_MEDIAN_SPREAD_MS = 5;

interface HookTenant extends InboxTenant {
  account: string;
  secret: string;
}

let app: TestApp;
/** Takes hooks. */
let open: HookTenant;
/** Shut: past due beyond its shut days (`inbox_route_find` answers nothing, TINB2S15a). */
let shut: HookTenant;
/** Lacks `inbox.test`: refused after the proof. */
let noHooks: HookTenant;
const tenants: HookTenant[] = [];

/** A bound tenant with `features`, a test channel with its secret sealed and its route claimed. */
async function hookTenant(features: readonly string[]): Promise<HookTenant> {
  const t = await inboxTenant('inrefuse');
  await grantFeatures(t.tenantId, features);
  const channelId = newId();
  const account = unique('refusal-account-');
  const secret = `secret-${newId()}`;
  const box = sealChannelSecrets(
    t.tenantId,
    { id: channelId, kind: 'test', externalId: account, settings: {} },
    { secret },
  );
  await inChange(t.db, (tx) =>
    tx.query(
      `insert into tenant.inbox_channels
         (tenant_id, id, kind, name, external_id, secret_box, secret_names)
       values ($1::uuid, $2::uuid, 'test', 'Test channel', $3, $4::jsonb, array['secret'])`,
      [tx.tenantId, channelId, account, JSON.stringify(box)],
    ),
  );
  await platformApi().inbox_route_claim(t.tenantId, 'test', account, channelId);
  const out = { ...t, account, secret };
  tenants.push(out);
  return out;
}

beforeAll(async () => {
  app = testApp();
  [open, shut, noHooks] = await Promise.all([
    hookTenant(['inbox.core', 'inbox.test']),
    hookTenant(['inbox.core', 'inbox.test']),
    hookTenant(['inbox.core']),
  ]);
  // Past due beyond the default 30 shut days: billing stage `shut`.
  await platformApi('migrator').billing_set_past_due(
    shut.tenantId,
    new Date(Date.now() - 60 * 24 * 60 * 60 * 1000),
  );
}, 120_000);

afterEach(() => {
  vi.unstubAllEnvs();
  refusalHooks.onWork = null;
  refusalHooks.onRefusal = null;
  refusalHooks.floorMs = 0;
});

afterAll(async () => {
  for (const t of tenants) await platformApi().inbox_route_release(t.tenantId, 'test', t.account);
}, 30_000);

function messageBody(accountId: string): TestWebhookBody {
  return {
    accountId,
    events: [
      {
        type: 'message',
        id: unique('m-'),
        from: { id: unique('visitor-'), name: 'Pat Doe', email: null, phone: null },
        text: 'Do you fix roofs?',
        sentAt: new Date().toISOString(),
      },
    ],
  };
}

/** The kinds of refusal, each a body signed with some secret. */
const KINDS = {
  /** An account no route names. */
  unknown: () => ({ body: messageBody(unique('nobody-')), secret: open.secret }),
  /** A known account, the body signed with another secret. */
  badSignature: () => ({ body: messageBody(open.account), secret: `wrong-${open.secret}` }),
  /** The account of a shut tenant, signed with its own secret. */
  refusedTenant: () => ({ body: messageBody(shut.account), secret: shut.secret }),
  /** The account of a tenant without `inbox.test`, signed with its own secret. */
  noHooks: () => ({ body: messageBody(noHooks.account), secret: noHooks.secret }),
} as const;
type Kind = keyof typeof KINDS;

interface Answer {
  status: number;
  headers: [string, string][];
  body: string;
  ms: number;
}

/** Posts `body` signed with `secret`; the answer read in full and how long it took. */
async function post(body: TestWebhookBody, secret: string): Promise<Answer> {
  const raw = JSON.stringify(body);
  const started = performance.now();
  const res = await app.fetch(
    new Request(`https://app.erp.test${INBOX_TEST_HOOK_PATH}`, {
      method: 'POST',
      headers: signTestWebhook(secret, raw),
      body: raw,
    }),
  );
  const text = await res.text();
  return {
    status: res.status,
    headers: [...res.headers].filter(([name]) => name !== 'x-request-id').sort(),
    body: text,
    ms: performance.now() - started,
  };
}

const postKind = (kind: Kind) => {
  const { body, secret } = KINDS[kind]();
  return post(body, secret);
};

/** The work and the refusal timing the seam observed during `run`. */
async function observed<T>(
  run: () => Promise<T>,
): Promise<{ result: T; work: RefusalWork[]; refusals: RefusalTiming[] }> {
  const work: RefusalWork[] = [];
  const refusals: RefusalTiming[] = [];
  refusalHooks.onWork = (w) => work.push(w);
  refusalHooks.onRefusal = (r) => refusals.push(r);
  try {
    return { result: await run(), work, refusals };
  } finally {
    refusalHooks.onWork = null;
    refusalHooks.onRefusal = null;
  }
}

function median(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The 99th percentile (nearest rank). */
function p99(samples: readonly number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * 0.99) - 1)] as number;
}

const ms = (n: number) => n.toFixed(1);

describe('the refusals of the test hook', () => {
  it('every kind of refusal opens one box, computes one HMAC and waits for the floor; the answers are identical apart from x-request-id', async () => {
    refusalHooks.floorMs = null;
    expect(refusalFloorMs()).toBe(INBOX_REFUSAL_FLOOR_MS);
    const answers: Answer[] = [];
    for (const kind of Object.keys(KINDS) as Kind[]) {
      const { result, work, refusals } = await observed(() => postKind(kind));
      expect(work, kind).toEqual(['box', 'hmac']);
      expect(refusals, kind).toHaveLength(1);
      const [timing] = refusals as [RefusalTiming];
      expect(timing.floorMs).toBe(INBOX_REFUSAL_FLOOR_MS);
      expect(timing.target).toBe(timing.startedAt + INBOX_REFUSAL_FLOOR_MS);
      // The request started before the route's clock: it took at least the floor.
      expect(result.ms, kind).toBeGreaterThanOrEqual(INBOX_REFUSAL_FLOOR_MS);
      expect(result.status).toBe(401);
      answers.push(result);
    }
    const first = answers[0] as Answer;
    expect(JSON.parse(first.body)).toMatchObject({ json: { code: 'UNAUTHENTICATED' } });
    for (const answer of answers) {
      expect({ ...answer, ms: 0 }).toEqual({ ...first, ms: 0 });
    }
  }, 30_000);

  it('a body that is not JSON, names no account or is not UTF-8 does the same work', async () => {
    refusalHooks.floorMs = null;
    const bodies: (string | Uint8Array)[] = [
      '{nope',
      JSON.stringify({ events: [] }),
      new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]),
    ];
    for (const raw of bodies) {
      const { result, work, refusals } = await observed(() =>
        app.fetch(
          new Request(`https://app.erp.test${INBOX_TEST_HOOK_PATH}`, {
            method: 'POST',
            headers: signTestWebhook(open.secret, typeof raw === 'string' ? raw : ''),
            body: raw,
          }),
        ),
      );
      expect(result.status).toBe(401);
      await result.arrayBuffer();
      expect(work).toEqual(['box', 'hmac']);
      expect(refusals.map((r) => r.floorMs)).toEqual([INBOX_REFUSAL_FLOOR_MS]);
    }
  }, 30_000);

  it('a valid request does the same work and is never delayed', async () => {
    refusalHooks.floorMs = null;
    const { result, work, refusals } = await observed(() =>
      post(messageBody(open.account), open.secret),
    );
    expect(result.status).toBe(204);
    expect(work).toEqual(['box', 'hmac']);
    expect(refusals).toEqual([]);
  }, 30_000);

  it('the seam changes the floor only under APP_ENV=test', () => {
    refusalHooks.floorMs = 0;
    expect(refusalFloorMs()).toBe(0);
    vi.stubEnv('APP_ENV', 'production');
    // Set before: ignored outside test.
    expect(refusalFloorMs()).toBe(INBOX_REFUSAL_FLOOR_MS);
    expect(() => {
      refusalHooks.floorMs = 1;
    }).toThrow(/APP_ENV=test/);
    expect(() => {
      refusalHooks.onWork = () => {};
    }).toThrow(/APP_ENV=test/);
    expect(() => {
      refusalHooks.onRefusal = () => {};
    }).toThrow(/APP_ENV=test/);
    vi.stubEnv('APP_ENV', '');
    expect(refusalFloorMs()).toBe(INBOX_REFUSAL_FLOOR_MS);
    expect(() => {
      refusalHooks.floorMs = 0;
    }).toThrow(/APP_ENV=test/);
    vi.unstubAllEnvs();
    expect(refusalFloorMs()).toBe(0);
    expect(() => {
      refusalHooks.floorMs = -1;
    }).toThrow(TypeError);
  });
});

describe(`the timing of the refusals (${PER_KIND} of each kind)`, () => {
  it('the medians of an unknown account, a bad signature and a refused tenant are the same', async () => {
    const timed: Kind[] = ['unknown', 'badSignature', 'refusedTenant'];

    // The work alone (floor 0) of every kind, the refusal after the proof included: what the
    // floor must stay above.
    const all = Object.keys(KINDS) as Kind[];
    refusalHooks.floorMs = 0;
    const work: Record<string, number[]> = Object.fromEntries(all.map((kind) => [kind, []]));
    for (let i = 0; i < PER_KIND; i += 1) {
      for (const kind of all) work[kind]?.push((await postKind(kind)).ms);
    }

    // With the floor, interleaved so each kind meets the same conditions.
    refusalHooks.floorMs = null;
    const samples: Record<string, number[]> = { unknown: [], badSignature: [], refusedTenant: [] };
    for (let i = 0; i < PER_KIND; i += 1) {
      for (const kind of timed) {
        const answer = await postKind(kind);
        expect(answer.status).toBe(401);
        samples[kind]?.push(answer.ms);
      }
    }
    const medians = timed.map((kind) => median(samples[kind] as number[]));
    const workP99 = all.map((kind) => p99(work[kind] as number[]));
    const spread = Math.max(...medians) - Math.min(...medians);
    console.log(
      `TINB2 refusal timing (${PER_KIND} each, floor ${INBOX_REFUSAL_FLOOR_MS} ms): median ` +
        timed.map((kind, i) => `${kind} ${ms(medians[i] as number)} ms`).join(', ') +
        `; spread ${ms(spread)} ms (target < ${TINB2_REFUSAL_MEDIAN_SPREAD_MS}); work p99 ` +
        all.map((kind, i) => `${kind} ${ms(workP99[i] as number)} ms`).join(', '),
    );
    for (const m of medians) expect(m).toBeGreaterThanOrEqual(INBOX_REFUSAL_FLOOR_MS);
    if (FULL) {
      expect(spread).toBeLessThan(TINB2_REFUSAL_MEDIAN_SPREAD_MS);
      for (const p of workP99) expect(p).toBeLessThan(INBOX_REFUSAL_FLOOR_MS);
    }
  }, 300_000);
});
