// `voice`: speech for the signed-in member (docs/design/part-46.md 4.4, Q46.72 and Q46.73). The
// server sends the sound to the speech provider and answers the text, or the text and answers the
// sound; it keeps neither, except the sound a person speaks in a workspace that switched
// `voice.keep_recordings` on, for 30 days and for that person alone.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const voiced = { feature: 'assistant.voice', scope: 'tenant' } as const;

/**
 * The longest `audio` read: 1,500,000 bytes are 2,000,000 characters of base64. The room above it
 * lets the handler say `sound_long`; the whole request stays under the body limit of 2 MiB.
 */
const AUDIO_MAX_CHARS = 2_010_000;
/** The longest `text` spoken, in characters (code points: an emoji is one). */
const TEXT_MAX_CHARS = 1_500;
/** The most recordings one page holds. */
const RECORDINGS_MAX = 100;

export const voice = {
  /**
   * The text of a sound of at most two minutes. Its kind and length are read from its bytes:
   * `contentType` is what the caller believes, and a difference is no error. `lang` is the
   * language spoken, else the member's own, else English; in the answer it is the language heard.
   * `seconds` is what was counted. `kept`: whether the sound was stored
   * (`voice.keep_recordings`); storing that fails or takes over four seconds never costs the text.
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
  /**
   * An MP3 (base64) of a text. The text is only ever words to say: markup in it is read out, not
   * followed. Characters XML forbids and outer spaces are left out. `lang` is the language to
   * speak, else the member's own, else English. Each 15 characters count as a second, together with
   * the seconds heard.
   *
   * `VALIDATION` has one issue: `voice_text_empty` (path `text`, nothing left to say),
   * `voice_language` (`lang`) or `voice_day` (`voice`). The other errors are those of `transcribe`.
   */
  speak: procedure({ ...voiced, effect: 'spend', quota: 'voice.seconds_month' })
    .input(
      z.object({
        text: z
          .string()
          .min(1)
          .refine((text) => [...text].length <= TEXT_MAX_CHARS, { message: 'too_long' }),
        lang: z.string().max(35).optional(),
      }),
    )
    .output(z.object({ audio: z.string(), contentType: z.literal('audio/mpeg') })),
  /**
   * The caller's own kept recordings, newest first, not past their day; nobody else's, whatever the
   * caller's role. 50 a page without `limit`. No procedure plays one. `keeping`: whether the
   * workspace keeps recordings now, so that a person can know it before speaking. `VALIDATION`
   * `invalid_cursor` (path `cursor`); `FORBIDDEN` in a support session and in a preview.
   */
  recordingList: procedure({ ...voiced, effect: 'read' })
    .input(
      z
        .object({
          limit: z.number().int().min(1).max(RECORDINGS_MAX).optional(),
          cursor: z.string().max(500).optional(),
        })
        .optional(),
    )
    .output(
      z.object({
        recordings: z.array(
          z.object({
            id: z.string(),
            seconds: z.number().int(),
            lang: z.string(),
            createdAt: z.string(),
            expiresAt: z.string(),
          }),
        ),
        nextCursor: z.string().nullable(),
        keeping: z.boolean(),
      }),
    ),
  /**
   * Removes one of the caller's own recordings, the sound included. Any other id is `NOT_FOUND`: an
   * unknown one, a colleague's, one removed already. `FORBIDDEN` as for `recordingList`.
   */
  recordingRemove: procedure({ ...voiced, effect: 'change' })
    .input(z.object({ id: z.string().max(100) }))
    .output(z.object({ ok: z.literal(true) })),
};
