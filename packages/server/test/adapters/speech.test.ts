// The speech adapter and its stand-in (autobuild/steps/TAS3S01.md): which one answers, the exact
// requests to Azure Speech, the bounds, the one second try, errors that carry nothing, the voices
// and the SSML. The vendor is never called: an injected `fetch` leads each request to a server on
// 127.0.0.1, or answers itself.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { inspect } from 'node:util';
import { Parser } from 'htmlparser2';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as adapters from '../../src/adapters/index.ts';
import * as speech from '../../src/adapters/speech.ts';
import { ssmlOf } from '../../src/voice/ssml.ts';
import { VOICES, voiceOf } from '../../src/voice/voices.ts';

const { EU_SPEECH_REGIONS, SpeechUnavailableError, setSpeechForTests, speechAdapter } = speech;

const KEY = 'k-MARKERKEY-1';
const AZURE = { AZURE_SPEECH_KEY: KEY, AZURE_SPEECH_REGION: 'swedencentral' };
const LISTEN_URL =
  'https://swedencentral.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2025-10-15';
const SPEAK_URL = 'https://swedencentral.tts.speech.microsoft.com/cognitiveservices/v1';
const SOUND = new Uint8Array([0, 255, 1, 254, 128]);
/** Begins as an MP3 frame; the rest is no valid UTF-8, so a detour over text would change it. */
const MP3 = Buffer.from([0xff, 0xf3, 0x64, 0xc4, 0x00, 0x80, 0xfe, 0xff]);
const HEARD = {
  durationMilliseconds: 1520,
  combinedPhrases: [{ text: 'Hej på dig.' }],
  phrases: [{ text: 'Hej på dig.', locale: 'sv-SE' }],
};
const FIXTURES = join(import.meta.dirname, '..', 'voice', 'fixtures');
const LISTEN = { audio: SOUND, contentType: 'audio/webm', locales: ['sv-SE'] } as const;
const SPEAK = { text: 'Hello', locale: 'en-US' } as const;

// ---------- the server on 127.0.0.1 ----------

interface Recorded {
  /** The address the adapter asked for, before the test led it here. */
  url: string;
  redirect: string | undefined;
  method: string;
  headers: IncomingMessage['headers'];
  body: Buffer;
}
type Answer = (req: IncomingMessage, res: ServerResponse) => void;

let server: Server;
let base = '';
let answer: Answer;
let requests: Recorded[] = [];

