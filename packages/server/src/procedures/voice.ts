// `voice` (feature `assistant.voice`, docs/design/part-46.md 4.4): speech for the signed-in member.
// Refused with `FORBIDDEN` in a support session and in any preview, before the input is looked at:
// staff neither speak for a member nor use up their seconds.
import { ForbiddenError, ValidationError } from '@erp/db';
import { SpeechUnavailableError } from '../adapters/speech.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { transcribe } from '../voice/transcribe.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

function refuseStaffAndPreview(ctx: TenantContext): void {
  if (ctx.session.supportStaffId || previewAsked(ctx.headers)) throw new ForbiddenError();
}

export const voice = {
  transcribe: impl.voice.transcribe.handler(({ input, context, errors, signal }) =>
    mapped(errors, async () => {
      const ctx = tenantContext(context);
      refuseStaffAndPreview(ctx);
      try {
        return await transcribe(ctx, input, signal);
      } catch (error) {
        if (!(error instanceof SpeechUnavailableError)) throw error;
        if (error.reason === 'language') {
          throw new ValidationError([{ path: 'lang', code: 'voice_language' }]);
        }
        throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
      }
    }),
  ),
};
