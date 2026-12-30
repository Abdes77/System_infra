// The bill (TAS3S08, Q46.75): lying lengths, calls at once, cancelled and failed calls, the end of a
// day and of a month, limits that are none. The bound: in a day a person gets no more sound heard than
// the allowance plus the recordings in flight at once, and the call after that is refused.
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { UsageCounters } from '../../src/usage.ts';
import { transcribe } from '../../src/voice/transcribe.ts';
import { sql } from '../auth/support.ts';
import { setLimits } from '../email/tenant-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import {
  DAY_LIMIT,
  forgetSeconds,
  issue,
  type Refusal,
  type SendOptions,
  sendVoice,
  setMonthSeconds,
  storedSeconds,
  usageNotes,
} from './calls.ts';
import { base64, cat, element, wav, webm } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** What the lying sound really holds, as the provider measures it. */
const HOLDS = 110;
/** A WebM of 48,000 bytes whose header says one second. */
const short = webm({ seconds: 1, blockBytes: 60, claims: 1 });
const LIE = base64(cat(short, element([0xec], new Uint8Array(48_000 - short.length - 5))));
const lying = { audio: LIE, contentType: 'audio/webm' };
const honest = (seconds: number) => ({ audio: base64(wav(seconds)), contentType: 'audio/wav' });
/** The provider heard all of it and says how long it was. */
const measures = () => {
  const said = { text: 'Hello.', locale: 'en-US' };
  return Response.json({
    durationMilliseconds: HOLDS * 1000,
    combinedPhrases: [said],
    phrases: [said],
  });
};
const DAY_USED = { path: 'voice', code: 'voice_day' };

let ws: Workspace;
let me: Member;
let was: QuotaUsageCache;
/** The seconds of sound the provider heard, and how many calls. */
let heard: number;
let calls: number;
let provider: (signal: AbortSignal) => Promise<Response>;
const { app, voiceUsed, clear } = usageNotes();

const send = <T = Refusal>(input: unknown, o: SendOptions = {}, m: Member = me) =>
  sendVoice<T>('transcribe', ws, m, input, { ...o, app: o.app ?? app() });
const stored = (m = me) => storedSeconds(m, ws.tenantId);

