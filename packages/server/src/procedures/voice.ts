// `voice` (feature `assistant.voice`, docs/design/part-46.md 4.4): speech for the signed-in member.
// Refused with `FORBIDDEN` in a support session and in any preview, before the input is looked at:
// staff neither speak for a member nor use up their seconds, and never see a kept recording.
import { ForbiddenError, ValidationError } from '@erp/db';
import { SpeechUnavailableError } from '../adapters/speech.ts';
import { previewAsked } from '../device/mode.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { keepsRecordings, listRecordings, removeRecording } from '../voice/recordings.ts';
import { speak } from '../voice/speak.ts';
import { transcribe } from '../voice/transcribe.ts';
import { impl } from './base.ts';
import { decodeCursor, encodeCursor } from './print.ts';
import { mapped } from './records.ts';

// For every member with the feature: his own recordings are there.
registerShellEntries({
  key: 'voice',
  place: 'settings',
  labelKey: 'assistant:voice.page.menu',
  icon: 'message-circle',
  opens: { route: '/settings/voice' },
  feature: 'assistant.voice',
  order: 98,
});

function refuseStaffAndPreview(ctx: TenantContext): void {
  if (ctx.session.supportStaffId || previewAsked(ctx.headers)) throw new ForbiddenError();
}

/** Runs a call for the member; a provider that does not answer becomes an error of the contract. */
function voiced<T>(
  context: Parameters<typeof tenantContext>[0],
  errors: Parameters<typeof mapped>[0] & {
    AI_UNAVAILABLE: (o: { data: { reason: 'config' | 'provider' } }) => Error;
  },
  run: (ctx: TenantContext) => Promise<T>,
): Promise<T> {
  return mapped(errors, async () => {
    const ctx = tenantContext(context);
    refuseStaffAndPreview(ctx);
    try {
      return await run(ctx);
    } catch (error) {
      if (!(error instanceof SpeechUnavailableError)) throw error;
      if (error.reason === 'language') {
        throw new ValidationError([{ path: 'lang', code: 'voice_language' }]);
      }
      throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
    }
  });
}

export const voice = {
  transcribe: impl.voice.transcribe.handler(({ input, context, errors, signal }) =>
    voiced(context, errors, (ctx) => transcribe(ctx, input, signal)),
  ),
  speak: impl.voice.speak.handler(({ input, context, errors, signal }) =>
    voiced(context, errors, (ctx) => speak(ctx, input, signal)),
  ),
  recordingList: impl.voice.recordingList.handler(({ input, context, errors }) =>
    voiced(context, errors, async (ctx) => {
      const after = input?.cursor === undefined ? null : decodeCursor(input.cursor);
      // The database has no year 0: a made-up cursor is refused here, not an error of ours.
      if (after?.at.startsWith('0000')) {
        throw new ValidationError([{ path: 'cursor', code: 'invalid_cursor' }]);
      }
      const page = await listRecordings(ctx, { limit: input?.limit ?? 50, after });
      return {
        recordings: page.recordings,
        nextCursor: page.next ? encodeCursor(page.next) : null,
        keeping: await keepsRecordings(ctx),
      };
    }),
  ),
  recordingRemove: impl.voice.recordingRemove.handler(({ input, context, errors }) =>
    voiced(context, errors, async (ctx) => {
      await removeRecording(ctx, input.id);
      return { ok: true as const };
    }),
  ),
};
