// `voice.transcribe` (TAS3S03b, Q46.72, Q46.74, Q46.75) through the app: what is taken and refused,
// the language and the names given to the provider, the allowance of a person's day, the quota of the
// workspace's month and the usage written. The provider is a stand-in that notes every call, so each
// refusal also shows that nothing was sent.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type SpeechAdapter,
  SpeechUnavailableError,
  setSpeechForTests,
} from '../../src/adapters/speech.ts';
import { addOrganizationMember, createSupportSession } from '../../src/auth/index.ts';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { writeUserSettings } from '../../src/notifications/prefs.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { UsageCounters } from '../../src/usage.ts';
import { transcribe } from '../../src/voice/transcribe.ts';
import { sql } from '../auth/support.ts';
import { setLimits } from '../email/tenant-support.ts';
import { inChange, redeemedSupportHandoff } from '../notifications/support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Member, type Workspace } from '../procedures/support.ts';
import { base64, fixture, wav } from './support.ts';

type Asked = Parameters<SpeechAdapter['transcribe']>[0];
type Said = Awaited<ReturnType<SpeechAdapter['transcribe']>>;
interface Answer {
  text: string;
  lang: string;
  seconds: number;
  kept: boolean;
}
interface Refusal {
  code: string;
  data?: { issues?: unknown; reason?: string; key?: string; used?: number; limit?: number };
}
interface Result<T> {
  status: number;
  data: T;
}

const LIMIT = 'voice.user_day_seconds';
const HELLO: Said = { text: 'Hello there.', locale: 'en-US', seconds: 0 };

let ws: Workspace;
let other: Workspace;
/** Every call the provider got. */
const asked: Asked[] = [];
let says: (i: Asked) => Promise<Said>;
let was: QuotaUsageCache;

/** The usage written by the requests of `app()`, by metric. */
let used: Record<string, number>;
/** A fresh app: it reads the workspace's limits and features again. */
const app = () =>
  testApp({
    usage: async (batch) => {
      for (const { metric, value } of batch) used[metric] = (used[metric] ?? 0) + value;
    },
  });
/** What speech counted, without the other metrics of a request. */
const voiceUsed = () =>
  Object.fromEntries(Object.entries(used).filter(([metric]) => metric.includes('voice')));

const soundOf = (seconds: number) => ({ audio: base64(wav(seconds)), contentType: 'audio/wav' });

async function send<T = Answer>(
  m: Pick<Member, 'session'> | null,
  input: unknown,
  o: { on?: Workspace; app?: ReturnType<typeof app>; headers?: object; signal?: AbortSignal } = {},
): Promise<Result<T>> {
  const { host } = o.on ?? ws;
  const res = await (o.app ?? app()).fetch(
    new Request(`https://${host}/api/rpc/voice/transcribe`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        'content-type': 'application/json',
        ...(m ? { cookie: m.session.cookie } : {}),
        ...o.headers,
      },
      body: JSON.stringify({ json: input }),
      ...(o.signal ? { signal: o.signal } : {}),
    }),
  );
  return { status: res.status, data: ((await res.json()) as { json: T }).json };
}

/** The one issue of a `VALIDATION`. */
async function issue(sent: Promise<Result<Refusal>>): Promise<unknown> {
  const { status, data } = await sent;
  expect({ status, code: data.code }, JSON.stringify(data)).toEqual({
    status: 422,
    code: 'VALIDATION',
  });
  const issues = data.data?.issues as unknown[];
  expect(issues).toHaveLength(1);
  return issues[0];
}

/** The seconds stored for a person today; 0 without a row. */
async function stored(m: { userId: string }, tenantId = ws.tenantId): Promise<number> {
  const day = new Date().toISOString().slice(0, 10);
  const rows = await sql('select value from auth.verification where identifier = $1', [
    `rate-limit:voice-seconds:${tenantId}:${m.userId}:${day}`,
  ]);
  return Number(rows[0]?.value ?? 0);
}
const forget = (tenantId: string) =>
  sql('delete from auth.verification where identifier like $1', [
    `rate-limit:voice-seconds:${tenantId}:%`,
  ]);