beforeAll(async () => {
  ws = await crmWorkspace();
  me = ws.members.sales;
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  was = setMonthSeconds(null);
  vi.stubGlobal('fetch', (_url: unknown, init: RequestInit) => {
    heard += HOLDS;
    calls += 1;
    return provider(init.signal as AbortSignal);
  });
}, 120_000);
beforeEach(async () => {
  heard = 0;
  calls = 0;
  clear();
  provider = async () => measures();
  vi.stubEnv('AZURE_SPEECH_KEY', 'no-key');
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  await forgetSeconds(ws.tenantId);
  await setLimits(ws.tenantId, {
    [DAY_LIMIT]: 300,
    'limits.enforce': 0,
    'voice.seconds_month': null,
    'db.concurrent': 20,
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setQuotaUsage(was);
});

describe('a length that lies', () => {
  it('ten calls at once: no more than the allowance and those ten, and the next is refused', async () => {
    const one = app();
    const AT_ONCE = 10;
    // All ten are with the provider before the first is answered.
    let release = () => {};
    const together = new Promise<void>((resolve) => {
      release = resolve;
    });
    provider = async () => {
      if (calls === AT_ONCE) release();
      await together;
      return measures();
    };
    const sent = await Promise.all(
      Array.from({ length: AT_ONCE }, () => send(lying, { app: one })),
    );
    expect(sent.map((r) => r.status)).toEqual(Array(AT_ONCE).fill(200));
    expect(heard).toBeLessThanOrEqual(300 + AT_ONCE * HOLDS);
    // The day is full, to the second.
    expect(await stored()).toBe(300);
    expect(await issue(send(lying, { app: one }))).toEqual(DAY_USED);
    expect(await issue(send(honest(1), { app: one }))).toEqual(DAY_USED);
    expect(calls).toBe(AT_ONCE);
    // What was heard is what the workspace is told, not what was claimed.
    expect(voiceUsed()).toMatchObject({ voice_in_seconds: heard, voice_seconds: heard });
  });

  it('one after another: the allowance and one recording', async () => {
    const one = app();
    for (let i = 0; i < 5; i++) await send(lying, { app: one });
    expect(calls).toBe(3);
    expect(heard).toBeLessThanOrEqual(300 + HOLDS);
    expect(await stored()).toBe(300);
  });

  it('cancelled each time before the answer: it counts what its bytes can hold, not one second (F-TAS3-2)', async () => {
    await setLimits(ws.tenantId, { [DAY_LIMIT]: 90 });
    const one = app();
    for (let i = 0; i < 10; i++) {
      const cancel = new AbortController();
      provider = (signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('cancelled')));
          cancel.abort();
        });
      const res = await send(lying, { app: one, signal: cancel.signal });
      expect([503, 422]).toContain(res.status);
    }
    // 48,000 bytes at 4,000 a second: 12 seconds a call, the eighth fills the day.
    expect(calls).toBe(8);
    expect(await stored()).toBe(90);
    expect(await issue(send(lying, { app: one }))).toEqual(DAY_USED);
  });

  it('cut off on the way: the same; refused by the provider: only what was claimed', async () => {
    const counts = async (answer: () => Promise<Response>) => {
      await forgetSeconds(ws.tenantId);
      provider = answer;
      expect((await send(lying)).status).toBe(503);
      return stored();
    };
    const cut: [string, () => Promise<Response>][] = [
      ['the connection lost', () => Promise.reject(new Error('lost'))],
      ['no JSON', async () => new Response('Hello.')],
      ['too much', async () => new Response('', { headers: { 'content-length': '9999999' } })],
    ];
    for (const [what, answer] of cut) expect(await counts(answer), what).toBe(12);
    for (const status of [400, 403]) {
      expect(await counts(async () => new Response('', { status })), String(status)).toBe(1);
    }
    // Not set up here: nothing was sent.
    vi.stubEnv('AZURE_SPEECH_REGION', 'nowhere');
    calls = 0;
    expect(await counts(async () => measures())).toBe(1);
    expect(calls).toBe(0);
  });

  it('failed calls again and again end with the day too', async () => {
    await setLimits(ws.tenantId, { [DAY_LIMIT]: 5 });
    const one = app();
    provider = async () => new Response('', { status: 400 });
    const statuses = [];
    for (let i = 0; i < 8; i++) statuses.push((await send(honest(1), { app: one })).status);
    expect(statuses).toEqual([503, 503, 503, 503, 503, 422, 422, 422]);
    expect(calls).toBe(5);
  });

  it('a refused sound costs nobody anything', async () => {
    for (const audio of ['', 'AAAA', base64(wav(0)), base64(wav(122))]) {
      expect((await send({ audio, contentType: '' })).status).toBe(422);
    }
    expect([calls, await stored()]).toEqual([0, 0]);
  });
});

describe('many people of one workspace', () => {
  it('each has a day of their own, and nobody uses up a colleague’s', async () => {
    const people = [me, ws.members.admin, ws.members.viewer, ws.members.limited];
    const one = app();
    const sent = await Promise.all(
      people.flatMap((m) => Array.from({ length: 4 }, () => send(lying, { app: one }, m))),
    );
    expect(sent.every((r) => r.status === 200 || r.status === 422)).toBe(true);
    for (const m of people) expect(await stored(m)).toBe(300);
    expect(heard).toBeLessThanOrEqual(people.length * 300 + sent.length * HOLDS);
    expect(await stored(ws.mover)).toBe(0);
    expect((await send(honest(1), { app: one }, ws.mover)).status).toBe(200);
  });

  it('the month: what was in flight passes it, the next person is refused', async () => {
    await setLimits(ws.tenantId, { 'voice.seconds_month': 200, 'limits.enforce': 1 });
    setMonthSeconds(0);
    try {
      const one = app();
      const people = [me, ws.members.admin, ws.members.viewer];
      // All three are past the month's check and with the provider before the first is counted. A
      // call that ends without that lets the others go too, so that the statuses say what happened.
      let release = () => {};
      const together = new Promise<void>((resolve) => {
        release = resolve;
      });
      provider = async () => {
        if (calls === people.length) release();
        await together;
        return measures();
      };
      const sent = await Promise.all(
        people.map((m) => send(lying, { app: one }, m).finally(() => release())),
      );
      expect(sent.map((r) => r.status)).toEqual([200, 200, 200]);
      const next = await send(honest(1), { app: one }, ws.members.limited);
      expect([next.status, next.data.code]).toEqual([402, 'QUOTA_EXCEEDED']);
      expect(await stored(ws.members.limited)).toBe(0);
      expect(calls).toBe(3);
    } finally {
      setMonthSeconds(null);
    }
  });
});

