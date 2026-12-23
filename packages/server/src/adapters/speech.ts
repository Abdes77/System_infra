// The speech adapter (TAS3S01, Q46.70 and Q46.71): the only file that knows how speech becomes text
// and text becomes speech. Another provider is a second file behind `SpeechAdapter`.
//
// Which one answers is read from the environment at each call, so making the adapter never throws
// and a missing variable never stops the app from starting:
// - AZURE_SPEECH_KEY and AZURE_SPEECH_REGION set, the region on `EU_SPEECH_REGIONS`: Azure Speech;
// - neither set, APP_ENV `development` or `test`, and neither VERCEL nor VERCEL_ENV set: the
//   stand-in (`speech-fixtures.ts`). A hosted app with a wrong APP_ENV must not answer people with
//   a made sentence;
// - anything else: every call throws `config`.
//
// The requests go through `vendor-http.ts`: a time bound over the whole call (the second try
// included), a byte bound, no redirect followed. The sound, the text heard or to be spoken, the
// key, the provider's body and an underlying error never leave in an error, and this file writes
// no log line.
import { setTimeout as pause } from 'node:timers/promises';
import { spokenText, ssmlOf } from '../voice/ssml.ts';
import { voiceOf } from '../voice/voices.ts';
import { heardFixture, spokenFixture } from './speech-fixtures.ts';
import { type VendorBytesAnswer, VendorHttpError, vendorRequestBytes } from './vendor-http.ts';

export type SoundType = 'audio/webm' | 'audio/ogg' | 'audio/mp4' | 'audio/mpeg' | 'audio/wav';

export interface SpeechAdapter {
  /** `seconds` is what the provider measured; 0 means "not measured" (the stand-in). */
  transcribe(i: {
    audio: Uint8Array;
    contentType: SoundType;
    /** One: that language. Several: the provider finds which of them is spoken. */
    locales: readonly string[];
    /** Names and words to expect. */
    phrases?: readonly string[];
    signal?: AbortSignal;
  }): Promise<{ text: string; locale: string | null; seconds: number }>;
  /** `characters` counts the characters spoken. */
  speak(i: {
    text: string;
    locale: string;
    signal?: AbortSignal;
  }): Promise<{ audio: Uint8Array; contentType: 'audio/mpeg'; characters: number }>;
}

/** The EU regions of Azure Speech that offer fast transcription (vendor's pages, 23 December 2026). */
export const EU_SPEECH_REGIONS: readonly string[] = [
  'swedencentral',
  'westeurope',
  'northeurope',
  'francecentral',
  'germanywestcentral',
  'italynorth',
];

type SpeechUnavailableReason = 'config' | 'provider' | 'language';

/**
 * Speech is not available: `config` (not set up here), `language` (no voice for it) or `provider`,
 * then with `detail`: the HTTP status, a failure kind of `vendor-http.ts`, `aborted` (the caller's
 * signal) or `bad_answer`. It carries nothing else, and no `cause`.
 */
export class SpeechUnavailableError extends Error {
  readonly reason: SpeechUnavailableReason;
  readonly detail: string | number | null;

  constructor(reason: SpeechUnavailableReason, detail: string | number | null = null) {
    super(`speech: unavailable (${detail === null ? reason : `${reason}, ${detail}`})`);
    this.name = 'SpeechUnavailableError';
    this.reason = reason;
    this.detail = detail;
  }
}

type Env = Record<string, string | undefined>;

interface SpeechAdapterOptions {
  fetch?: typeof fetch;
  /** A monotonic clock in milliseconds. */
  now?: () => number;
  /** The whole call, the second try included. */
  listenTimeoutMs?: number;
  speakTimeoutMs?: number;
  maxTextBytes?: number;
  maxSoundBytes?: number;
}

const LISTEN_TIMEOUT_MS = 20_000;
const SPEAK_TIMEOUT_MS = 10_000;
const MAX_TEXT_BYTES = 1024 * 1024;
const MAX_SOUND_BYTES = 4 * 1024 * 1024;
/** Before the second try: a provider that is too busy is not asked again in the same instant. */
const RETRY_PAUSE_MS = 250;

