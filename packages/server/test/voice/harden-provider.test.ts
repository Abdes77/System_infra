// The provider as an enemy (TAS3S08): a server on 127.0.0.1 answers in its place with a redirect to
// the cloud's own address, slowly, with wrong JSON, a megabyte of text or a page instead of a sound.
// The calls go through the app and the real adapter. What a person gets is `AI_UNAVAILABLE`, the
// counters are right, and neither the key nor a word of the provider is in an answer or an error.
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SpeechUnavailableError, speechAdapter } from '../../src/adapters/speech.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { forgetSeconds, type Refusal, sendVoice, storedSeconds } from './calls.ts';
import { base64, wav } from './support.ts';

const KEY = 'tas3-key-of-the-provider';
const WORDS = 'tas3-words-of-the-provider';
const AZURE = { AZURE_SPEECH_KEY: KEY, AZURE_SPEECH_REGION: 'swedencentral' };
const LISTEN = { audio: base64(wav(2)), contentType: 'audio/wav', lang: 'en' };
const SPEAK = { text: 'Hello there.', lang: 'en' };

let server: Server;
let base: string;
/** Paths asked of the server, and the hosts the adapter wanted to reach. */
const asked: string[] = [];
const hosts: string[] = [];
let answer: (res: ServerResponse) => void;

let ws: Workspace;
let app: ReturnType<typeof testApp>;
const reported: unknown[] = [];
const lines: string[] = [];

/** Sends what is meant for Azure to the server here, with everything the adapter set. */
const toServer = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  hosts.push(url.host);
  return realFetch(`${base}${url.pathname}`, init);
};
const realFetch = globalThis.fetch;

