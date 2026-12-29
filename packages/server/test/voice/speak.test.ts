// `voice.speak` (TAS3S04, Q46.73 to Q46.75) through the app: what is taken and refused, the
// language, the allowance and the quota shared with listening, and the usage written. The provider is
// a stand-in that notes every call, so each refusal also shows that nothing was sent.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type SpeechAdapter, SpeechUnavailableError } from '../../src/adapters/speech.ts';
import { spokenFixture } from '../../src/adapters/speech-fixtures.ts';
import { type QuotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { writeUserSettings } from '../../src/notifications/prefs.ts';
import { setLimits } from '../email/tenant-support.ts';
import { inChange } from '../notifications/plain.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import {
  DAY_LIMIT,
  forgetSeconds,
  issue,
  type Refusal,
  type Sender,
  type SendOptions,
  sendVoice,
  setMonthSeconds,
  storedSeconds,
  supportSender,
  usageNotes,
  withProvider,
} from './calls.ts';
import { base64, wav } from './support.ts';

type Asked = Parameters<SpeechAdapter['speak']>[0];
type Said = Awaited<ReturnType<SpeechAdapter['speak']>>;
interface Answer {
  audio: string;
  contentType: string;
}

/** Begins as an MP3 frame; the rest is no valid UTF-8, so a detour over text would change it. */
const MP3 = new Uint8Array([0xff, 0xf3, 0x64, 0xc4, 0x00, 0x80, 0xfe, 0xff]);
const MONTH = 'voice.seconds_month';

let ws: Workspace;
/** Every text the provider got, and how many sounds. */
const asked: Asked[] = [];
let listened = 0;
let says: (i: Asked) => Promise<Said>;
let was: QuotaUsageCache;

const { app, voiceUsed, clear } = usageNotes();
const speak = <T = Answer>(m: Sender, input: unknown, o: SendOptions = {}) =>
  sendVoice<T>('speak', ws, m, input, { ...o, app: o.app ?? app() });
const listen = <T = { seconds: number }>(m: Sender, seconds: number, o: SendOptions = {}) =>
  sendVoice<T>(
    'transcribe',
    ws,
    m,
    { audio: base64(wav(seconds)), contentType: 'audio/wav' },
    {
      ...o,
      app: o.app ?? app(),
    },
  );
const stored = (m: { userId: string } = ws.members.sales) => storedSeconds(m, ws.tenantId);
/** A text that counts as so many seconds. */
const lasting = (seconds: number) => 'a'.repeat(seconds * 15);

beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  was = setMonthSeconds(null);
}, 120_000);

