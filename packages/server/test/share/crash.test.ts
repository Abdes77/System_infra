// The send job when something dies (step TAS5S07r), against a provider that keeps key and payload
// as Resend does: killed at every point of the table of the step, two runs at once, a provider that
// never answers and a claim nobody can confirm. Each address gets one mail, and the row never says
// `sent` of a mail that is not out.
import { withConn } from '@erp/db/testing';
import { RUN_LIMIT_MS } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addressHash } from '../../src/email/hash.ts';
import { sharesExpireRun } from '../../src/jobs/screens-share-expire.ts';
import { defineScreensShareSend, type SendDeps, shareSendRun } from '../../src/share/send.ts';
import {
  endShare,
  publicState,
  recordRecipient,
  releaseRecipient,
  revokeShare,
  shareMailKey,
  takeRecipient,
} from '../../src/share/store.ts';
import { suppress } from '../email/tenant-support.ts';
import { inTenant, type PrintWorkspace } from '../print/support.ts';
import { reportEnv } from '../reports/support.ts';
import {
  ago,
  closeSend,
  deal,
  dropQueued,
  endLeases,
  logOf,
  mailEnv,
  outsider,
  Provider,
  queueAgain,
  rowOf,
  runContext,
  runQueue,
  sendWorkspace,
  setRecipient,
  setShare,
  settleJobs,
  shareCopy,
  shareLink,
  statesOf,
  status,
  toldOf,
  wholeScreen,
} from './send-support.ts';
import { auditOf, eventsOf, personActor } from './support.ts';

/** Seams: the run dies once beside a step of a recipient; `taken` runs after each claim. */
const seam = vi.hoisted(() => ({
  die: null as null | 'before claim' | 'after claim' | 'before record' | 'after record',
  taken: null as null | (() => void),
}));
class Killed extends Error {}
const dieAt = (point: typeof seam.die) => {
  if (seam.die !== point) return;
  seam.die = null;
  throw new Killed('killed');
};
vi.mock('../../src/share/store.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/share/store.ts')>();
  return {
    ...real,
    takeRecipient: async (...args: Parameters<typeof real.takeRecipient>) => {
      dieAt('before claim');
      const taken = await real.takeRecipient(...args);
      dieAt('after claim');
      seam.taken?.();
      return taken;
    },
    recordRecipient: async (...args: Parameters<typeof real.recordRecipient>) => {
      dieAt('before record');
      const written = await real.recordRecipient(...args);
      dieAt('after record');
      return written;
    },
  };
});

const stubEnv = reportEnv();
const provider = new Provider();
const deps: SendDeps = { cut: wholeScreen };
let ws: PrintWorkspace;
let marks = 0;