beforeAll(async () => {
  server = createServer((req, res) => {
    res.on('error', () => {});
    asked.push(String(req.url));
    req.resume();
    req.on('end', () => answer(res));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.voice': true });
  for (const [name, value] of Object.entries(AZURE)) vi.stubEnv(name, value);
  vi.stubGlobal('fetch', toServer);
  for (const method of ['log', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      lines.push(inspect(args, { depth: 10 }));
    });
  }
  app = testApp({ reportError: (error) => reported.push(error) });
}, 120_000);
beforeEach(() => {
  asked.length = 0;
  hosts.length = 0;
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

const listen = () => sendVoice<Refusal>('transcribe', ws, ws.members.sales, LISTEN, { app });
const speak = () => sendVoice<Refusal>('speak', ws, ws.members.sales, SPEAK, { app });
const unavailable = {
  status: 503,
  data: expect.objectContaining({ code: 'AI_UNAVAILABLE', data: { reason: 'provider' } }),
};
const body =
  (status: number, type: string, content: string | Uint8Array) => (res: ServerResponse) =>
    void res.writeHead(status, { 'content-type': type }).end(content);
const json = (value: unknown) => body(200, 'application/json', JSON.stringify(value));
/** A right answer that says `text`. */
const said = (text: string, more: object = {}) => ({
  durationMilliseconds: 1500,
  combinedPhrases: [{ text }],
  phrases: [{ text, locale: 'en-US' }],
  ...more,
});

/** Nothing of the provider or of the key in what a person, a log or a report gets. */
function nothingSaid(...answers: unknown[]): void {
  const all = [...answers, ...reported, ...lines]
    .map((x) => inspect(x, { depth: 10, showHidden: true, maxStringLength: null }))
    .join('\n');
  expect(all).not.toContain(KEY);
  expect(all).not.toContain(WORDS);
  expect(all).not.toContain('169.254');
}

describe('its answers', () => {
  it('a redirect, to the cloud’s own address too, is followed by neither way', async () => {
    for (const to of [
      'http://169.254.169.254/latest/meta-data/',
      `${base}/${WORDS}`,
      '//evil.example/',
    ]) {
      for (const status of [301, 307, 308]) {
        answer = (res) => void res.writeHead(status, { location: to }).end(WORDS);
        const answers = await Promise.all([listen(), speak()]);
        expect(answers).toEqual([unavailable, unavailable]);
        nothingSaid(answers);
      }
    }
    // Each call asked once, at its own path, and no other place was asked.
    expect(asked).toHaveLength(18);
    expect(asked.join()).not.toContain(WORDS);
    expect(new Set(hosts)).toEqual(
      new Set([
        'swedencentral.api.cognitive.microsoft.com',
        'swedencentral.tts.speech.microsoft.com',
      ]),
    );
  });

  it('wrong JSON', async () => {
    const wrong: [string, (res: ServerResponse) => void][] = [
      ['a page', body(200, 'text/html', `<html>${WORDS}</html>`)],
      ['nothing', body(200, 'application/json', '')],
      ['cut off', body(200, 'application/json', JSON.stringify(said(WORDS)).slice(0, -5))],
      ['null', json(null)],
      ['a list', json([said(WORDS)])],
      [
        'a text that is an object',
        json(said(WORDS, { combinedPhrases: [{ text: { a: WORDS } }] })),
      ],
      ['phrases that are none', json(said(WORDS, { combinedPhrases: { length: 1 } }))],
      ['a length below zero', json(said(WORDS, { durationMilliseconds: -1 }))],
      ['a length that is a text', json(said(WORDS, { durationMilliseconds: '1500' }))],
      [
        'a length without an end',
        body(200, 'application/json', JSON.stringify(said(WORDS)).replace('1500', '1e999')),
      ],
    ];
    for (const [what, wrongly] of wrong) {
      answer = wrongly;
      const res = await listen();
      expect(res, what).toEqual(unavailable);
      nothingSaid(res);
    }
  });

  it('a megabyte of text is no transcript of two minutes', async () => {
    for (const size of [1_000_000, 1_100_000, 10_001]) {
      answer = json({
        durationMilliseconds: 1500,
        combinedPhrases: [{ text: 'x'.repeat(size) }],
        phrases: [],
      });
      const res = await listen();
      expect(res, String(size)).toEqual(unavailable);
      expect(JSON.stringify(res).length).toBeLessThan(500);
    }
    answer = json(said('x'.repeat(10_000)));
    expect((await listen()).status).toBe(200);
  });

  it('a length of years counts as far as the day goes', async () => {
    await forgetSeconds(ws.tenantId);
    answer = json(said(WORDS, { durationMilliseconds: Number.MAX_VALUE }));
    const res = await listen();
    expect([res.status, res.data.data?.issues]).toEqual([
      422,
      [{ path: 'audio', code: 'sound_long' }],
    ]);
    nothingSaid(res);
    expect(await storedSeconds(ws.members.sales, ws.tenantId)).toBe(1800);
    await forgetSeconds(ws.tenantId);
  });

  it('a language that is none does not reach the answer', async () => {
    for (const locale of ['<script>', '../../etc', 'x'.repeat(5000), 7, null, { en: 1 }]) {
      answer = json(said('Hello.', { phrases: [{ text: 'Hello.', locale }] }));
      const res = await sendVoice<{ lang: string }>('transcribe', ws, ws.members.sales, LISTEN, {
        app,
      });
      expect([res.status, res.data.lang], JSON.stringify(locale)?.slice(0, 40)).toEqual([
        200,
        'en',
      ]);
    }
  });

  it('a sound that is a page, a script or nothing', async () => {
    for (const page of [
      `<!doctype html>${WORDS}`,
      `<script>${WORDS}</script>`,
      'RIFF....WAVE',
      '',
    ]) {
      answer = body(200, 'audio/mpeg', page);
      const res = await speak();
      expect(res, page).toEqual(unavailable);
      nothingSaid(res);
    }
  });
});

describe('its time', () => {
  it('an answer that dribbles or never begins is cut off, and the connection with it', async () => {
    const slowly: [string, (res: ServerResponse) => void][] = [
      ['never', () => {}],
      [
        'a byte at a time',
        (res) => {
          res.writeHead(200, { 'content-type': 'application/json' });
          const timer = setInterval(() => res.write(' '), 10);
          res.on('close', () => clearInterval(timer));
        },
      ],
    ];
    const quick = speechAdapter(AZURE, {
      fetch: toServer,
      listenTimeoutMs: 150,
      speakTimeoutMs: 150,
    });
    for (const [what, slow] of slowly) {
      const closed: Promise<unknown>[] = [];
      answer = (res) => {
        closed.push(new Promise((done) => res.on('close', done)));
        slow(res);
      };
      const audio = wav(1);
      const calls: Promise<unknown>[] = [
        quick.transcribe({ audio, contentType: 'audio/wav', locales: ['en-US'] }),
        quick.speak({ text: 'Hello.', locale: 'en-US' }),
      ];
      for (const error of await Promise.all(calls.map((c) => c.catch((e: unknown) => e)))) {
        expect(error, what).toBeInstanceOf(SpeechUnavailableError);
        expect((error as SpeechUnavailableError).detail, what).toBe('timeout');
        nothingSaid(error);
      }
      await Promise.all(closed);
      expect(closed).toHaveLength(2);
    }
  });
});

describe('the region is no way to another host', () => {
  it.each([
    'evil.example/',
    'swedencentral.evil',
    'swedencentral.evil.example/x?',
    'evil.example#swedencentral',
    'user@evil.example/',
    'swedencentral/../evil',
    'swedencentral\\.evil',
    'swedencentral\n.evil.example',
    '169.254.169.254/',
    'eastus',
    '__proto__',
  ])('%j', async (region) => {
    const adapter = speechAdapter({ ...AZURE, AZURE_SPEECH_REGION: region }, { fetch: toServer });
    for (const call of [
      () => adapter.transcribe({ audio: wav(1), contentType: 'audio/wav', locales: ['en-US'] }),
      () => adapter.speak({ text: 'Hello.', locale: 'en-US' }),
    ]) {
      const error = await call().catch((e: unknown) => e);
      expect(error).toMatchObject({ name: 'SpeechUnavailableError', reason: 'config' });
      nothingSaid(error);
    }
    expect(hosts).toEqual([]);
  });

  it('a key with a line end adds no header', async () => {
    const adapter = speechAdapter(
      { ...AZURE, AZURE_SPEECH_KEY: `${KEY}\r\nHost: evil.example` },
      { fetch: toServer },
    );
    const error = await adapter.speak({ text: 'Hello.', locale: 'en-US' }).catch((e: unknown) => e);
    expect(error).toMatchObject({ reason: 'config' });
    nothingSaid(error);
    expect(hosts).toEqual([]);
  });
});