beforeEach(async () => {
  asked.length = 0;
  listened = 0;
  clear();
  says = async ({ text }) => ({ audio: MP3, contentType: 'audio/mpeg', characters: text.length });
  withProvider({
    transcribe: async () => {
      listened += 1;
      return { text: 'Hello there.', locale: 'en-US', seconds: 0 };
    },
    speak: (i) => {
      asked.push(i);
      return says(i);
    },
  });
  await forgetSeconds(ws.tenantId);
  await setLimits(ws.tenantId, { [DAY_LIMIT]: 1800, 'limits.enforce': 0, [MONTH]: null });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(() => {
  setQuotaUsage(was);
});

describe('what is spoken', () => {
  it('a text becomes the MP3 of the provider, byte for byte', async () => {
    const res = await speak(ws.members.sales, { text: 'You have three tasks today.' });
    expect(res).toEqual({
      status: 200,
      data: { audio: Buffer.from(MP3).toString('base64'), contentType: 'audio/mpeg' },
    });
    expect(asked.map(({ text, locale }) => [text, locale])).toEqual([
      ['You have three tasks today.', 'en-US'],
    ]);
    // 27 characters are 1.8 seconds.
    expect(voiceUsed()).toEqual({ voice_requests: 1, voice_out_characters: 27, voice_seconds: 2 });
    expect(await stored()).toBe(2);
  });

  it('1,500 characters are taken, an emoji being one; 1,501 are not', async () => {
    for (const text of ['x'.repeat(1500), '😀'.repeat(1500)]) {
      asked.length = 0;
      clear();
      await forgetSeconds(ws.tenantId);
      expect((await speak(ws.members.sales, { text })).status).toBe(200);
      expect(asked[0]?.text).toBe(text);
      expect(voiceUsed()).toEqual({
        voice_requests: 1,
        voice_out_characters: 1500,
        voice_seconds: 100,
      });
      expect(await stored()).toBe(100);
      const over = await speak<Refusal>(ws.members.sales, { text: `${text}y` });
      expect([over.status, over.data.code]).toEqual([400, 'BAD_REQUEST']);
      expect(asked).toHaveLength(1);
      expect(await stored()).toBe(100);
    }
  });

  it('seconds are the characters sent divided by 15, rounded up', async () => {
    for (const [text, sent, seconds] of [
      ['a', 'a', 1],
      ['a'.repeat(15), 'a'.repeat(15), 1],
      ['a'.repeat(16), 'a'.repeat(16), 2],
      // What is not sent is not counted: outer spaces and what XML forbids.
      [` \n\u0000 ${'a'.repeat(15)}\ud800 \t`, 'a'.repeat(15), 1],
      ['two  words', 'two  words', 1],
    ] as const) {
      asked.length = 0;
      clear();
      await forgetSeconds(ws.tenantId);
      expect((await speak(ws.members.sales, { text })).status).toBe(200);
      expect(asked[0]?.text).toBe(sent);
      expect(await stored()).toBe(seconds);
      expect(voiceUsed()).toEqual({
        voice_requests: 1,
        voice_out_characters: sent.length,
        voice_seconds: seconds,
      });
    }
  });

  it('without a key a development app speaks with the stand-in', async () => {
    vi.restoreAllMocks();
    vi.stubEnv('AZURE_SPEECH_KEY', '');
    vi.stubEnv('AZURE_SPEECH_REGION', '');
    const res = await speak(ws.members.sales, { text: 'Hallo', lang: 'de' });
    expect(res.data).toEqual({ audio: base64(spokenFixture()), contentType: 'audio/mpeg' });
  });
});

describe('the language', () => {
  const m = () => ws.members.viewer;
  const speaks = (locale: string | null) =>
    inChange(ws.tenantId, (tx) => writeUserSettings(tx, m().userId, { locale }));
  const localeFor = async (lang?: string) => {
    asked.length = 0;
    const res = await speak(m(), { text: 'Hello', ...(lang === undefined ? {} : { lang }) });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    return asked[0]?.locale;
  };

  it.each([
    ['en', 'en-US'],
    ['sv', 'sv-SE'],
    ['de', 'de-DE'],
    ['fr', 'fr-FR'],
    ['es', 'es-ES'],
    ['ar', 'ar-SA'],
  ])('%s: named, and stored for the member', async (lang, locale) => {
    // The stored one is another, so the named one is seen to win.
    await speaks(lang === 'sv' ? 'de' : 'sv');
    expect(await localeFor(lang)).toBe(locale);
    await speaks(lang);
    expect(await localeFor()).toBe(locale);
  });

  it('none stored, or one without a voice here: English', async () => {
    for (const locale of [null, 'fi']) {
      await speaks(locale);
      expect(await localeFor()).toBe('en-US');
    }
  });
});

describe('what is refused, before anything is sent or counted', () => {
  afterEach(async () => {
    expect(asked, 'the provider was not asked').toEqual([]);
    expect(voiceUsed()).toEqual({});
    expect(await stored()).toBe(0);
  });

  it('voice_language: a language named without a voice here', async () => {
    const issues = await Promise.all(
      ['fi', 'xx-YY', '', '"/><x>'].map((lang) =>
        issue(speak<Refusal>(ws.members.sales, { text: 'Hello', lang })),
      ),
    );
    expect(issues).toEqual(Array(4).fill({ path: 'lang', code: 'voice_language' }));
  });

  it('voice_text_empty: only spaces, or only characters that are never sent', async () => {
    const issues = await Promise.all(
      [' ', ' \n\t\r ', '\u00a0\u3000', '\u0000', '\ud800', ' \u0007 \udfff '].map((text) =>
        issue(speak<Refusal>(ws.members.sales, { text })),
      ),
    );
    expect(issues).toEqual(Array(6).fill({ path: 'text', code: 'voice_text_empty' }));
  });

  it('no text at all: BAD_REQUEST', async () => {
    const answers = await Promise.all(
      ['', undefined, null, 5, ['Hello']].map((text) => speak<Refusal>(ws.members.sales, { text })),
    );
    expect(answers.map((r) => [r.status, r.data.code])).toEqual(
      Array(5).fill([400, 'BAD_REQUEST']),
    );
  });

  it('nobody signed in: UNAUTHENTICATED; the feature off: NOT_FOUND', async () => {
    expect((await speak(null, { text: 'Hello' })).status).toBe(401);
    await overrideFeatures(ws.tenantId, { 'assistant.voice': false });
    try {
      const res = await speak<Refusal>(ws.members.sales, { text: 'Hello' });
      expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
    } finally {
      await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
    }
  });

  it('a support session and any preview: FORBIDDEN, also for a text with nothing to say', async () => {
    const support = await supportSender(ws.members.sales, ws.tenantId);
    for (const input of [{ text: 'Hello' }, { text: ' ', lang: 'fi' }]) {
      const res = await speak<Refusal>(support, input);
      expect([res.status, res.data.code]).toEqual([403, 'FORBIDDEN']);
      const previews = [ws.members.sales, ws.members.admin].flatMap((who) =>
        ['1', 'live'].map((preview) => ({ who, headers: { 'x-config-preview': preview } })),
      );
      const seen = await Promise.all(
        previews.map(({ who, headers }) => speak<Refusal>(who, input, { headers })),
      );
      expect(seen.map((r) => [r.status, r.data.code])).toEqual(Array(4).fill([403, 'FORBIDDEN']));
    }
    expect(await stored(ws.members.admin)).toBe(0);
  });
});

describe('one allowance for what is heard and spoken', () => {
  it("a person's day: together they pass the limit, whichever comes last", async () => {
    await setLimits(ws.tenantId, { [DAY_LIMIT]: 10 });
    const m = ws.members.sales;
    expect((await listen(m, 6)).status).toBe(200);
    // Either alone would fit into the day.
    const refused = { path: 'voice', code: 'voice_day' };
    expect(await issue(speak<Refusal>(m, { text: lasting(5) }))).toEqual(refused);
    expect(await stored()).toBe(6);
    expect((await speak(m, { text: lasting(3) })).status).toBe(200);
    expect(await issue(listen<Refusal>(m, 2))).toEqual(refused);
    expect(await stored()).toBe(9);
    expect((await speak(m, { text: 'Bye' })).status).toBe(200);
    expect(await issue(speak<Refusal>(m, { text: 'Bye' }))).toEqual(refused);
    expect(await stored()).toBe(10);
    expect([asked.length, listened]).toEqual([2, 1]);
    expect(voiceUsed()).toEqual({
      voice_requests: 3,
      voice_in_seconds: 6,
      voice_out_characters: 48,
      voice_seconds: 10,
    });
    // Another person has a day of their own.
    expect((await speak(ws.members.viewer, { text: lasting(10) })).status).toBe(200);
  });

  it('holds when many calls come at once', async () => {
    await setLimits(ws.tenantId, { [DAY_LIMIT]: 6 });
    const m = ws.members.sales;
    const one = app();
    const sent = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        i % 2
          ? listen<unknown>(m, 2, { app: one })
          : speak<unknown>(m, { text: lasting(2) }, { app: one }),
      ),
    );
    expect(sent.map((r) => r.status).sort()).toEqual([200, 200, 200, 422, 422, 422, 422, 422]);
    expect(await stored()).toBe(6);
    expect(asked.length + listened).toBe(3);
  });

  describe("the workspace's month", () => {
    afterEach(() => {
      setMonthSeconds(null);
    });

    it('enforce: refused when these seconds pass it, before the day is counted', async () => {
      await setLimits(ws.tenantId, { [MONTH]: 100, 'limits.enforce': 1 });
      setMonthSeconds(95);
      const one = app();
      const over = await speak<Refusal>(ws.members.sales, { text: lasting(6) }, { app: one });
      expect([over.status, over.data.code]).toEqual([402, 'QUOTA_EXCEEDED']);
      expect(over.data.data).toEqual({ key: MONTH, used: 95, limit: 100 });
      expect(asked).toEqual([]);
      expect(await stored()).toBe(0);
      expect(voiceUsed()).toEqual({});
      // Three spoken and two heard fill it exactly; then both ways are refused.
      expect((await speak(ws.members.sales, { text: lasting(3) }, { app: one })).status).toBe(200);
      expect((await listen(ws.members.sales, 2, { app: one })).status).toBe(200);
      expect((await speak(ws.members.sales, { text: 'Bye' }, { app: one })).status).toBe(402);
      expect((await listen(ws.members.sales, 1, { app: one })).status).toBe(402);
      expect([asked.length, listened]).toEqual([1, 1]);
    });

    it('observe: only counted', async () => {
      await setLimits(ws.tenantId, { [MONTH]: 100, 'limits.enforce': 0 });
      setMonthSeconds(99);
      vi.spyOn(console, 'log').mockImplementation(() => {});
      expect((await speak(ws.members.sales, { text: lasting(4) })).status).toBe(200);
      expect(voiceUsed()).toEqual({
        [`over.${MONTH}`]: 1,
        voice_requests: 1,
        voice_out_characters: 60,
        voice_seconds: 4,
      });
    });
  });
});

