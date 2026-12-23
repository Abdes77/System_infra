// Keeping voice recordings is off after a tenant restore (track TAS3, autobuild/SPEC.md Q46.77).
// `tenant.module_settings` goes back to the snapshot, so a workspace that had switched keeping off
// would record its people again without anyone having decided it. The hook sets that one stored
// value to `false` inside the swap's transaction, after the rows are loaded; a workspace that
// still wants it switches it on again. A reset value (a tombstone, `value` null) already means the
// default, which is off, and stays as it is.
// The declaration file alone: `pnpm tenant:restore` loads this file and needs no server.
import { ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS } from '@erp/server/voice/settings';
import { registerRestoreReplay, restoreReplays } from './replay.ts';

/** The replay hook's name, as the restore's audit entry shows it. */
export const VOICE_KEEP_OFF = 'voice.keep_recordings.off';

/**
 * Registers the hook; a second call changes nothing. Every process that works on a restore run
 * calls it: the staff worker with the restore job, and `pnpm tenant:restore`.
 */
export function registerVoiceRestoreReplay(): void {
  if (restoreReplays().some((hook) => hook.name === VOICE_KEEP_OFF)) return;
  registerRestoreReplay({
    name: VOICE_KEEP_OFF,
    run: async (tx) => {
      await tx.query(
        `update tenant.module_settings
            set value = 'false'::jsonb, version = version + 1
          where tenant_id = $1::uuid and module = $2 and key = $3
            and value <> 'false'::jsonb`,
        [tx.tenantId, ASSISTANT_MODULE, VOICE_KEEP_RECORDINGS],
      );
    },
  });
}
