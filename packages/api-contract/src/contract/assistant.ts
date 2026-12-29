// `assistant`: the user's own switch of the assistant (docs/design/part-46.md section 3, track
// TAS8). Always the caller's own row: no input names a user. A support session and a preview are
// refused `FORBIDDEN` on `settingsSet`: nobody switches another person's asking off.
import { z } from 'zod';
import { procedure } from '../meta.ts';

const own = { feature: 'assistant.core', scope: 'tenant' } as const;

export const assistantSettingsSchema = z.object({
  /**
   * The assistant asks before it saves something; `true` while the user never set it, and always
   * without the feature `assistant.autosave`: `false` is then refused `FORBIDDEN`.
   */
  askBeforeSaving: z.boolean(),
  /** The assistant speaks its answers; `false` while the user never set it. */
  speakAnswers: z.boolean(),
});

export const assistant = {
  /** The caller's settings; the defaults without a row. */
  settingsGet: procedure({ ...own, effect: 'read' }).output(assistantSettingsSchema),
  /** Changes the members given (at least one), keeps the other; answers the settings after it. */
  settingsSet: procedure({ ...own, effect: 'change' })
    .input(
      z
        .strictObject(assistantSettingsSchema.partial().shape)
        .refine((input) => Object.values(input).some((value) => value !== undefined), {
          message: 'required',
        }),
    )
    .output(assistantSettingsSchema),
};