describe('a provider that does not answer', () => {
  it.each(['config', 'provider'] as const)(
    '%s: AI_UNAVAILABLE with that reason',
    async (reason) => {
      says = () => Promise.reject(new SpeechUnavailableError(reason, 500));
      const res = await speak<Refusal>(ws.members.sales, { text: lasting(3) });
      expect([res.status, res.data.code]).toEqual([503, 'AI_UNAVAILABLE']);
      expect(res.data.data).toEqual({ reason });
      // The seconds are not given back; the call is counted, its characters are not.
      expect(await stored()).toBe(3);
      expect(voiceUsed()).toEqual({ voice_requests: 1 });
    },
  );

  it('language: voice_language', async () => {
    says = () => Promise.reject(new SpeechUnavailableError('language'));
    const sent = issue(speak<Refusal>(ws.members.sales, { text: 'Hello' }));
    expect(await sent).toEqual({ path: 'lang', code: 'voice_language' });
  });

  it('a request the person cancelled ends the provider call; its seconds stay counted', async () => {
    const cancel = new AbortController();
    let ended = false;
    says = ({ signal }) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          ended = true;
          reject(new SpeechUnavailableError('provider', 'aborted'));
        });
        cancel.abort();
      });
    const res = await speak<Refusal>(
      ws.members.sales,
      { text: lasting(3) },
      { signal: cancel.signal },
    );
    expect(ended).toBe(true);
    expect(res.data.data).toEqual({ reason: 'provider' });
    expect(await stored()).toBe(3);
    expect(voiceUsed()).toEqual({ voice_requests: 1 });
  });

  it('hosted without a key: AI_UNAVAILABLE with config, and the rest of the app answers', async () => {
    vi.restoreAllMocks();
    vi.stubEnv('AZURE_SPEECH_KEY', '');
    vi.stubEnv('AZURE_SPEECH_REGION', '');
    vi.stubEnv('VERCEL', '1');
    const one = app();
    const res = await speak<Refusal>(ws.members.sales, { text: 'Hello' }, { app: one });
    expect([res.status, res.data.code]).toEqual([503, 'AI_UNAVAILABLE']);
    expect(res.data.data).toEqual({ reason: 'config' });
    const client = one.as(ws.members.sales.session, ws.host);
    expect((await client.call('me.get')).status).toBe(200);
  });
});
