// `voice`: speech for the signed-in member (docs/design/part-46.md 4.4, Q46.72). The server sends
// the sound to the speech provider and answers the text; it keeps neither.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const voiced = { feature: 'assistant.voice', scope: 'tenant' } as const;

/**
 * The longest `audio` read: 1,500,000 bytes are 2,000,000 characters of base64. The room above it
 * lets the handler say `sound_long`; the whole request stays under the body limit of 2 MiB.
 */
const AUDIO_MAX_CHARS = 2_010_000;

export const voice = {
  /**
   * The text of a sound of at most two minutes. Its kind and length are read from its bytes:
   * `contentType` is what the caller believes, and a difference is no error. `lang` is the
   * language spoken, else the member's own, else English; in the answer it is the language heard.
   * `seconds` is what was counted. `kept`: whether the sound was stored.
   *
   * `VALIDATION` has one issue: `sound_kind`, `sound_long` or `sound_empty` (path `audio`),
   * `voice_language` (`lang`) or `voice_day` (`voice`, the member's seconds of the day are used
   * up). `AI_UNAVAILABLE`: reason `config` or `provider`. `FORBIDDEN` in a support session and in
   * a preview. `QUOTA_EXCEEDED` for `voice.seconds_month` (when limits are enforced).
   */
  transcribe: procedure({ ...voiced, effect: 'spend', quota: 'voice.seconds_month' })
    .input(
      z.object({
        audio: z.string().max(AUDIO_MAX_CHARS),
        contentType: z.string().max(200),
        lang: z.string().max(35).optional(),
      }),
    )
    .output(
      z.object({
        text: z.string(),
        lang: z.string(),
        seconds: z.number().int(),
        kept: z.boolean(),
      }),
    ),
};