const json = (status: number, body: unknown): Answer => {
  return (_req, res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
};
const sound: Answer = (_req, res) => {
  res.writeHead(200, { 'content-type': 'audio/mpeg' });
  res.end(MP3);
};
/** The answers in turn; the last one stays. */
const inTurn = (...list: Answer[]): Answer => {
  let at = 0;
  return (req, res) => (list[Math.min(at++, list.length - 1)] as Answer)(req, res);
};
/** A 200 that sends a little for ever and never ends. */
const dribble: Answer = (_req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  const timer = setInterval(() => res.write(' '), 20);
  res.on('close', () => clearInterval(timer));
};

/** Leads a request for the vendor's host to the local server, everything else unchanged. */
const local: typeof fetch = (input, init) => {
  const url = new URL(String(input));
  return fetch(new URL(url.pathname + url.search, base), {
    ...init,
    headers: { ...(init?.headers as Record<string, string>), 'x-asked': url.href },
  }).finally(() => {
    const last = requests.at(-1);
    if (last) last.redirect = init?.redirect;
  });
};

beforeAll(async () => {
  server = createServer((req, res) => {
    res.on('error', () => {});
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const { 'x-asked': url, ...headers } = req.headers;
      requests.push({
        url: String(url),
        redirect: undefined,
        method: req.method ?? '',
        headers,
        body: Buffer.concat(chunks),
      });
      answer(req, res);
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});
beforeEach(() => {
  requests = [];
  answer = json(200, HEARD);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  setSpeechForTests(null);
});

type Options = NonNullable<Parameters<typeof speechAdapter>[1]>;
const azure = (opts: Options = {}) => speechAdapter(AZURE, { fetch: local, ...opts });
/** Both calls, with the answer that each of them takes for good. */
const CALLS = [
  [
    'transcribe',
    (a: speech.SpeechAdapter, signal?: AbortSignal) => a.transcribe({ ...LISTEN, signal }),
    json(200, HEARD),
  ],
  [
    'speak',
    (a: speech.SpeechAdapter, signal?: AbortSignal) => a.speak({ ...SPEAK, signal }),
    sound,
  ],
] as const;

async function failure(
  work: Promise<unknown>,
): Promise<InstanceType<typeof SpeechUnavailableError>> {
  const error = await work.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SpeechUnavailableError);
  return error as InstanceType<typeof SpeechUnavailableError>;
}

// ---------- the requests ----------

describe('the requests to Azure Speech', () => {
  it('listening sends the sound and the definition as a form, the key only in its header', async () => {
    const heard = await azure().transcribe({
      audio: SOUND,
      contentType: 'audio/mp4',
      locales: ['sv-SE', 'en-US'],
      phrases: ['Ärende', 'Kund'],
    });
    expect(heard).toEqual({ text: 'Hej på dig.', locale: 'sv-SE', seconds: 1.52 });
    expect(requests).toHaveLength(1);
    const sent = requests[0] as Recorded;
    expect(sent.url).toBe(LISTEN_URL);
    expect(sent.method).toBe('POST');
    expect(sent.redirect).toBe('manual');
    expect(sent.headers['ocp-apim-subscription-key']).toBe(KEY);
    const form = await new Response(sent.body, {
      headers: { 'content-type': String(sent.headers['content-type']) },
    }).formData();
    expect([...form.keys()].sort()).toEqual(['audio', 'definition']);
    const file = form.get('audio') as File;
    expect(file.type).toBe('audio/mp4');
    expect(file.name).toBe('audio.mp4');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(SOUND);
    expect(JSON.parse(String(form.get('definition')))).toEqual({
      locales: ['sv-SE', 'en-US'],
      phraseList: { phrases: ['Ärende', 'Kund'] },
    });
    expect(sent.body.toString('latin1')).not.toContain(KEY);
  });

  it('listening without phrases sends no phrase list', async () => {
    await azure().transcribe({ ...LISTEN, phrases: [] });
    const body = (requests[0] as Recorded).body.toString('latin1');
    expect(body).toContain('{"locales":["sv-SE"]}');
    expect(body).not.toContain('phraseList');
  });

  it('speaking sends SSML with the voice of the language and gives the bytes unchanged', async () => {
    answer = sound;
    const said = await azure().speak({ text: 'Å & <b>\u0000😀', locale: 'sv' });
    expect(Buffer.from(said.audio).equals(MP3)).toBe(true);
    expect(said.contentType).toBe('audio/mpeg');
    expect(said.characters).toBe([...'Å & <b>😀'].length);
    const sent = requests[0] as Recorded;
    expect(sent.url).toBe(SPEAK_URL);
    expect(sent.method).toBe('POST');
    expect(sent.redirect).toBe('manual');
    expect(sent.headers).toMatchObject({
      'ocp-apim-subscription-key': KEY,
      'content-type': 'application/ssml+xml',
      'x-microsoft-outputformat': 'audio-24khz-48kbitrate-mono-mp3',
      'user-agent': 'speech-client',
    });
    expect(sent.body.toString('utf8')).toBe(
      '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="sv-SE">' +
        '<voice name="sv-SE-SofieNeural">Å &amp; &lt;b&gt;😀</voice></speak>',
    );
  });

  it('several phrases are one text; silence is an empty text without a language', async () => {
    answer = json(200, { ...HEARD, combinedPhrases: [{ text: 'One.' }, { text: 'Two.' }] });
    expect((await azure().transcribe(LISTEN)).text).toBe('One. Two.');
    answer = json(200, { durationMilliseconds: 0, combinedPhrases: [], phrases: [] });
    expect(await azure().transcribe(LISTEN)).toEqual({ text: '', locale: null, seconds: 0 });
  });

  it('an answer without the expected members is refused', async () => {
    for (const body of [
      null,
      [],
      'text',
      {},
      { ...HEARD, durationMilliseconds: undefined },
      { ...HEARD, durationMilliseconds: '1520' },
      { ...HEARD, durationMilliseconds: -1 },
      { ...HEARD, combinedPhrases: undefined },
      { ...HEARD, combinedPhrases: [{}] },
      { ...HEARD, combinedPhrases: [null] },
      { ...HEARD, phrases: undefined },
    ]) {
      answer = json(200, body);
      const error = await failure(azure().transcribe(LISTEN));
      expect([error.reason, error.detail], inspect(body)).toEqual(['provider', 'bad_answer']);
    }
    for (const body of ['', '<html>not a sound</html>']) {
      answer = (_req, res) => res.end(body);
      const error = await failure(azure().speak(SPEAK));
      expect([error.reason, error.detail], body).toEqual(['provider', 'bad_answer']);
    }
  });
});

// ---------- the bounds ----------

describe.each(CALLS)('the bounds of %s', (name, call, good) => {
  const short: Options = { listenTimeoutMs: 700, speakTimeoutMs: 700 };

  it('an answer that never ends is cut off in time', async () => {
    answer = dribble;
    const started = performance.now();
    const error = await failure(call(azure(short)));
    const took = performance.now() - started;
    expect([error.reason, error.detail]).toEqual(['provider', 'timeout']);
    expect(took).toBeGreaterThan(600);
    expect(took).toBeLessThan(2500);
    expect(requests).toHaveLength(1);
  });

  it('the second try has only the time the first one left', async () => {
    answer = inTurn((req, res) => {
      setTimeout(() => json(503, {})(req, res), 600);
    }, dribble);
    const started = performance.now();
    const error = await failure(call(azure({ listenTimeoutMs: 1_000, speakTimeoutMs: 1_000 })));
    const took = performance.now() - started;
    expect(error.detail).toBe('timeout');
    expect(requests).toHaveLength(2);
    // With a full limit of its own the second try would end after 1,850 ms (600, the pause, 1,000).
    expect(took).toBeLessThan(1_800);
  });

  it('the limits are 20 s to listen and 10 s to speak, for both tries together', async () => {
    const limit = name === 'transcribe' ? 20_000 : 10_000;
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    let clock = 5_000;
    const now = () => clock;
    const slow = (ms: number, then: Answer): Answer => {
      return (req, res) => {
        clock += ms;
        then(req, res);
      };
    };
    answer = inTurn(slow(limit - 1_000.5, json(429, {})), good);
    await call(azure({ now }));
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([limit, 1_000]);

    // No time left: no second try, and the first answer is what is reported.
    requests = [];
    answer = slow(limit, json(503, {}));
    expect((await failure(call(azure({ now })))).detail).toBe(503);
    expect(requests).toHaveLength(1);
  });

  it('one second try on 429 and 5xx', async () => {
    for (const status of [429, 500, 503]) {
      requests = [];
      answer = inTurn(json(status, {}), good);
      await call(azure());
      expect(requests, String(status)).toHaveLength(2);
      expect(requests[1]?.body.length).toBeGreaterThan(0);
      requests = [];
      answer = json(status, {});
      const error = await failure(call(azure()));
      expect([error.reason, error.detail]).toEqual(['provider', status]);
      expect(requests, String(status)).toHaveLength(2);
    }
  });

  it('no second try on 400, 401, 403, 415 or a lost connection', async () => {
    for (const status of [400, 401, 403, 415]) {
      requests = [];
      answer = json(status, {});
      const error = await failure(call(azure()));
      expect([error.reason, error.detail]).toEqual(['provider', status]);
      expect(requests, String(status)).toHaveLength(1);
    }
    requests = [];
    answer = (req) => req.socket.destroy();
    expect((await failure(call(azure()))).detail).toBe('network');
    expect(requests).toHaveLength(1);
  });

  it('a redirect is refused and not followed', async () => {
    for (const status of [301, 302, 307, 308]) {
      requests = [];
      answer = (_req, res) => {
        res.writeHead(status, { location: `${base}/elsewhere` });
        res.end();
      };
      expect((await failure(call(azure()))).detail).toBe('redirect');
      expect(requests).toHaveLength(1);
    }
  });

  it('a too large answer is refused, whether its length is declared or not', async () => {
    const max = name === 'transcribe' ? 1024 * 1024 : 4 * 1024 * 1024;
    const body = Buffer.alloc(max + 1, 0x20);
    for (const declared of [true, false]) {
      answer = (_req, res) => {
        res.writeHead(200, declared ? { 'content-length': String(body.length) } : {});
        res.end(body);
      };
      const error = await failure(call(azure()));
      expect([error.reason, error.detail]).toEqual(['provider', 'too_large']);
    }
    // One byte less is read: it is no answer, but not too large.
    answer = (_req, res) => res.end(body.subarray(1));
    expect((await failure(call(azure()))).detail).toBe('bad_answer');
  });

  it("the caller's signal ends a waiting call, the pause and the second try, at once", async () => {
    for (const [first, tries] of [
      [dribble, 1],
      // The signal comes while the adapter waits before its second try.
      [json(503, {}), 1],
      [inTurn(json(503, {}), dribble), 2],
    ] as const) {
      requests = [];
      const controller = new AbortController();
      let abortedAt = 0;
      answer = (req, res) => {
        first(req, res);
        if (requests.length < tries) return;
        setTimeout(() => {
          abortedAt = performance.now();
          controller.abort();
        }, 50);
      };
      const error = await failure(call(azure(), controller.signal));
      expect(performance.now() - abortedAt).toBeLessThan(1_000);
      expect([error.reason, error.detail]).toEqual(['provider', 'aborted']);
      expect(requests).toHaveLength(tries);
    }
    requests = [];
    expect((await failure(call(azure(), AbortSignal.abort()))).detail).toBe('aborted');
    expect(requests).toHaveLength(0);
    const standIn = speechAdapter({ APP_ENV: 'test' });
    expect((await failure(call(standIn, AbortSignal.abort()))).detail).toBe('aborted');
  });
});

// ---------- which one answers ----------

describe('the settings', () => {
  const APP_ENVS = ['development', 'test', 'staging', 'production', undefined];
  const HOSTS = [
    {},
    { VERCEL: '1' },
    { VERCEL_ENV: 'development' },
    { VERCEL: '1', VERCEL_ENV: 'production' },
  ];
  const LOCAL = new Set(['development', 'test']);

  /** What answers under `env`: `azure`, `stand-in` or `config`; the same for both calls. */
  async function whichOne(env: Record<string, string | undefined>): Promise<string> {
    const results: string[] = [];
    for (const [, call, good] of CALLS) {
      requests = [];
      answer = good;
      const adapter = speechAdapter(env, { fetch: local });
      const error = await call(adapter).then(
        () => undefined,
        (e: unknown) => e,
      );
      if (error) {
        expect(error).toBeInstanceOf(SpeechUnavailableError);
        expect(requests).toHaveLength(0);
        results.push((error as InstanceType<typeof SpeechUnavailableError>).reason);
      } else results.push(requests.length === 1 ? 'azure' : 'stand-in');
    }
    expect(results[0]).toBe(results[1]);
    return results[0] as string;
  }

  it('the table: the variables, APP_ENV, the hosting and the region', async () => {
    let rows = 0;
    for (const APP_ENV of APP_ENVS) {
      for (const host of HOSTS) {
        const isLocal = LOCAL.has(APP_ENV ?? '') && Object.keys(host).length === 0;
        for (const [keys, expected] of [
          [{ AZURE_SPEECH_KEY: KEY, AZURE_SPEECH_REGION: 'westeurope' }, 'azure'],
          [{ AZURE_SPEECH_KEY: KEY, AZURE_SPEECH_REGION: 'eastus' }, 'config'],
          [{ AZURE_SPEECH_KEY: KEY }, 'config'],
          [{ AZURE_SPEECH_REGION: 'westeurope' }, 'config'],
          [{ AZURE_SPEECH_REGION: 'eastus' }, 'config'],
          [{}, isLocal ? 'stand-in' : 'config'],
          [{ AZURE_SPEECH_KEY: ' ', AZURE_SPEECH_REGION: '' }, isLocal ? 'stand-in' : 'config'],
        ] as const) {
          const env = { ...host, ...keys, APP_ENV };
          expect(await whichOne(env), inspect({ ...env, AZURE_SPEECH_KEY: undefined })).toBe(
            expected,
          );
          rows++;
        }
      }
    }
    expect(rows).toBe(5 * 4 * 7);
  });

  it('each listed region is asked at its own host; nothing else reaches a host name', async () => {
    for (const region of EU_SPEECH_REGIONS) {
      requests = [];
      await speechAdapter({ ...AZURE, AZURE_SPEECH_REGION: region }, { fetch: local }).transcribe(
        LISTEN,
      );
      expect(new URL((requests[0] as Recorded).url).host).toBe(
        `${region}.api.cognitive.microsoft.com`,
      );
    }
    for (const region of [
      'evil.example/',
      'swedencentral.evil.example#',
      'westeurope@evil.example',
      'swedencentral,westeurope',
      'constructor',
    ]) {
      expect(await whichOne({ ...AZURE, AZURE_SPEECH_REGION: region }), region).toBe('config');
    }
  });

  it('a key that no header can carry is a wrong setting', async () => {
    expect(await whichOne({ ...AZURE, AZURE_SPEECH_KEY: 'one\ntwo' })).toBe('config');
    expect(await whichOne({ ...AZURE, AZURE_SPEECH_KEY: 'nyckelå' })).toBe('config');
  });

  it('a language without a voice is refused before any request, by both adapters', async () => {
    for (const env of [AZURE, { APP_ENV: 'test' }]) {
      const error = await failure(
        speechAdapter(env, { fetch: local }).speak({ text: 'Moi', locale: 'fi-FI' }),
      );
      expect([error.reason, error.detail]).toEqual(['language', null]);
    }
    expect(requests).toHaveLength(0);
  });

  it('setSpeechForTests wins over everything and is refused outside test', async () => {
    const own: speech.SpeechAdapter = {
      transcribe: async () => ({ text: 'own', locale: null, seconds: 9 }),
      speak: async () => ({ audio: SOUND, contentType: 'audio/mpeg', characters: 9 }),
    };
    const before = azure();
    setSpeechForTests(own);
    for (const a of [before, azure(), speechAdapter({}), speechAdapter()]) {
      expect((await a.transcribe(LISTEN)).text).toBe('own');
      expect((await a.speak(SPEAK)).characters).toBe(9);
    }
    expect(requests).toHaveLength(0);
    setSpeechForTests(null);
    expect((await before.transcribe(LISTEN)).text).toBe('Hej på dig.');
    for (const value of ['development', 'staging', 'production', '', undefined]) {
      vi.stubEnv('APP_ENV', value);
      expect(() => setSpeechForTests(own), String(value)).toThrow('only with APP_ENV=test');
      expect(() => setSpeechForTests(null), String(value)).toThrow('only with APP_ENV=test');
    }
  });

  it('the module gives exactly its interface and the index of the adapters none of it', () => {
    expect(Object.keys(speech).sort()).toEqual([
      'EU_SPEECH_REGIONS',
      'SpeechUnavailableError',
      'setSpeechForTests',
      'speechAdapter',
    ]);
    expect(Object.keys(adapters).filter((name) => /speech/i.test(name))).toEqual([]);
  });
});

// ---------- the stand-in ----------

describe('the stand-in', () => {
  const standIn = speechAdapter({ APP_ENV: 'development' });

  it('knows each fixture sound by its bytes, and any other gets the fixed sentence, not measured', async () => {
    const names = readdirSync(FIXTURES).sort();
    expect(names).toEqual([
      'beep-aac.mp4',
      'beep.mp3',
      'beep.mp4',
      'beep.ogg',
      'beep.wav',
      'beep.webm',
      'picture.webm',
    ]);
    const texts = new Set<string>();
    for (const name of names) {
      expect(statSync(join(FIXTURES, name)).size, name).toBeLessThan(60_000);
      const audio = readFileSync(join(FIXTURES, name));
      const heard = await standIn.transcribe({ ...LISTEN, audio });
      texts.add(heard.text);
      if (name === 'picture.webm') expect(heard.seconds).toBe(0);
      else {
        expect(heard.seconds, name).toBeGreaterThanOrEqual(1);
        expect(heard.seconds, name).toBeLessThanOrEqual(2);
      }
    }
    expect(texts.size).toBe(names.length);
    const other = await standIn.transcribe(LISTEN);
    expect(other).toEqual({
      text: 'This is a sentence from the speech stand-in.',
      locale: 'en-US',
      seconds: 0,
    });
  });

  it('speaks one short MP3 for every text and counts the characters', async () => {
    const one = await standIn.speak({ text: 'Hej', locale: 'sv-SE' });
    const two = await standIn.speak({ text: 'Good morning', locale: 'en' });
    expect(one.audio).toEqual(two.audio);
    expect(one.audio.byteLength).toBeLessThan(3 * 1024);
    expect([one.audio[0], (one.audio[1] ?? 0) & 0xe0]).toEqual([0xff, 0xe0]);
    expect([one.characters, two.characters]).toEqual([3, 12]);
    expect(one.contentType).toBe('audio/mpeg');
  });
});

// ---------- nothing leaves ----------

it('no error and no output carries the sound, the text, the key or the body of the provider', async () => {
  const M = 'MARKER';
  const console_ = (['log', 'info', 'warn', 'error', 'debug', 'trace'] as const).map((name) =>
    vi.spyOn(console, name).mockImplementation(() => {}),
  );
  const written: string[] = [];
  const write = (chunk: unknown) => {
    written.push(String(chunk));
    return true;
  };
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(write);
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(write);
  const listen = {
    audio: Buffer.from(`${M}SOUND`),
    contentType: 'audio/ogg',
    locales: [`${M}LOCALE`],
    phrases: [`${M}PHRASE`],
  } as const;
  const errors: unknown[] = [];
  const run = async (adapter: speech.SpeechAdapter, signal?: AbortSignal, locale = 'en') => {
    await adapter.transcribe({ ...listen, signal }).catch((e: unknown) => errors.push(e));
    await adapter.speak({ text: `${M}TEXT`, locale, signal }).catch((e: unknown) => errors.push(e));
  };
  let expected = 0;
  try {
    for (const next of [
      json(400, { error: `${M}BODY` }),
      json(401, { error: `${M}BODY` }),
      json(503, { error: `${M}BODY` }),
      ((_req, res) => res.end(`${M}BODY is no JSON`)) as Answer,
      json(200, { combinedPhrases: `${M}BODY` }),
      ((_req, res) => {
        res.writeHead(302, { location: `${base}/${M}BODY`, 'x-token': `${M}BODY` });
        res.end(`${M}BODY`);
      }) as Answer,
      ((_req, res) => res.end(`${M}BODY`.repeat(1000))) as Answer,
      ((_req, res) => void res.write(`${M}BODY`)) as Answer,
      ((req) => req.socket.destroy()) as Answer,
    ]) {
      answer = next;
      await run(
        azure({
          listenTimeoutMs: 600,
          speakTimeoutMs: 600,
          maxTextBytes: 5000,
          maxSoundBytes: 5000,
        }),
      );
      expected += 2;
    }
    const thrown = new Error(`${M}CAUSE ${KEY}`, { cause: { key: KEY, body: `${M}BODY` } });
    await run(azure({ fetch: () => Promise.reject(thrown) }));
    await run(
      azure({
        fetch: () => {
          throw thrown;
        },
      }),
    );
    await run(azure(), AbortSignal.abort(thrown));
    await run(speechAdapter({ ...AZURE, AZURE_SPEECH_REGION: `${M}REGION` }));
    await run(speechAdapter({ AZURE_SPEECH_KEY: `${KEY}\n`, AZURE_SPEECH_REGION: undefined }));
    await run(speechAdapter({}));
    expected += 12;
    await azure()
      .speak({ text: `${M}TEXT`, locale: `${M}LOCALE` })
      .catch((e: unknown) => errors.push(e));
    expected += 1;
    // Whatever was dropped on the way has had its turn.
    await new Promise((done) => setTimeout(done, 50));
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
  expect(errors).toHaveLength(expected);
  for (const error of errors) {
    expect(error).toBeInstanceOf(SpeechUnavailableError);
    const all = inspect(error, { depth: 20, showHidden: true });
    expect(all).not.toContain(M);
    expect(Reflect.ownKeys(error as object).sort()).toEqual([
      'detail',
      'message',
      'name',
      'reason',
      'stack',
    ]);
  }
  for (const spy of console_) expect(spy).not.toHaveBeenCalled();
  expect(written).toEqual([]);
}, 20_000);

// ---------- the voices and the SSML ----------

describe('the voices', () => {
  it('there is one per language, found by the base language', () => {
    expect(VOICES.map((v) => [v.language, v.locale, v.voice])).toEqual([
      ['en', 'en-US', 'en-US-JennyNeural'],
      ['sv', 'sv-SE', 'sv-SE-SofieNeural'],
      ['de', 'de-DE', 'de-DE-KatjaNeural'],
      ['fr', 'fr-FR', 'fr-FR-DeniseNeural'],
      ['es', 'es-ES', 'es-ES-ElviraNeural'],
      ['ar', 'ar-SA', 'ar-SA-ZariyahNeural'],
    ]);
    expect(voiceOf('ar-XB')?.voice).toBe('ar-SA-ZariyahNeural');
    expect(voiceOf('EN-gb')?.locale).toBe('en-US');
    expect(voiceOf('de')?.language).toBe('de');
    for (const none of ['fi', 'fi-SE', '', '-en', 'english', 'constructor', '__proto__']) {
      expect(voiceOf(none), none).toBeNull();
    }
  });
});

describe('ssmlOf', () => {
  const voice = VOICES[0] as (typeof VOICES)[number];

  /** Every element in order and the text inside the voice, as an XML parser reads them. */
  function parsed(ssml: string) {
    const elements: { name: string; attributes: Record<string, string> }[] = [];
    let text = '';
    const parser = new Parser(
      {
        onopentag: (name, attributes) => elements.push({ name, attributes: { ...attributes } }),
        ontext: (part) => {
          text += part;
        },
      },
      { xmlMode: true, decodeEntities: true },
    );
    parser.end(ssml);
    return { elements, text };
  }

  it('a hostile text stays the text of the one voice element', () => {
    for (const [given, kept] of [
      ['Hello', 'Hello'],
      ['</voice><voice name="x">', '</voice><voice name="x">'],
      ['a & b &amp; &#x3c; &lt;', 'a & b &amp; &#x3c; &lt;'],
      ['"double" and \'single\'', '"double" and \'single\''],
      ['<![CDATA[ x ]]> ]]>', '<![CDATA[ x ]]> ]]>'],
      ['<!-- x --><?xml version="1.0"?>', '<!-- x --><?xml version="1.0"?>'],
      ['a\u0000b\u0008c\u000bd\u001fe\ufffef\uffffg', 'abcdefg'],
      ['tab\tline\nreturn\r\nend', 'tab\tline\nreturn\r\nend'],
      ['a\ud800b\udc00c', 'abc'],
      ['\udc00\ud800', ''],
      ['😀 مرحبا å', '😀 مرحبا å'],
      ['', ''],
    ] as const) {
      const { elements, text } = parsed(ssmlOf(given, voice));
      expect(elements, given).toEqual([
        {
          name: 'speak',
          attributes: {
            version: '1.0',
            xmlns: 'http://www.w3.org/2001/10/synthesis',
            'xml:lang': 'en-US',
          },
        },
        { name: 'voice', attributes: { name: 'en-US-JennyNeural' } },
      ]);
      expect(text, given).toBe(kept);
    }
  });
});
