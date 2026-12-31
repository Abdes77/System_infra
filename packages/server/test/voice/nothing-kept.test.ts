// Nothing of a sound or its text is kept (TAS3S03b, Q46.76), nor of a text to speak (TAS3S04). A
// marker is planted in the sound (which travels as base64), one in the text the provider hears, one
// in the text it is to speak, one in what a failing provider says and throws, and the provider's key
// is one too. The calls go through the app and the real adapter; only
// `fetch` is a stand-in. Then every form of every marker is looked for in the error answers, the
// console, stdout and stderr, the reports of errors, every row of the workspace and every table of
// every other schema. Each sink first shows that it is live: a canary, plain and inside the base64
// body of a request, is written to it and found by the same search.
import { inspect } from 'node:util';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type QuotaUsageCache, quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import { envelopeOf } from '../../src/middleware/report.ts';
import { testApp } from '../../src/testing.ts';
import { sql } from '../auth/support.ts';
import { captureOutput, otherSchemas, tenantRows } from '../connectors/leak-support.ts';
import { formsOf, foundIn, type Needle, rootsOf } from '../connectors/needles.ts';
import { setLimits } from '../email/tenant-support.ts';
import { changeOf } from '../notifications/plain.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { base64, wav } from './support.ts';

const FAKE_DSN = 'https://tas3public@sentry.example.test/4242';
/** The part every marker shares, and the one of the canary. */
const run = newId().replaceAll('-', '').slice(-12);
const canaryRun = newId().replaceAll('-', '').slice(-12);

const MARKERS = {
  sound: `tas3-sound-${run}/+=&?`,
  heard: `tas3-heard-${run}/+=&?`,
  spoken: `tas3-spoken-${run}/+=&?`,
  failure: `tas3-failure-${run}/+=&?`,
  key: `tas3-key-${run}/+=&?`,
};
const CANARY = `tas3-canary-${canaryRun}/+=&?`;

/** Every form of a value, and the value without its special characters (a cut or escaped copy). */
const needlesOf = (name: string, value: string): Needle[] => [
  ...formsOf(name, value),
  ...formsOf(`${name} (core)`, value.replace(/[/+=&?]+$/, '')),
];
const NEEDLES = Object.entries(MARKERS).flatMap(([name, value]) => needlesOf(name, value));
const CANARY_NEEDLES = needlesOf('canary', CANARY);
const leaks = (text: string) => foundIn(text, NEEDLES);

/** A WAV of `seconds` that says `value` in its samples, at each of the three positions of base64. */
function soundWith(value: string, seconds = 2): Uint8Array {
  const sound = wav(seconds);
  for (const at of [3000, 6001, 9002]) sound.set(new TextEncoder().encode(value), at);
  return sound;
}
const bodyOf = (sound: Uint8Array, more: object = {}) =>
  JSON.stringify({ json: { audio: base64(sound), contentType: 'audio/wav', ...more } });
const SOUND = soundWith(MARKERS.sound);
const speakBody = (text: unknown, more: object = {}) => JSON.stringify({ json: { text, ...more } });
const SPOKEN = speakBody(`Say ${MARKERS.spoken} now.`);
/** What a sink would hold that kept a whole request: the marker only inside base64. */
const CANARY_BODY = bodyOf(soundWith(CANARY));

/** Begins as an MP3 frame. */
const MP3 = new Uint8Array([0xff, 0xf3, 0x64, 0xc4, 0x00, 0x80, 0xfe, 0xff]);

const consoleLines: string[] = [];
const streamWrites: string[] = [];
/** What the reporter would send. */
const envelopes: string[] = [];
/** The errors it was handed, whole: with their causes and data, and before anything is scrubbed. */
const reported: string[] = [];
const errorAnswers: string[] = [];
/** What the provider was sent: the sound, or the request to speak. */
const sent: { url: string; key: string | null; body: string }[] = [];
let provider: () => Response | Promise<Response>;

let ws: Workspace;
let app: ReturnType<typeof testApp>;
let was: QuotaUsageCache;

const heard = (text: string, durationMilliseconds = 2000) =>
  Response.json({
    durationMilliseconds,
    combinedPhrases: [{ text }],
    phrases: [{ text, locale: 'en-US' }],
  });