beforeAll(async () => {
  stubEnv();
  mailEnv();
  await provider.open();
  ws = await sendWorkspace();
  resetJobs();
  defineScreensShareSend(deps);
  await settleJobs(ws);
}, 240_000);
beforeEach(async () => {
  await dropQueued(ws);
  stubEnv();
  mailEnv();
  provider.use();
  seam.die = null;
  seam.taken = null;
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
afterAll(async () => {
  await provider.close();
  await closeSend(ws);
}, 60_000);

/** One run by hand: a new process with the same share. */
const run = (id: string, over: Parameters<typeof runContext>[2] = {}) =>
  shareSendRun(runContext(ws, id, over), deps);
/** A run that must fail. */
const failing = (id: string, over: Parameters<typeof runContext>[2] = {}) =>
  run(id, over).then(
    () => {
      throw new Error('the run did not fail');
    },
    (error: unknown) => error as Error & { code?: string },
  );
const keyOf = (id: string, n: number) => `${ws.tenantId}:${shareMailKey(id, n)}`;
const actor = { userId: null, staffId: null, requestId: 'share-crash-test' };
const take = (id: string, leaseMs = 60_000) =>
  takeRecipient(ws.db, actor, { id, n: 1 }, { audience: 'external', leaseMs });
const recipientOf = async (id: string, n = 1) =>
  (await rowOf(ws, id)).recipients.find((r) => r.n === n);

describe('crash points', () => {
  /** Shares with two addresses; what happens between two runs changes the bytes of a copy only. */
  async function shared(kind: 'link' | 'copy') {
    const guests = [outsider('a'), outsider('b')];
    if (kind === 'link') {
      return { id: await shareLink(ws, guests), guests, between: async () => {} };
    }
    marks += 1;
    const mark = `Crash${marks}x${Date.now()}`;
    await deal(ws, mark, 'first');
    const id = await shareCopy(ws, mark, guests);
    // As a new PDF of the same values does: `we keep none`.
    return { id, guests, between: () => deal(ws, mark, 'second').then(() => {}) };
  }
  /** Every address has its mail once, and everything written says so. */
  async function eachOnce(id: string, guests: string[]) {
    expect(provider.addresses()).toEqual(guests);
    expect(await statesOf(ws, id)).toEqual(['sent', 'sent']);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect((await logOf(ws, id)).map((m) => [m.recipient, m.status])).toEqual(
      guests.map((guest) => [guest, 'sent']),
    );
    expect(await toldOf(ws, id)).toEqual([]);
  }
  const KINDS = ['link', 'copy'] as const;

  it.each(KINDS)('%s: killed before the claim commits', async (kind) => {
    const { id, guests, between } = await shared(kind);
    seam.die = 'before claim';
    expect(await failing(id)).toBeInstanceOf(Killed);
    expect(await statesOf(ws, id)).toEqual(['queued', 'queued']);
    await between();
    expect(await run(id)).toBeUndefined();
    await eachOnce(id, guests);
  });

  it.each(KINDS)('%s: killed after the claim, before the provider has it', async (kind) => {
    const { id, guests, between } = await shared(kind);
    seam.die = 'after claim';
    expect(await failing(id)).toBeInstanceOf(Killed);
    const claimed = await recipientOf(id);
    expect(claimed).toMatchObject({ state: 'sending', tries: 1, audience: 'external' });
    // The job's own lease outlasts the run: its last call is over before anybody takes it up.
    const { claimedAt: from = '', leaseUntil: to = '' } = claimed ?? {};
    expect(Date.parse(to) - Date.parse(from)).toBeGreaterThan(RUN_LIMIT_MS);
    await between();
    // While the lease runs the other address gets its mail and this one waits.
    expect(await run(id)).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(provider.addresses()).toEqual([guests[1]]);
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    await eachOnce(id, guests);
    const { messageId, claimedAt, audience } = claimed ?? {};
    expect(await recipientOf(id)).toMatchObject({ messageId, claimedAt, audience, tries: 2 });
    expect((await logOf(ws, id))[0]?.id).toBe(messageId);
  });

  it.each(KINDS)('%s: killed while the provider works on it', async (kind) => {
    const { id, guests, between } = await shared(kind);
    provider.override = (res, request) => {
      provider.running.add(request.key);
      res.destroy();
    };
    expect(await failing(id)).toMatchObject({ code: 'network_error' });
    provider.override = null;
    await between();
    await endLeases(ws, id);
    // Still at work: nobody knows, so nothing is written and the new lease runs on.
    expect(await failing(id)).toMatchObject({ code: 'provider_409' });
    expect(provider.conflicts).toEqual(['concurrent_idempotent_requests']);
    expect(await recipientOf(id)).toMatchObject({ state: 'sending', leaseId: expect.any(String) });
    expect(await logOf(ws, id)).toEqual([]);
    // It is done with the first call.
    provider.accept(provider.arrived[0] as (typeof provider.arrived)[number]);
    provider.running.clear();
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    await eachOnce(id, guests);
    expect(provider.conflicts.slice(1)).toEqual(
      kind === 'copy' ? ['invalid_idempotent_request'] : [],
    );
  });

  it.each(KINDS)(
    '%s: killed after the provider took it, before the row of the log',
    async (kind) => {
      const { id, guests, between } = await shared(kind);
      provider.override = (res, request) => {
        provider.accept(request);
        res.destroy();
      };
      expect(await failing(id)).toMatchObject({ code: 'network_error' });
      expect(await logOf(ws, id)).toEqual([]);
      provider.override = null;
      await between();
      await endLeases(ws, id);
      expect(await run(id)).toBeUndefined();
      await eachOnce(id, guests);
      expect(provider.conflicts).toEqual(kind === 'copy' ? ['invalid_idempotent_request'] : []);
    },
  );

  it.each(KINDS)('%s: killed after the row of the log, before the record', async (kind) => {
    const { id, guests, between } = await shared(kind);
    seam.die = 'before record';
    expect(await failing(id)).toBeInstanceOf(Killed);
    expect(await statesOf(ws, id)).toEqual(['sending', 'queued']);
    expect(await logOf(ws, id)).toHaveLength(1);
    await between();
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    await eachOnce(id, guests);
    // The row answered: the provider was asked once for each address.
    expect(provider.arrived.map((r) => r.to)).toEqual(guests);
  });

  it.each(KINDS)('%s: killed after the record', async (kind) => {
    const { id, guests, between } = await shared(kind);
    seam.die = 'after record';
    expect(await failing(id)).toBeInstanceOf(Killed);
    expect(await statesOf(ws, id)).toEqual(['sent', 'queued']);
    await between();
    expect(await run(id)).toBeUndefined();
    await eachOnce(id, guests);
    expect(provider.arrived.map((r) => r.to)).toEqual(guests);
  });
});

describe('two runs', () => {
  it('on one ended lease: one takes it', async () => {
    const id = await shareLink(ws, [outsider()]);
    expect(await take(id, 0)).toMatchObject({ taken: true, takeUp: false });
    const both = await Promise.all([take(id), take(id)]);
    expect(both.filter((t) => t.taken)).toEqual([expect.objectContaining({ takeUp: true })]);
    expect(both.filter((t) => !t.taken)).toEqual([{ taken: false, why: 'later' }]);
    await endLeases(ws, id);
    const results = await Promise.all([run(id), run(id)]);
    expect(results).toContain(undefined);
    expect(provider.arrived).toHaveLength(1);
    expect(await statesOf(ws, id)).toEqual(['sent']);
  });

  it('of a fresh share: each address once', async () => {
    const guests = Array.from({ length: 5 }, (_, i) => outsider(`g${i}`));
    const id = await shareLink(ws, guests);
    const results = await Promise.all([run(id), run(id)]);
    // One that saw the other's lease last comes back after it.
    if (!results.includes(undefined)) await run(id);
    expect(provider.arrived.map((r) => r.to).sort()).toEqual(guests);
    expect(await statesOf(ws, id)).toEqual(guests.map(() => 'sent'));
    expect((await rowOf(ws, id)).state).toBe('done');
    const finished = (await auditOf(ws.tenantId, id)).filter(
      (a) => a.action === 'screen.share_finished',
    );
    expect(finished).toHaveLength(1);
  });

  it('a record under an old lease writes nothing', async () => {
    const id = await shareLink(ws, [outsider()]);
    const first = await take(id, 0);
    const second = await take(id);
    if (!first.taken || !second.taken) throw new Error('not taken');
    const before = await rowOf(ws, id);
    const ref = { id, n: 1 };
    const old = { leaseId: first.leaseId };
    expect(await recordRecipient(ws.db, actor, ref, { ...old, state: 'failed' })).toBe(false);
    expect(await releaseRecipient(ws.db, actor, ref, old)).toBe(false);
    expect(await rowOf(ws, id)).toEqual(before);
    const own = { leaseId: second.leaseId, state: 'sent' as const };
    expect(await recordRecipient(ws.db, actor, ref, own)).toBe(true);
    expect(await recordRecipient(ws.db, actor, ref, { ...own, state: 'failed' })).toBe(false);
    expect(await statesOf(ws, id)).toEqual(['sent']);
  });

  it('a record after the share has ended writes nothing', async () => {
    const id = await shareLink(ws, [outsider()]);
    const taken = await take(id, 0);
    if (!taken.taken) throw new Error('not taken');
    const { commit } = runContext(ws, id);
    expect(await endShare(commit, actor, id, { state: 'done', code: 'revoked' })).toBeNull();
    const ended = await rowOf(ws, id);
    expect(ended.recipients[0]?.state).toBe('unconfirmed');
    const late = { leaseId: taken.leaseId, state: 'sent' as const };
    expect(await recordRecipient(ws.db, actor, { id, n: 1 }, late)).toBe(false);
    // A second end neither.
    expect(await endShare(commit, actor, id, { state: 'failed', code: 'no_host' })).toBeNull();
    expect(await rowOf(ws, id)).toEqual(ended);
    expect(await toldOf(ws, id)).toHaveLength(1);
  });

  it('a first call that fails after `in_flight`: the mail goes out later, no `sent` before', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    expect(await take(id, 0)).toMatchObject({ taken: true });
    provider.running.add(keyOf(id, 1));
    expect(await failing(id)).toMatchObject({ code: 'provider_409' });
    expect(await statesOf(ws, id)).toEqual(['sending']);
    expect(await logOf(ws, id)).toEqual([]);
    // Neither is it said while the lease of the second runs.
    expect(await run(id)).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(await statesOf(ws, id)).toEqual(['sending']);
    provider.running.clear();
    expect(provider.addresses()).toEqual([]);
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    expect(provider.addresses()).toEqual([guest]);
    expect(await statesOf(ws, id)).toEqual(['sent']);
  });

  it('of the same share through the queue: the second finds it ended', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    await queueAgain(ws, id);
    expect((await runQueue(ws)).filter((outcome) => outcome === 'failed')).toEqual([]);
    expect(provider.arrived.map((r) => r.to)).toEqual([guest]);
    expect(await statesOf(ws, id)).toEqual(['sent']);
  });
});