describe('limits that are none', () => {
  it('a fraction, a negative or an endless number: the default of 1,800 seconds, never no limit', async () => {
    const today = new Date().toISOString().slice(0, 10);
    for (const limit of [-1, 1.5, 1e300]) {
      await setLimits(ws.tenantId, { [DAY_LIMIT]: limit });
      await forgetSeconds(ws.tenantId);
      await sql(
        `insert into auth.verification (id, identifier, value, expires_at)
         values ($1, $2, '1797', now() + interval '1 hour')`,
        [newId(), `rate-limit:voice-seconds:${ws.tenantId}:${me.userId}:${today}`],
      );
      expect(await issue(send(honest(4))), String(limit)).toEqual(DAY_USED);
      expect(calls, String(limit)).toBe(0);
    }
  });

  it('a day of 0 seconds allows none, also not the first second', async () => {
    await setLimits(ws.tenantId, { [DAY_LIMIT]: 0 });
    await forgetSeconds(ws.tenantId);
    for (const seconds of [1, 4]) {
      expect(await issue(send(honest(seconds))), String(seconds)).toEqual(DAY_USED);
    }
    expect(calls).toBe(0);
  });

  it('`observe` lets the month pass and never the day', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    await setLimits(ws.tenantId, { 'voice.seconds_month': 1, 'limits.enforce': 0 });
    setMonthSeconds(1000);
    try {
      const one = app();
      const statuses = [];
      for (let i = 0; i < 5; i++) statuses.push((await send(lying, { app: one })).status);
      expect(statuses).toEqual([200, 200, 200, 422, 422]);
      expect(await stored()).toBe(300);
    } finally {
      setMonthSeconds(null);
    }
  });
});

describe('the end of a day and of a month', () => {
  const user = newId();
  const storedOn = async (tenantId: string, day: string) => {
    const [row] = await sql('select value from auth.verification where identifier = $1', [
      `rate-limit:voice-seconds:${tenantId}:${user}:${day}`,
    ]);
    return Number(row?.value ?? 0);
  };
  const context = (tenantId: string, limits: Record<string, number>) =>
    ({
      tenant: { id: tenantId, name: 'Acme' },
      user: { id: user },
      limits,
      config: { recordTypes: [] },
      usage: new UsageCounters(),
    }) as unknown as TenantContext;
  const clock = (time: string) => vi.setSystemTime(new Date(time));

  it('a call over midnight counts wholly in the day it began', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Keeping is asked last and has no workspace to read here.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenantId = newId();
    const ctx = context(tenantId, { [DAY_LIMIT]: 115 });
    clock('2031-12-31T23:59:59.900Z');
    provider = async () => {
      clock('2032-01-01T00:00:00.100Z');
      return measures();
    };
    const input = { audio: LIE, lang: 'en' };
    expect(await transcribe(ctx, input)).toMatchObject({ seconds: HOLDS });
    expect(await storedOn(tenantId, '2031-12-31')).toBe(HOLDS);
    expect(await storedOn(tenantId, '2032-01-01')).toBe(0);
    // The new day has its own allowance, and the old one is still what it was.
    expect(await transcribe(ctx, input)).toMatchObject({ seconds: HOLDS });
    expect(await transcribe(ctx, input)).toMatchObject({ seconds: HOLDS });
    await expect(transcribe(ctx, input)).rejects.toMatchObject({ issues: [DAY_USED] });
    expect(await storedOn(tenantId, '2032-01-01')).toBe(115);
    clock('2031-12-31T23:59:59.900Z');
    await expect(transcribe(ctx, { audio: base64(wav(6)), lang: 'en' })).rejects.toMatchObject({
      issues: [DAY_USED],
    });
  });

  it('the month’s quota is full until the last moment and free after it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const tenantId = newId();
    const sums: Record<string, number> = { '2031-12': 1000, '2032-01': 0 };
    const before = setQuotaUsage(
      quotaUsageCache({
        read: async () => {
          const latestDay = new Date().toISOString().slice(0, 10);
          const monthSum = sums[latestDay.slice(0, 7)] ?? 0;
          return [{ metric: 'voice_seconds', latest: 0, latestDay, monthSum }];
        },
      }),
    );
    try {
      const ctx = context(tenantId, { 'voice.seconds_month': 1000, 'limits.enforce': 1 });
      const input = { audio: base64(wav(1)), lang: 'en' };
      clock('2031-12-31T23:59:59.999Z');
      await expect(transcribe(ctx, input)).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED' });
      expect(await storedOn(tenantId, '2031-12-31')).toBe(0);
      clock('2032-01-01T00:00:00.000Z');
      expect(await transcribe(ctx, input)).toMatchObject({ seconds: HOLDS });
    } finally {
      setQuotaUsage(before);
    }
  });
});