beforeAll(async () => {
  [ws, other] = await Promise.all([crmWorkspace(), crmWorkspace()]);
  await Promise.all(
    [ws, other].map((w) => overrideFeatures(w.tenantId, { 'assistant.voice': true })),
  );
  was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
}, 120_000);

beforeEach(async () => {
  asked.length = 0;
  used = {};
  says = async () => HELLO;
  setSpeechForTests({
    transcribe: (i) => {
      asked.push(i);
      return says(i);
    },
    speak: () => Promise.reject(new Error('not asked here')),
  });
  await Promise.all([ws, other].map((w) => forget(w.tenantId)));
  await setLimits(ws.tenantId, { [LIMIT]: 1800, 'limits.enforce': 0, 'voice.seconds_month': 0 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => {
  setSpeechForTests(null);
  setQuotaUsage(was);
});

describe('what is taken', () => {
  it('2,000,000 characters of sound, the bytes as they were', async () => {
    // 1,500,000 bytes: 44 of the header, 48,000 for each second.
    const sound = wav((1_500_000 - 44) / 48_000, 48_000);
    const audio = base64(sound);
    expect(audio).toHaveLength(2_000_000);
    const res = await send(ws.members.sales, { audio, contentType: 'audio/wav' });
    expect(res).toEqual({
      status: 200,
      data: { text: 'Hello there.', lang: 'en', seconds: 32, kept: false },
    });
    expect(asked).toHaveLength(1);
    expect(asked[0]?.contentType).toBe('audio/wav');
    expect(Buffer.compare(asked[0]?.audio as Uint8Array, sound)).toBe(0);
  });

  it('the type is read from the bytes; what the caller names is not trusted and no error', async () => {
    for (const contentType of ['audio/webm;codecs=opus', 'text/html', '']) {
      const res = await send(ws.members.sales, { audio: base64(fixture('beep.ogg')), contentType });
      expect(res.status).toBe(200);
    }
    expect(asked.map((i) => i.contentType)).toEqual(['audio/ogg', 'audio/ogg', 'audio/ogg']);
  });

  it('without a key a development app hears with the stand-in', async () => {
    setSpeechForTests(null);
    vi.stubEnv('AZURE_SPEECH_KEY', '');
    vi.stubEnv('AZURE_SPEECH_REGION', '');
    const audio = base64(fixture('beep.mp3'));
    const res = await send(ws.members.sales, { audio, contentType: 'audio/mpeg', lang: 'de' });
    expect(res.data).toEqual({ text: 'Was steht heute an?', lang: 'de', seconds: 2, kept: false });
  });
});

describe('what is refused, before anything is sent or counted', () => {
  afterEach(async () => {
    expect(asked, 'the provider was not asked').toEqual([]);
    expect(voiceUsed()).toEqual({});
    expect(await stored(ws.members.sales)).toBe(0);
  });
  const audioIssue = (audio: string) =>
    issue(send(ws.members.sales, { audio, contentType: 'audio/wav' }));

  it.each<[string, string, Uint8Array]>([
    ['sound_long', '1,500,001 bytes', wav((1_500_001 - 44) / 48_000, 48_000)],
    ['sound_long', '122 seconds', wav(122)],
    ['sound_empty', 'no byte', new Uint8Array()],
    ['sound_empty', 'a header without sound', wav(0)],
    ['sound_kind', 'a text', new TextEncoder().encode('Not a sound, only words. '.repeat(20))],
    ['sound_kind', 'a picture track', fixture('picture.webm')],
  ])('%s: %s', async (code, _what, sound) => {
    expect(await audioIssue(base64(sound))).toEqual({ path: 'audio', code });
  });

  it('sound_kind: anything but strict base64', async () => {
    const good = base64(fixture('beep.webm'));
    const bad = [`data:audio/webm;base64,${good}`, good.slice(0, -1), ` ${good}`, `${good}\n`];
    // The URL alphabet, padding in the middle, and bits after the last byte that are not zero.
    bad.push(good.replace(/.$/, '_'), `${base64(wav(1).slice(0, 100))}${good}`, 'AB==');
    for (const audio of bad) {
      expect(await audioIssue(audio), audio.slice(0, 30)).toEqual({
        path: 'audio',
        code: 'sound_kind',
      });
    }
  });

  it('more characters than the schema takes, or no sound at all: BAD_REQUEST', async () => {
    for (const audio of ['A'.repeat(2_010_001), undefined, 5, ['AAAA']]) {
      const res = await send<Refusal>(ws.members.sales, { audio, contentType: 'audio/wav' });
      expect([res.status, res.data.code]).toEqual([400, 'BAD_REQUEST']);
    }
  });

  it('voice_language: a language named without a voice here', async () => {
    for (const lang of ['fi', 'xx-YY', '']) {
      const sent = send<Refusal>(ws.members.sales, { ...soundOf(1), lang });
      expect(await issue(sent)).toEqual({ path: 'lang', code: 'voice_language' });
    }
  });

  it('nobody signed in: UNAUTHENTICATED; the feature off: NOT_FOUND', async () => {
    expect((await send(null, soundOf(1))).status).toBe(401);
    await overrideFeatures(ws.tenantId, { 'assistant.voice': false });
    try {
      const res = await send<Refusal>(ws.members.sales, soundOf(1));
      expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
    } finally {
      await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
    }
  });

  it('a support session and any preview: FORBIDDEN, also for a sound that is none', async () => {
    const m = ws.members.sales;
    const handoff = await redeemedSupportHandoff(m.userId, ws.tenantId);
    const support = await createSupportSession(m.userId, ws.tenantId, handoff.id, handoff.staffId);
    const session = { ...m.session, cookie: support.setCookie.split(';')[0] as string };
    for (const input of [soundOf(1), { audio: '!', contentType: '' }]) {
      const res = await send<Refusal>({ session }, input);
      expect([res.status, res.data.code]).toEqual([403, 'FORBIDDEN']);
      for (const who of [m, ws.members.admin]) {
        for (const preview of ['1', 'live']) {
          const headers = { 'x-config-preview': preview };
          const seen = await send<Refusal>(who, input, { headers });
          expect([seen.status, seen.data.code], preview).toEqual([403, 'FORBIDDEN']);
        }
      }
    }
    expect(await stored(ws.members.admin)).toBe(0);
  });
});

describe('the language', () => {
  const m = () => ws.members.viewer;
  const speaks = (locale: string | null) =>
    inChange(ws.tenantId, (tx) => writeUserSettings(tx, m().userId, { locale }));
  const localesFor = async (lang?: string) => {
    asked.length = 0;
    const res = await send(m(), { ...soundOf(1), ...(lang === undefined ? {} : { lang }) });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return asked[0]?.locales;
  };

  it('is the one named, else the stored one of the member, else English', async () => {
    expect(await localesFor()).toEqual(['en-US']);
    await speaks('sv');
    expect(await localesFor()).toEqual(['sv-SE']);
    expect(await localesFor('de')).toEqual(['de-DE']);
    expect(await localesFor('ar-XB')).toEqual(['ar-SA']);
    await speaks('fr-CA');
    expect(await localesFor()).toEqual(['fr-FR']);
    // Stored, but without a voice here.
    await speaks('fi');
    expect(await localesFor()).toEqual(['en-US']);
    await speaks(null);
    expect(await localesFor()).toEqual(['en-US']);
  });

  it('the answer names the base language heard', async () => {
    const heard = async (locale: string | null) => {
      says = async () => ({ ...HELLO, locale });
      return (await send(m(), { ...soundOf(1), lang: 'sv' })).data.lang;
    };
    expect(await heard('sv-SE')).toBe('sv');
    expect(await heard('de-AT')).toBe('de');
    expect(await heard(null)).toBe('sv');
  });
});

describe('the names to expect', () => {
  it("are the workspace's and those of the record types the member sees, nothing else", async () => {
    const [{ name = '' } = {}] = await withConn('migrator', 'platform', (c) =>
      c.query('select name from platform.tenants where id = $1::uuid', [ws.tenantId]),
    );
    const admin = testApp().as(ws.members.admin.session, ws.host);
    const config = (await admin.call('config.resolved')).data as {
      config: { recordTypes: { id: string; name: Record<string, string> }[] };
    };
    const types = config.config.recordTypes;
    const deal = types.find((t) => t.name.en === 'Deal');
    expect(types.length).toBeGreaterThan(1);
    await send(ws.members.admin, soundOf(1));
    expect(asked[0]?.phrases).toEqual([String(name), ...types.map((t) => t.name.en)]);
    // This member's role reads deals only.
    await send(ws.members.limited, soundOf(1));
    expect(asked[1]?.phrases).toEqual([String(name), deal?.name.en]);
  });

  it('are in the language or English, at most 50, none longer than 60 characters', async () => {
    const namesFor = async (lang: string, names: Record<string, string>[], tenant = 'Acme') => {
      const ctx = {
        tenant: { id: newId(), name: tenant },
        user: { id: newId() },
        limits: {},
        config: { recordTypes: names.map((name) => ({ name })) },
        usage: new UsageCounters(),
      } as unknown as TenantContext;
      asked.length = 0;
      await transcribe(ctx, { audio: base64(wav(1)), lang });
      return asked[0]?.phrases;
    };
    const names = [{ en: 'Deal', sv: 'Affär' }, { en: 'Task' }, { en: ' Two\n lines ', sv: '' }];
    expect(await namesFor('sv-SE', names)).toEqual(['Acme', 'Affär', 'Task']);
    expect(await namesFor('en', names)).toEqual(['Acme', 'Deal', 'Task', 'Two lines']);
    // 60 characters are taken, 61 are not; a name twice is one phrase.
    const long = [{ en: 'x'.repeat(60) }, { en: 'y'.repeat(61) }, { en: 'Acme' }];
    expect(await namesFor('en', long)).toEqual(['Acme', 'x'.repeat(60)]);
    const many = Array.from({ length: 80 }, (_, i) => ({ en: `Type ${i}` }));
    const taken = await namesFor('en', many, 'z'.repeat(61));
    expect(taken).toHaveLength(50);
    expect(taken?.at(-1)).toBe('Type 49');
  });
});

describe("a person's day", () => {
  it('spent: voice_day, always, and the provider is not asked', async () => {
    await setLimits(ws.tenantId, { [LIMIT]: 10 });
    const m = ws.members.sales;
    expect((await send(m, soundOf(4))).status).toBe(200);
    expect((await send(m, soundOf(4))).status).toBe(200);
    // Two seconds are left: three do not fit, two do.
    const refused = await issue(send<Refusal>(m, soundOf(3)));
    expect(refused).toEqual({ path: 'voice', code: 'voice_day' });
    expect(await stored(m)).toBe(8);
    expect((await send(m, soundOf(2))).status).toBe(200);
    expect(await issue(send<Refusal>(m, soundOf(1)))).toEqual(refused);
    expect(await stored(m)).toBe(10);
    expect(asked).toHaveLength(3);
    expect(voiceUsed()).toEqual({ voice_requests: 3, voice_in_seconds: 10, voice_seconds: 10 });
  });

  it('holds to the second when many calls of one second come at once', async () => {
    await setLimits(ws.tenantId, { [LIMIT]: 3 });
    const m = ws.members.sales;
    const one = app();
    const sent = await Promise.all(
      Array.from({ length: 8 }, () => send(m, soundOf(1), { app: one })),
    );
    expect(sent.map((r) => r.status).sort()).toEqual([200, 200, 200, 422, 422, 422, 422, 422]);
    expect(await stored(m)).toBe(3);
    expect(asked).toHaveLength(3);
  });

  it('two people, and one person in two workspaces, have their own', async () => {
    for (const w of [ws, other]) await setLimits(w.tenantId, { [LIMIT]: 2 });
    const { sales, viewer } = ws.members;
    await addOrganizationMember(other.tenantId, sales.userId);
    const elsewhere = { session: await signInAs(sales.email, other.host) };
    expect((await send(sales, soundOf(2))).status).toBe(200);
    expect((await send(sales, soundOf(1))).status).toBe(422);
    expect((await send(viewer, soundOf(2))).status).toBe(200);
    expect((await send(elsewhere, soundOf(2), { on: other })).status).toBe(200);
    expect((await send(elsewhere, soundOf(1), { on: other })).status).toBe(422);
    expect(await stored(sales, other.tenantId)).toBe(2);
  });

  it('a provider that measured 47.2 seconds more adds 48', async () => {
    says = async () => ({ ...HELLO, seconds: 49.2 });
    const res = await send(ws.members.sales, soundOf(2));
    expect(res).toMatchObject({ status: 200, data: { text: 'Hello there.', seconds: 50 } });
    expect(await stored(ws.members.sales)).toBe(50);
    expect(voiceUsed()).toEqual({ voice_requests: 1, voice_in_seconds: 50, voice_seconds: 50 });
  });

  it('a provider that measured less changes nothing', async () => {
    says = async () => ({ ...HELLO, seconds: 1.5 });
    expect((await send(ws.members.sales, soundOf(4))).data.seconds).toBe(4);
    expect(await stored(ws.members.sales)).toBe(4);
  });

  it('when only 10 seconds are left it adds those 10, and the next call is refused', async () => {
    await setLimits(ws.tenantId, { [LIMIT]: 12 });
    says = async () => ({ ...HELLO, seconds: 49.2 });
    expect((await send(ws.members.sales, soundOf(2))).status).toBe(200);
    expect(await stored(ws.members.sales)).toBe(12);
    expect(voiceUsed()).toEqual({ voice_requests: 1, voice_in_seconds: 50, voice_seconds: 50 });
    const next = issue(send<Refusal>(ws.members.sales, soundOf(1)));
    expect(await next).toEqual({ path: 'voice', code: 'voice_day' });
    expect(asked).toHaveLength(1);
  });

  it('above 121 seconds measured: sound_long without the text, and all of it counted', async () => {
    says = async () => ({ ...HELLO, seconds: 121 });
    expect((await send(ws.members.sales, soundOf(1))).status).toBe(200);
    await forget(ws.tenantId);
    used = {};
    says = async () => ({ ...HELLO, seconds: 121.01 });
    const res = await send<Refusal>(ws.members.sales, soundOf(1));
    expect(res.data.data?.issues).toEqual([{ path: 'audio', code: 'sound_long' }]);
    expect(JSON.stringify(res)).not.toContain('Hello');
    expect(await stored(ws.members.sales)).toBe(122);
    expect(voiceUsed()).toEqual({ voice_requests: 1, voice_in_seconds: 122, voice_seconds: 122 });
  });

  it('a measured length of hours counts as far as the day goes', async () => {
    await setLimits(ws.tenantId, { [LIMIT]: 4000 });
    says = async () => ({ ...HELLO, seconds: 3 * 3600 });
    const sent = issue(send<Refusal>(ws.members.sales, soundOf(1)));
    expect(await sent).toEqual({ path: 'audio', code: 'sound_long' });
    expect(await stored(ws.members.sales)).toBe(4000);
    expect(voiceUsed()).toMatchObject({ voice_seconds: 10_800 });
  });

  it('no words heard: sound_empty, counted like any answer', async () => {
    says = async () => ({ text: ' ', locale: null, seconds: 2 });
    const sent = issue(send<Refusal>(ws.members.sales, soundOf(2)));
    expect(await sent).toEqual({ path: 'audio', code: 'sound_empty' });
    expect(await stored(ws.members.sales)).toBe(2);
    expect(voiceUsed()).toEqual({ voice_requests: 1, voice_in_seconds: 2, voice_seconds: 2 });
  });
});

describe("the workspace's month", () => {
  const KEY = 'voice.seconds_month';
  const today = () => new Date().toISOString().slice(0, 10);
  const spoken = (monthSum: number) =>
    setQuotaUsage(
      quotaUsageCache({
        read: async () => [{ metric: 'voice_seconds', latest: 0, latestDay: today(), monthSum }],
      }),
    );
  afterEach(() => {
    setQuotaUsage(quotaUsageCache({ read: async () => [] }));
  });

  it('enforce: refused when these seconds pass it, before the day is counted', async () => {
    await setLimits(ws.tenantId, { [KEY]: 100, 'limits.enforce': 1 });
    spoken(97);
    const res = await send<Refusal>(ws.members.sales, soundOf(4));
    expect([res.status, res.data.code]).toEqual([402, 'QUOTA_EXCEEDED']);
    expect(res.data.data).toEqual({ key: KEY, used: 97, limit: 100 });
    expect(asked).toEqual([]);
    expect(await stored(ws.members.sales)).toBe(0);
    expect(voiceUsed()).toEqual({});
    // Three seconds fit exactly, and are seen by the next call at once.
    const one = app();
    expect((await send(ws.members.sales, soundOf(3), { app: one })).status).toBe(200);
    expect((await send(ws.members.sales, soundOf(1), { app: one })).status).toBe(402);
    expect(asked).toHaveLength(1);
  });

  it('observe: only counted', async () => {
    await setLimits(ws.tenantId, { [KEY]: 100, 'limits.enforce': 0 });
    spoken(97);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    expect((await send(ws.members.sales, soundOf(4))).status).toBe(200);
    expect(voiceUsed()).toEqual({
      'over.voice.seconds_month': 1,
      voice_requests: 1,
      voice_in_seconds: 4,
      voice_seconds: 4,
    });
  });

  it('no value: no quota', async () => {
    await setLimits(ws.tenantId, { 'limits.enforce': 1 });
    spoken(1_000_000);
    expect((await send(ws.members.sales, soundOf(4))).status).toBe(200);
  });
});

describe('a provider that does not answer', () => {
  it.each(['config', 'provider'] as const)(
    '%s: AI_UNAVAILABLE with that reason',
    async (reason) => {
      says = () => Promise.reject(new SpeechUnavailableError(reason, 500));
      const res = await send<Refusal>(ws.members.sales, soundOf(3));
      expect([res.status, res.data.code]).toEqual([503, 'AI_UNAVAILABLE']);
      expect(res.data.data).toEqual({ reason });
      // The seconds are not given back; the call is counted, its seconds are not.
      expect(await stored(ws.members.sales)).toBe(3);
      expect(voiceUsed()).toEqual({ voice_requests: 1 });
    },
  );

  it('language: voice_language', async () => {
    says = () => Promise.reject(new SpeechUnavailableError('language'));
    const sent = issue(send<Refusal>(ws.members.sales, soundOf(1)));
    expect(await sent).toEqual({ path: 'lang', code: 'voice_language' });
  });

  it('a request the person cancelled: the provider sees it, the counters are right', async () => {
    const cancel = new AbortController();
    let seen: AbortSignal | undefined;
    says = ({ signal }) =>
      new Promise((_resolve, reject) => {
        seen = signal;
        signal?.addEventListener('abort', () =>
          reject(new SpeechUnavailableError('provider', 'aborted')),
        );
        cancel.abort();
      });
    const res = await send<Refusal>(ws.members.sales, soundOf(3), { signal: cancel.signal });
    expect(seen?.aborted).toBe(true);
    expect(res.data.data).toEqual({ reason: 'provider' });
    expect(await stored(ws.members.sales)).toBe(3);
    expect(voiceUsed()).toEqual({ voice_requests: 1 });
  });

  it('hosted without a key: AI_UNAVAILABLE with config, and the rest of the app answers', async () => {
    setSpeechForTests(null);
    vi.stubEnv('AZURE_SPEECH_KEY', '');
    vi.stubEnv('AZURE_SPEECH_REGION', '');
    vi.stubEnv('VERCEL', '1');
    const one = app();
    const res = await send<Refusal>(ws.members.sales, soundOf(1), { app: one });
    expect([res.status, res.data.code]).toEqual([503, 'AI_UNAVAILABLE']);
    expect(res.data.data).toEqual({ reason: 'config' });
    const client = one.as(ws.members.sales.session, ws.host);
    expect((await client.call('me.get')).status).toBe(200);
    expect((await client.get('/api/health')).status).toBe(200);
  });
});

it('the seconds reach the stored usage of the workspace', async () => {
  const lasting = testApp();
  says = async () => ({ ...HELLO, seconds: 2.4 });
  expect((await send(ws.members.sales, soundOf(1), { app: lasting })).status).toBe(200);
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `select metric, value::text as value from platform.usage_daily
        where tenant_id = $1::uuid and metric like 'voice%' order by metric`,
      [ws.tenantId],
    ),
  );
  expect(rows).toEqual([
    { metric: 'voice_in_seconds', value: '3' },
    { metric: 'voice_requests', value: '1' },
    { metric: 'voice_seconds', value: '3' },
  ]);
});