describe('a provider that never answers', () => {
  const never = () => {};

  it('is given up 2 seconds before the end of the run; the lease runs on', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    provider.override = never;
    // 17.5 seconds pass at the claim, so half a second is left for the call.
    const now = Date.now;
    let ahead = 0;
    vi.spyOn(Date, 'now').mockImplementation(() => now() + ahead);
    seam.taken = () => {
      ahead = 17_500;
    };
    const before = now();
    const error = await failing(id);
    vi.mocked(Date.now).mockRestore();
    seam.taken = null;
    expect(error).toMatchObject({ code: 'network_error', transient: true });
    expect(Date.now() - before).toBeLessThan(10_000);
    expect(await recipientOf(id)).toMatchObject({ state: 'sending', leaseId: expect.any(String) });
    expect(await logOf(ws, id)).toEqual([]);
    provider.override = null;
    // The next attempt waits for the lease and then sends.
    expect(await run(id)).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(provider.arrived).toHaveLength(1);
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    expect(provider.addresses()).toEqual([guest]);
  });

  it('is given up when the run is cut off', async () => {
    const id = await shareLink(ws, [outsider(), outsider()]);
    const stop = new AbortController();
    provider.override = () => stop.abort();
    expect(await failing(id, { signal: stop.signal })).toMatchObject({ code: 'network_error' });
    expect(await statesOf(ws, id)).toEqual(['sending', 'queued']);
    expect(provider.arrived).toHaveLength(1);
  });

  it('on the last attempt leaves the address unconfirmed and goes on with the next', async () => {
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    provider.override = (res) => {
      provider.override = null;
      res.destroy();
    };
    expect(await run(id, { attempt: 5, lastAttempt: true })).toBeUndefined();
    expect(await statesOf(ws, id)).toEqual(['unconfirmed', 'sent']);
    expect(provider.addresses()).toEqual([guests[1]]);
    expect((await toldOf(ws, id)).map((n) => n.subject)).toEqual([
      { shareId: id, sent: 1, notSent: 1 },
    ]);
  });

  it.each([429, 500, 503])(
    'but one that answers %i lets the next run act at once',
    async (code) => {
      const guest = outsider();
      const id = await shareLink(ws, [guest]);
      provider.override = status(code);
      expect(await failing(id)).toMatchObject({ code: `provider_${code}` });
      const released = await recipientOf(id);
      expect(released).toMatchObject({ state: 'sending', tries: 1 });
      expect(released).not.toHaveProperty('leaseId');
      expect(released).not.toHaveProperty('leaseUntil');
      provider.override = null;
      expect(await run(id)).toBeUndefined();
      expect(provider.addresses()).toEqual([guest]);
      expect(await statesOf(ws, id)).toEqual(['sent']);
    },
  );

  it.each([
    [429, 'failed'],
    [500, 'unconfirmed'],
  ])('and that still answers %i on the last attempt leaves %s', async (code, state) => {
    const id = await shareLink(ws, [outsider(), outsider()]);
    provider.override = status(code);
    // The five attempts of the queue: the last one ends both.
    expect(await runQueue(ws)).toEqual(['failed', 'failed', 'failed', 'failed', 'done']);
    expect(await statesOf(ws, id)).toEqual([state, state]);
    expect(await rowOf(ws, id)).toMatchObject({ state: 'done', code: null });
    expect(await logOf(ws, id)).toEqual([]);
  });
});