const API_VERSION = '2025-10-15';
const OUTPUT_FORMAT = 'audio-24khz-48kbitrate-mono-mp3';
/** The provider requires a User-Agent; a general name, which says nothing about the platform. */
const USER_AGENT = 'speech-client';

const EXTENSIONS: Record<SoundType, string> = {
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'mp4',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
};

let override: SpeechAdapter | null = null;

/**
 * Test seam (like `setEgressForTests`): the given adapter wins over the environment, also for
 * adapters already made; `null` removes it. Refused unless APP_ENV is `test`.
 */
export function setSpeechForTests(adapter: SpeechAdapter | null): void {
  if (norm(process.env.APP_ENV) !== 'test') {
    throw new Error('setSpeechForTests: only with APP_ENV=test');
  }
  override = adapter;
}

export function speechAdapter(
  env: Env = process.env,
  opts: SpeechAdapterOptions = {},
): SpeechAdapter {
  const current = (): SpeechAdapter => override ?? choose(env, opts);
  return {
    transcribe: async (i) => current().transcribe(i),
    speak: async (i) => current().speak(i),
  };
}

// ---------- which one ----------

const norm = (value: string | undefined): string => (value ?? '').trim().toLowerCase();

/** The environments that run only on a developer's machine or in CI (as `pdf.ts`), never hosted. */
const LOCAL_ENVS = new Set(['development', 'test']);
const isLocal = (env: Env): boolean =>
  LOCAL_ENVS.has(norm(env.APP_ENV)) && norm(env.VERCEL) === '' && norm(env.VERCEL_ENV) === '';

function choose(env: Env, opts: SpeechAdapterOptions): SpeechAdapter {
  const key = (env.AZURE_SPEECH_KEY ?? '').trim();
  const region = norm(env.AZURE_SPEECH_REGION);
  if (key === '' && region === '') {
    if (isLocal(env)) return standIn;
    throw new SpeechUnavailableError('config');
  }
  // The region becomes part of a host name, the key a header value: both are checked first.
  if (!EU_SPEECH_REGIONS.includes(region) || !/^[\x21-\x7e]+$/.test(key)) {
    throw new SpeechUnavailableError('config');
  }
  return azure(key, region, opts);
}

function voiceFor(locale: string) {
  const voice = voiceOf(locale);
  if (!voice) throw new SpeechUnavailableError('language');
  return voice;
}

/** The characters of a text as it is spoken, a pair of surrogates counted as one. */
const charactersOf = (text: string): number => [...spokenText(text)].length;

// ---------- the stand-in ----------

const refuseAborted = (signal: AbortSignal | undefined): void => {
  if (signal?.aborted) throw new SpeechUnavailableError('provider', 'aborted');
};

const standIn: SpeechAdapter = {
  transcribe: async ({ audio, signal }) => {
    refuseAborted(signal);
    return heardFixture(audio);
  },
  speak: async ({ text, locale, signal }) => {
    voiceFor(locale);
    refuseAborted(signal);
    return {
      audio: spokenFixture(),
      contentType: 'audio/mpeg',
      characters: charactersOf(text),
    };
  },
};

// ---------- Azure Speech ----------

