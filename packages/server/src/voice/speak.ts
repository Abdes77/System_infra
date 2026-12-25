// A member's text becomes sound (TAS3S04, Q46.73). As in `transcribe.ts`, whatever can refuse the
// text does so before a second is counted, and nothing is sent before the seconds are counted.
//
// Neither the text nor the sound is written anywhere (Q46.76): no table, no log line, no error. The
// text is escaped where the request is made (`ssml.ts`), so it is never markup.
import { ValidationError } from '@erp/db';
import { speechAdapter } from '../adapters/speech.ts';
import type { TenantContext } from '../middleware/context.ts';
import { countVoice } from './limits.ts';
import { spokenText } from './ssml.ts';
import { languageOf } from './transcribe.ts';

/** How many characters a voice says in a second: what a text counts before it is spoken. */
const CHARACTERS_PER_SECOND = 15;

export interface Spoken {
  /** Base64. */
  audio: string;
  contentType: 'audio/mpeg';
}

/**
 * The sound of `text`. Throws `ValidationError`, `QUOTA_EXCEEDED` or, when the provider does not
 * answer, `SpeechUnavailableError`; the seconds of the day stay counted then.
 */
export async function speak(
  ctx: TenantContext,
  input: { text: string; lang?: string | undefined },
  signal?: AbortSignal,
): Promise<Spoken> {
  const voice = await languageOf(ctx, input.lang);
  const text = spokenText(input.text).trim();
  if (text === '') throw new ValidationError([{ path: 'text', code: 'voice_text_empty' }]);
  const characters = [...text].length;
  const seconds = Math.ceil(characters / CHARACTERS_PER_SECOND);
  await countVoice(ctx, seconds);

  const spoken = await speechAdapter().speak({
    text,
    locale: voice.locale,
    ...(signal ? { signal } : {}),
  });
  ctx.usage?.add('voice_out_characters', characters);
  ctx.usage?.add('voice_seconds', seconds);
  return {
    audio: Buffer.from(spoken.audio).toString('base64'),
    contentType: spoken.contentType,
  };
}