interface Sent {
  status: number;
  text: string;
  code: string | undefined;
}
async function call(
  body: string,
  signal?: AbortSignal,
  name: 'transcribe' | 'speak' = 'transcribe',
): Promise<Sent> {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/voice/${name}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        'content-type': 'application/json',
        cookie: ws.members.sales.session.cookie,
      },
      body,
      ...(signal ? { signal } : {}),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  if (res.status !== 200) errorAnswers.push(`${headers}\n${text}`);
  return {
    status: res.status,
    text,
    code: (JSON.parse(text) as { json: { code?: string } }).json.code,
  };
}

const speak = (body: string, signal?: AbortSignal) => call(body, signal, 'speak');

beforeAll(async () => {
  captureOutput({ canary: 'tas3-canary', consoleLines, streamWrites });
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  await setLimits(ws.tenantId, { 'voice.seconds_month': 1_000_000, 'limits.enforce': 1 });
  was = setQuotaUsage(quotaUsageCache({ read: async () => [] }));
  vi.stubEnv('AZURE_SPEECH_KEY', MARKERS.key);
  vi.stubEnv('AZURE_SPEECH_REGION', 'swedencentral');
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const body = init?.body;
    const file = body instanceof FormData ? (body.get('audio') as File) : null;
    sent.push({
      url,
      key: new Headers(init?.headers).get('Ocp-Apim-Subscription-Key'),
      body: file ? Buffer.from(await file.arrayBuffer()).toString('latin1') : String(body),
    });
    return provider();
  });
  app = testApp({
    reportError: (error, info) => {
      envelopes.push(envelopeOf(error, info.requestId, FAKE_DSN));
      reported.push(inspect(error, { depth: 8, maxStringLength: null, showHidden: true }));
    },
  });
}, 120_000);

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setQuotaUsage(was);
});