describe('a claim nobody can confirm', () => {
  const HOUR = 60 * 60 * 1000;
  /** A share whose first address was claimed as `over` says by a run that is dead. */
  async function claimed(over: { claimedAt: string; tries: number }) {
    const guests = [outsider('a'), outsider('b')];
    const id = await shareLink(ws, guests);
    expect(await take(id, 0)).toMatchObject({ taken: true });
    await setRecipient(ws, id, 1, over);
    return { id, guests };
  }
  /** The row the mail path would have written for the first address. */
  const logged = async (id: string, address: string, state: string) =>
    inTenant(
      ws.tenantId,
      `insert into tenant.email_messages
         (tenant_id, id, idempotency_key, kind, audience, ref_kind, ref_id, recipient,
          recipient_hash, status)
       values ($1::uuid, $2::uuid, $3, 'screen_share', 'external', 'shared_screen', $4, $5, $6, $7)`,
      [
        ws.tenantId,
        (await recipientOf(id))?.messageId,
        shareMailKey(id, 1),
        id,
        address,
        addressHash(ws.tenantId, address),
        state,
      ],
    );
  const OLD = { claimedAt: ago(23 * HOUR + 60_000), tries: 1 };
  const TRIED = { claimedAt: ago(HOUR), tries: 8 };

  it.each([
    ['23 hours old', OLD],
    ['tried eight times', TRIED],
  ])('%s, without a row: unconfirmed, and never sent again', async (_name, over) => {
    const { id, guests } = await claimed(over);
    expect(await run(id)).toBeUndefined();
    expect(await statesOf(ws, id)).toEqual(['unconfirmed', 'sent']);
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[1]]);
    expect((await toldOf(ws, id)).map((n) => n.subject)).toEqual([
      { shareId: id, sent: 1, notSent: 1 },
    ]);
  });

  it.each([
    ['23 hours old', OLD, 'delivered', 'sent'],
    ['23 hours old', OLD, 'failed', 'failed'],
    ['tried eight times', TRIED, 'sent', 'sent'],
    ['tried eight times', TRIED, 'held', 'held'],
  ])('%s, with a row %s: %s', async (_name, over, logStatus, state) => {
    const { id, guests } = await claimed(over);
    await logged(id, guests[0] as string, logStatus);
    expect(await run(id)).toBeUndefined();
    expect(await statesOf(ws, id)).toEqual([state, 'sent']);
    expect(provider.arrived.map((r) => r.to)).toEqual([guests[1]]);
  });

  it('is sent once more just before both limits', async () => {
    const { id, guests } = await claimed({ claimedAt: ago(23 * HOUR - 60_000), tries: 7 });
    expect(await run(id)).toBeUndefined();
    expect(provider.addresses()).toEqual(guests);
    expect(await recipientOf(id)).toMatchObject({ state: 'sent', tries: 8 });
  });

  it('makes no PDF for a run that has nobody to send to', async () => {
    const cut = vi.fn(wholeScreen);
    const id = await shareCopy(ws, 'Nobody', [outsider()]);
    expect(await take(id, 0)).toMatchObject({ taken: true });
    await setRecipient(ws, id, 1, OLD);
    expect(await shareSendRun(runContext(ws, id), { cut })).toBeUndefined();
    expect(cut).not.toHaveBeenCalled();
    expect(await statesOf(ws, id)).toEqual(['unconfirmed']);
  });
});

