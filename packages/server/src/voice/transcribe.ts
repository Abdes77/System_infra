// A member's sound becomes text (TAS3S03b, Q46.72). The order is the point: whatever can refuse the
// sound does so before a second is counted, and nothing is sent before the seconds are counted.
//
// Neither the sound nor the text is written anywhere (Q46.76): no table, no log line, no error. The
// one exception is the sound of a workspace that keeps recordings (`recordings.ts`, Q46.77). An
// error thrown here holds a path and a code only.
import { decodeBase64Strict, ValidationError } from '@erp/db';
import { SpeechUnavailableError, speechAdapter } from '../adapters/speech.ts';
import type { TenantContext } from '../middleware/context.ts';
import { readUserSettings } from '../notifications/prefs.ts';
import { pickText } from '../notifications/render.ts';
import { countVoice, fillVoiceDay, measuredSeconds } from './limits.ts';
import { keepRecording } from './recordings.ts';
import {
  MAX_SOUND_SECONDS,
  readSound,
  SOUND_GRACE_SECONDS,
  SoundError,
  unmeasuredSeconds,
} from './sound.ts';
import { type Voice, voiceOf } from './voices.ts';

const MAX_PHRASES = 50;
const MAX_PHRASE_CHARACTERS = 60;
/** More than anybody says in two minutes (about 3,000 characters): an answer that is no transcript. */
const MAX_HEARD_CHARACTERS = 10_000;

export interface Heard {
  text: string;
  /** The base language heard. */
  lang: string;
  /** The seconds counted. */
  seconds: number;
  /** Whether the sound was stored. */
  kept: boolean;
}

const refusal = (path: string, code: string) => new ValidationError([{ path, code }]);

/**
 * The text of `audio` (base64). Throws `ValidationError`, `QUOTA_EXCEEDED` or, when the provider
 * does not answer, `SpeechUnavailableError`; the seconds of the day stay counted then.
 */
export async function transcribe(
  ctx: TenantContext,
  input: { audio: string; lang?: string | undefined },
  signal?: AbortSignal,
): Promise<Heard> {
  const audio = decodeBase64Strict(input.audio);
  if (!audio) throw refusal('audio', 'sound_kind');
  const sound = await readSound(audio).catch((error: unknown) => {
    throw error instanceof SoundError ? refusal('audio', error.code) : error;
  });
  const voice = await languageOf(ctx, input.lang);
  const at = await countVoice(ctx, sound.seconds);

  const heard = await speechAdapter()
    .transcribe({
      audio,
      contentType: sound.contentType,
      locales: [voice.locale],
      phrases: phrasesOf(ctx, voice.language),
      ...(signal ? { signal } : {}),
    })
    .catch(async (error: unknown) => {
      // Cancelled or cut off after it was sent: the provider may have heard all of it, and nobody
      // will say how long it was.
      if (mayHaveHeard(error)) {
        await fillVoiceDay(ctx, unmeasuredSeconds(sound, audio.length) - sound.seconds, at);
      }
      throw error;
    });

  // A header can claim less than the sound holds; what the provider measured counts then.
  const seconds = Math.max(sound.seconds, measuredSeconds(heard.seconds));
  ctx.usage?.add('voice_in_seconds', seconds);
  ctx.usage?.add('voice_seconds', seconds);
  await fillVoiceDay(ctx, seconds - sound.seconds, at);
  if (seconds > MAX_SOUND_SECONDS + SOUND_GRACE_SECONDS) throw refusal('audio', 'sound_long');
  if (heard.text.length > MAX_HEARD_CHARACTERS) {
    throw new SpeechUnavailableError('provider', 'bad_answer');
  }
  if (heard.text.trim() === '') throw refusal('audio', 'sound_empty');

  const [lang = voice.language] = (heard.locale ?? voice.locale).toLowerCase().split('-', 1);
  const { contentType } = sound;
  const kept = await keepRecording(ctx, { audio, contentType, seconds, lang }, { signal });
  return { text: heard.text, lang, seconds, kept };
}

/** Whether the provider got the sound: it did not refuse it with a status of its own. */
const mayHaveHeard = (error: unknown): boolean =>
  error instanceof SpeechUnavailableError &&
  error.reason === 'provider' &&
  typeof error.detail !== 'number';

/** The language named, else the member's own, else English. An unknown one is refused if named. */
export async function languageOf(ctx: TenantContext, lang: string | undefined): Promise<Voice> {
  if (lang !== undefined) {
    const named = voiceOf(lang);
    if (!named) throw refusal('lang', 'voice_language');
    return named;
  }
  const { locale } = await ctx.db.read((tx) => readUserSettings(tx, ctx.user.id));
  return voiceOf(locale ?? 'en') ?? (voiceOf('en') as Voice);
}

/** Names to expect: the workspace's and those of the record types this member sees. No record's data. */
function phrasesOf(ctx: TenantContext, language: string): string[] {
  const names = [ctx.tenant.name, ...ctx.config.recordTypes.map((t) => pickText(t.name, language))];
  const phrases = names
    .map((name) => (name ?? '').replace(/\s+/g, ' ').trim())
    // Half a name helps nobody to be understood, so a longer one is left out.
    .filter((name) => name !== '' && [...name].length <= MAX_PHRASE_CHARACTERS);
  return [...new Set(phrases)].slice(0, MAX_PHRASES);
}