function azure(key: string, region: string, opts: SpeechAdapterOptions): SpeechAdapter {
  const fetchFn: typeof fetch = opts.fetch ?? ((input, init) => fetch(input, init));
  const now = opts.now ?? (() => performance.now());
  const keyHeader = { 'Ocp-Apim-Subscription-Key': key };

  /** The body of a 200 answer, after at most one second try, all within `timeoutMs`. */
  async function ask(
    url: string,
    init: RequestInit,
    timeoutMs: number,
    maxBytes: number,
    signal: AbortSignal | undefined,
  ): Promise<Uint8Array> {
    const target = new URL(url);
    const until = now() + timeoutMs;
    const send = async (): Promise<VendorBytesAnswer> => {
      // AbortSignal.timeout takes whole milliseconds.
      const left = Math.floor(until - now());
      if (left < 1) throw new SpeechUnavailableError('provider', 'timeout');
      try {
        return await vendorRequestBytes(
          fetchFn,
          target,
          { ...init, method: 'POST', signal: signal ?? null },
          { timeoutMs: left, maxBytes },
        );
      } catch (error) {
        refuseAborted(signal);
        const kind = error instanceof VendorHttpError ? error.kind : 'network';
        throw new SpeechUnavailableError('provider', kind);
      }
    };
    let answer = await send();
    const again = answer.status === 429 || answer.status >= 500;
    if (again && until - now() > RETRY_PAUSE_MS) {
      await pause(RETRY_PAUSE_MS, undefined, { signal }).catch(() => undefined);
      refuseAborted(signal);
      answer = await send();
    }
    if (answer.status !== 200) throw new SpeechUnavailableError('provider', answer.status);
    return answer.bytes;
  }

  return {
    transcribe: async ({ audio, contentType, locales, phrases, signal }) => {
      const form = new FormData();
      const file = new Blob([audio as Uint8Array<ArrayBuffer>], { type: contentType });
      form.append('audio', file, `audio.${EXTENSIONS[contentType]}`);
      form.append(
        'definition',
        JSON.stringify({ locales, ...(phrases?.length ? { phraseList: { phrases } } : {}) }),
      );
      const bytes = await ask(
        `https://${region}.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=${API_VERSION}`,
        { headers: { ...keyHeader, Accept: 'application/json' }, body: form },
        opts.listenTimeoutMs ?? LISTEN_TIMEOUT_MS,
        opts.maxTextBytes ?? MAX_TEXT_BYTES,
        signal,
      );
      return heardOf(bytes);
    },
    speak: async ({ text, locale, signal }) => {
      const voice = voiceFor(locale);
      const audio = await ask(
        `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
        {
          headers: {
            ...keyHeader,
            'Content-Type': 'application/ssml+xml',
            'X-Microsoft-OutputFormat': OUTPUT_FORMAT,
            'User-Agent': USER_AGENT,
          },
          body: ssmlOf(text, voice),
        },
        opts.speakTimeoutMs ?? SPEAK_TIMEOUT_MS,
        opts.maxSoundBytes ?? MAX_SOUND_BYTES,
        signal,
      );
      if (!isMp3(audio)) throw badAnswer();
      return { audio, contentType: 'audio/mpeg', characters: charactersOf(text) };
    },
  };
}

const badAnswer = () => new SpeechUnavailableError('provider', 'bad_answer');

/** An MP3 begins with an ID3 tag or with the eleven set bits of a frame. */
const isMp3 = (b: Uint8Array): boolean =>
  (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) ||
  (b[0] === 0xff && ((b[1] ?? 0) & 0xe0) === 0xe0);

const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The text, the language and the length of a transcription; `bad_answer` when a member is missing. */
function heardOf(bytes: Uint8Array): { text: string; locale: string | null; seconds: number } {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8').decode(bytes));
  } catch {
    // The parser's message quotes the body: it is dropped here.
    throw badAnswer();
  }
  const { durationMilliseconds, combinedPhrases, phrases } = (json ?? {}) as Record<
    string,
    unknown
  >;
  if (
    typeof durationMilliseconds !== 'number' ||
    !Number.isFinite(durationMilliseconds) ||
    durationMilliseconds < 0 ||
    !Array.isArray(combinedPhrases) ||
    !Array.isArray(phrases)
  ) {
    throw badAnswer();
  }
  const text = combinedPhrases.map((p: { text?: unknown } | null) => {
    if (typeof p?.text !== 'string') throw badAnswer();
    return p.text;
  });
  // The provider finds one main language per sound; a silent one has no phrase and no language.
  const locale: unknown = phrases.map((p: { locale?: unknown } | null) => p?.locale)[0];
  return {
    text: text.join(' ').trim(),
    locale: typeof locale === 'string' && LOCALE.test(locale) ? locale : null,
    seconds: durationMilliseconds / 1000,
  };
}