describe('a mail nobody answered for', () => {
  const LAST = { attempt: 5, lastAttempt: true };
  const HOUR = 60 * 60 * 1000;
  type Answer = NonNullable<Provider['override']>;
  /** The provider takes the mail and the connection drops: nobody hears of it. */
  const takenUnheard: Answer = (res, request) => {
    provider.accept(request);
    res.destroy();
  };

  // The cases above come close to the day's limit of shares of one person.
  beforeAll(async () => {
    await inTenant(ws.tenantId, 'delete from tenant.shared_screens where tenant_id = $1::uuid', [
      ws.tenantId,
    ]);
  });

  /** A share whose one mail is out, though its run heard no answer; the lease has ended. */
  async function unheard() {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    provider.override = takenUnheard;
    expect(await failing(id)).toMatchObject({ code: 'network_error' });
    provider.override = null;
    expect(provider.addresses()).toEqual([guest]);
    expect(await logOf(ws, id)).toEqual([]);
    await endLeases(ws, id);
    return { id, guest };
  }
  /** The one mail is out, once, and the row says that nobody knows. */
  async function unconfirmed(id: string, guest: string) {
    expect(provider.addresses()).toEqual([guest]);
    expect(await statesOf(ws, id)).toEqual(['unconfirmed']);
  }
  const statusesOf = async (id: string) => (await logOf(ws, id)).map((m) => m.status);
  const platformSql = (text: string, params: unknown[]) =>
    withConn('migrator', 'platform', (c) => c.query(text, params));

  /** Runs `work` while the workspace is paused. */
  async function paused(work: () => Promise<void>) {
    await platformSql(
      `insert into platform.email_tenant_state (tenant_id, paused_at, paused_reason)
       values ($1::uuid, now(), 'staff')
       on conflict (tenant_id) do update set paused_at = now(), paused_reason = 'staff'`,
      [ws.tenantId],
    );
    try {
      await work();
    } finally {
      await platformSql('delete from platform.email_tenant_state where tenant_id = $1::uuid', [
        ws.tenantId,
      ]);
    }
  }
  /** Runs `work` while a limit of the workspace is 0. */
  async function withNone(limit: string, work: () => Promise<void>) {
    const set = (to: string) =>
      platformSql(
        `update platform.tenant_overrides set limits = ${to} where tenant_id = $1::uuid`,
        [ws.tenantId, limit],
      );
    await set('limits || jsonb_build_object($2::text, 0)');
    try {
      await work();
    } finally {
      await set('limits - $2::text');
    }
  }

  it('then 429 on the last attempt: one mail, unconfirmed, and nothing outside the row tells of the mark', async () => {
    const { id, guest } = await unheard();
    provider.override = status(429);
    expect(await run(id, LAST)).toBeUndefined();
    expect(provider.arrived).toHaveLength(2);
    await unconfirmed(id, guest);
    expect(await logOf(ws, id)).toEqual([]);
    const row = await rowOf(ws, id);
    expect(row).toMatchObject({ state: 'done', recipients: [{ unanswered: true, tries: 2 }] });
    expect(publicState(row).recipients).toEqual([{ address: guest, state: 'unconfirmed' }]);
    const written = [await auditOf(ws.tenantId, id), await eventsOf(ws.tenantId, id)];
    for (const rows of written) expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(written)).not.toContain('unanswered');
  });

  it.each<[string, (guest: string, work: () => Promise<void>) => Promise<void>]>([
    ['suppressed', (guest, work) => suppress(ws.tenantId, guest).then(work)],
    ['paused', (_guest, work) => paused(work)],
    ['held', (_guest, work) => withNone('email.external', work)],
    ['limited', (_guest, work) => withNone('email.perDay', work)],
  ])('then refused as %s: one mail, unconfirmed', async (refusal, during) => {
    const { id, guest } = await unheard();
    await during(guest, async () => {
      expect(await run(id)).toBeUndefined();
    });
    // The later attempt was refused, before the provider was asked again.
    expect(await statusesOf(id)).toEqual([refusal]);
    expect(provider.arrived).toHaveLength(1);
    await unconfirmed(id, guest);
  });

  it('then a 422: one mail, unconfirmed', async () => {
    const { id, guest } = await unheard();
    provider.override = status(422);
    expect(await run(id)).toBeUndefined();
    expect(await statusesOf(id)).toEqual(['failed']);
    await unconfirmed(id, guest);
  });

  it('then a 429 that gives the lease back, then a 422: the mark stays', async () => {
    const { id, guest } = await unheard();
    provider.override = status(429);
    expect(await failing(id)).toMatchObject({ code: 'provider_429' });
    expect(await recipientOf(id)).not.toHaveProperty('leaseId');
    provider.override = status(422);
    expect(await run(id)).toBeUndefined();
    await unconfirmed(id, guest);
  });

  it('a 5xx, then 429 on the last attempt: unconfirmed', async () => {
    const guest = outsider();
    const id = await shareLink(ws, [guest]);
    provider.override = (res, request) => {
      provider.accept(request);
      status(500)(res, request);
    };
    expect(await failing(id)).toMatchObject({ code: 'provider_500' });
    expect(await recipientOf(id)).toMatchObject({ state: 'sending', unanswered: true });
    provider.override = status(429);
    expect(await run(id, LAST)).toBeUndefined();
    await unconfirmed(id, guest);
  });

  it.each<[string, (id: string) => Promise<unknown>, object]>([
    [
      'given up',
      async (id) => {
        await setRecipient(ws, id, 1, { tries: 8 });
        await run(id);
      },
      { state: 'done', code: null },
    ],
    [
      'ended by the daily job',
      async (id) => {
        await setRecipient(ws, id, 1, { leaseUntil: ago(2 * HOUR) });
        await setShare(ws, id, 'created_at = $3::timestamptz', [ago(25 * HOUR)]);
        await sharesExpireRun(runContext(ws, id));
      },
      { state: 'failed', code: 'timeout' },
    ],
    [
      'taken back',
      async (id) => {
        const { userId } = ws.members.sales;
        await revokeShare(ws.db, personActor(userId), userId, id);
        await run(id);
      },
      { state: 'done', code: 'revoked' },
    ],
  ])(
    'then a refusal whose run is killed before it records, then %s: unconfirmed',
    async (_name, ending, ended) => {
      const { id, guest } = await unheard();
      provider.override = status(422);
      seam.die = 'before record';
      expect(await failing(id)).toBeInstanceOf(Killed);
      expect(await statusesOf(id)).toEqual(['failed']);
      expect(await statesOf(ws, id)).toEqual(['sending']);
      await endLeases(ws, id);
      await ending(id);
      expect(await rowOf(ws, id)).toMatchObject(ended);
      expect(provider.arrived).toHaveLength(2);
      await unconfirmed(id, guest);
    },
  );

  it('then a repeat whose run is killed before it records, then given up: sent, as the log says', async () => {
    const { id, guest } = await unheard();
    seam.die = 'before record';
    expect(await failing(id)).toBeInstanceOf(Killed);
    await endLeases(ws, id);
    await setRecipient(ws, id, 1, { tries: 8 });
    expect(await run(id)).toBeUndefined();
    expect(provider.addresses()).toEqual([guest]);
    expect(await recipientOf(id)).toMatchObject({ state: 'sent', unanswered: true });
  });

  it('but a first attempt that was refused itself and killed before it records stays held', async () => {
    const id = await shareLink(ws, [outsider()]);
    seam.die = 'before record';
    await withNone('email.external', async () => {
      expect(await failing(id)).toBeInstanceOf(Killed);
    });
    expect(await statusesOf(id)).toEqual(['held']);
    await endLeases(ws, id);
    expect(await run(id)).toBeUndefined();
    expect(provider.addresses()).toEqual([]);
    expect(await statesOf(ws, id)).toEqual(['held']);
    expect(await recipientOf(id)).not.toHaveProperty('unanswered');
  });

  it('but 429 at every attempt stays failed', async () => {
    const id = await shareLink(ws, [outsider()]);
    provider.override = status(429);
    expect(await runQueue(ws)).toEqual(['failed', 'failed', 'failed', 'failed', 'done']);
    expect(provider.arrived).toHaveLength(5);
    expect(provider.addresses()).toEqual([]);
    expect(await statesOf(ws, id)).toEqual(['failed']);
    expect(await recipientOf(id)).not.toHaveProperty('unanswered');
  });
});