describe('nothing of a sound or a text is kept', () => {
  it('a sound is heard: the markers were in flight, and the text is in this answer only', async () => {
    const body = bodyOf(SOUND);
    // The body holds the sound's marker in base64 alone, at each of the three positions.
    expect(body).not.toContain(MARKERS.sound);
    for (const position of [0, 1, 2]) {
      expect(leaks(body)).toContain(`sound (inside base64, position ${position})`);
    }
    provider = () => heard(MARKERS.heard);
    const res = await call(body);
    expect(res.status).toBe(200);
    expect(res.text).toContain(MARKERS.heard);
    expect(leaks(res.text).filter((label) => !label.startsWith('heard'))).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toContain('swedencentral.api.cognitive.microsoft.com');
    expect(sent[0]?.key).toBe(MARKERS.key);
    expect(sent[0]?.body).toContain(MARKERS.sound);
  });

  it('a text is spoken: the marker was in flight, and the answer holds the sound only', async () => {
    expect(leaks(SPOKEN)).toContain('spoken (plain)');
    sent.length = 0;
    provider = () => new Response(MP3);
    const res = await speak(SPOKEN);
    expect(res.status).toBe(200);
    expect(JSON.parse(res.text)).toEqual({
      json: { audio: base64(MP3), contentType: 'audio/mpeg' },
    });
    expect(leaks(res.text)).toEqual([]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url).toContain('swedencentral.tts.speech.microsoft.com');
    expect(sent[0]?.key).toBe(MARKERS.key);
    expect(sent[0]?.body).toContain(`Say ${MARKERS.spoken.replace('&', '&amp;')} now.`);
  });

  it('a provider that fails in every way: its words are in no answer', async () => {
    // It says back what it was sent.
    const words = `${MARKERS.failure} ${MARKERS.key} ${base64(SOUND)} ${SPOKEN}`;
    const failures: [string, () => Response | Promise<Response>][] = [
      ['a refusal', () => new Response(words, { status: 400 })],
      ['a failure', () => new Response(words, { status: 500, statusText: MARKERS.failure })],
      ['no JSON', () => new Response(words)],
      ['another JSON', () => Response.json({ [MARKERS.failure]: words })],
      ['a thrown error', () => Promise.reject(new Error(words, { cause: words }))],
    ];
    for (const [what, answer] of failures) {
      sent.length = 0;
      provider = answer;
      for (const res of await Promise.all([call(bodyOf(SOUND)), speak(SPOKEN)])) {
        expect([res.status, res.code], what).toEqual([503, 'AI_UNAVAILABLE']);
      }
      for (const host of ['.api.cognitive.', '.tts.speech.']) {
        expect(sent.filter((s) => s.url.includes(host)).length, what).toBeGreaterThan(0);
      }
    }
    // Cancelled while the provider works.
    const cancelled = async (send: typeof speak, body: string, answer: () => Response) => {
      const cancel = new AbortController();
      provider = () => {
        cancel.abort(new Error(words));
        return answer();
      };
      expect((await send(body, cancel.signal)).status).toBe(503);
    };
    await cancelled(call, bodyOf(SOUND), () => heard(MARKERS.heard));
    await cancelled(speak, SPOKEN, () => new Response(MP3));
  });

  it('a text that is not given out, and input that is refused', async () => {
    provider = () => heard(MARKERS.heard, 130_000);
    expect((await call(bodyOf(SOUND))).code).toBe('VALIDATION');
    sent.length = 0;
    const { sound } = MARKERS;
    const good = bodyOf(SOUND);
    const refused: [string, string, string][] = [
      [
        'no sound',
        JSON.stringify({
          json: { audio: base64(new TextEncoder().encode(sound)), contentType: sound },
        }),
        'VALIDATION',
      ],
      ['no base64', JSON.stringify({ json: { audio: sound, contentType: '' } }), 'VALIDATION'],
      ['too long', bodyOf(soundWith(sound, 122)), 'VALIDATION'],
      ['a language that is none', bodyOf(SOUND, { lang: sound.slice(0, 35) }), 'VALIDATION'],
      [
        'a wrong type',
        JSON.stringify({ json: { audio: [sound], contentType: { [sound]: sound } } }),
        'BAD_REQUEST',
      ],
      ['a type too long', bodyOf(SOUND, { contentType: sound.repeat(20) }), 'BAD_REQUEST'],
      ['a language too long', bodyOf(SOUND, { lang: base64(SOUND) }), 'BAD_REQUEST'],
      ['a body cut off in the sound', good.slice(0, 5000), 'BAD_REQUEST'],
      ['a body broken in the marker', good.replace(/(.{4100})/, `$1"${sound}`), 'BAD_REQUEST'],
    ];
    const codes = await Promise.all(
      refused.map(async ([what, body]) => [what, (await call(body)).code]),
    );
    expect(codes).toEqual(refused.map(([what, , code]) => [what, code]));
    const { spoken } = MARKERS;
    const notSpoken: [string, string, string][] = [
      ['a language that is none', speakBody(spoken, { lang: spoken.slice(0, 35) }), 'VALIDATION'],
      ['1,501 characters', speakBody(spoken.padEnd(1501, ' x')), 'BAD_REQUEST'],
      ['a wrong type', speakBody([spoken], { [spoken]: spoken }), 'BAD_REQUEST'],
      ['a language too long', speakBody(spoken, { lang: spoken.repeat(3) }), 'BAD_REQUEST'],
      ['a body cut off in the text', SPOKEN.slice(0, -10), 'BAD_REQUEST'],
      ['a body broken after the marker', SPOKEN.replace(' now', '" now'), 'BAD_REQUEST'],
    ];
    const spokenCodes = await Promise.all(
      notSpoken.map(async ([what, body]) => [what, (await speak(body)).code]),
    );
    expect(spokenCodes).toEqual(notSpoken.map(([what, , code]) => [what, code]));
    expect(sent).toEqual([]);
  });

  it('a fault of our own in the middle of a call is reported without it', async () => {
    /** The request path reads the usage first, then the handler, which gets `message`. */
    const failsWith = async (message: string, send = () => call(bodyOf(SOUND))) => {
      let reads = 0;
      const read = async () => {
        reads += 1;
        if (reads > 1) throw new Error(message);
        return [];
      };
      setQuotaUsage(quotaUsageCache({ read, ttlMs: 0 }));
      const at = [envelopes.length, reported.length] as const;
      const res = await send();
      setQuotaUsage(quotaUsageCache({ read: async () => [] }));
      expect([res.status, reads]).toEqual([500, 2]);
      expect([envelopes.length - at[0], reported.length - at[1]]).toEqual([1, 1]);
      return { envelope: envelopes[at[0]] as string, error: reported[at[1]] as string };
    };
    await failsWith('no usage');
    await failsWith('no usage', () => speak(SPOKEN));
    // Live: a text that an error holds is in the envelope. The envelope hides long base64 by itself
    // (`scrubSecrets`), so it would not show a sound; the error as it was handed over does.
    const plain = await failsWith(CANARY);
    expect(foundIn(plain.envelope, CANARY_NEEDLES)).toContain('canary (plain)');
    expect(foundIn(plain.error, CANARY_NEEDLES)).toContain('canary (plain)');
    const body = await failsWith(CANARY_BODY);
    expect(foundIn(body.envelope, CANARY_NEEDLES)).toEqual([]);
    expect(foundIn(body.error, CANARY_NEEDLES).join()).toContain('inside base64');
  });

  it('error answers, reports and output: 0 occurrences', () => {
    expect(errorAnswers.length).toBeGreaterThanOrEqual(32);
    expect(errorAnswers.flatMap(leaks)).toEqual([]);
    // Each 503 and 500 was handed to the reporter: six failures of the provider each
    // way, four of our own.
    expect(envelopes).toHaveLength(16);
    expect(reported).toHaveLength(16);
    expect([...envelopes, ...reported].flatMap(leaks)).toEqual([]);

    // Live: each stream shows the canary, plain and as the body of a request.
    for (const text of [CANARY, CANARY_BODY]) {
      const line = `tas3-canary ${text}\n`;
      for (const write of [
        () => console.error(line),
        () => process.stdout.write(line),
        () => process.stderr.write(line),
      ]) {
        const at = [consoleLines.length, streamWrites.length] as const;
        write();
        const caught = [...consoleLines.slice(at[0]), ...streamWrites.slice(at[1])];
        expect(caught).toHaveLength(1);
        expect(foundIn(caught[0] as string, CANARY_NEEDLES).join()).toContain(
          text === CANARY ? 'canary (plain)' : 'inside base64',
        );
      }
    }
    expect([...consoleLines, ...streamWrites].flatMap(leaks)).toEqual([]);
  });

  it('every table of every schema: 0 occurrences', async () => {
    // Live: the same body, as a careless change would keep it, in a table of the workspace and in
    // one outside it.
    const kept = `tas3-canary-${canaryRun}`;
    await commitChange(ws.db, {
      ...changeOf(async () => ({})),
      audit: () => ({ body: CANARY_BODY }),
    });
    await sql(
      `insert into auth.verification (id, identifier, value, expires_at)
       values ($1, $2, $3, now() + interval '5 minutes')`,
      [newId(), kept, CANARY_BODY],
    );
    try {
      const rows = await tenantRows(ws.tenantId);
      const audit = rows.find((t) => t.table === 'audit_log')?.text ?? '';
      expect(foundIn(audit, CANARY_NEEDLES).join()).toContain('inside base64');
      expect(rows.length).toBeGreaterThan(50);
      expect(rows.flatMap((t) => leaks(t.text).map((label) => `${t.where}: ${label}`))).toEqual([]);

      const roots = rootsOf(run);
      const lost = NEEDLES.filter((n) => !roots.some((r) => n.value.toLowerCase().includes(r)));
      expect(
        lost.map((n) => n.label),
        'needles that hold no root',
      ).toEqual([]);
      const elsewhere = await otherSchemas(
        [...roots, ...rootsOf(canaryRun)],
        [ws.tenantId.toLowerCase()],
      );
      const suspects = elsewhere.flatMap((t) => t.suspects.map((text) => ({ ...t, text })));
      const held = suspects.filter((t) => t.table.endsWith(' auth.verification'));
      expect(held.map((t) => foundIn(t.text, CANARY_NEEDLES).join()).join()).toContain(
        'inside base64',
      );
      expect(suspects.flatMap((t) => leaks(t.text).map((label) => `${t.table}: ${label}`))).toEqual(
        [],
      );
      // The calls did write: the workspace's usage of speech is among the rows read.
      const usage = elsewhere.filter((t) => t.table.endsWith(' platform.usage_daily'));
      expect(usage.map((t) => t.control > 0)).toContain(true);
    } finally {
      await sql('delete from auth.verification where identifier = $1', [kept]);
    }
  }, 120_000);
});
