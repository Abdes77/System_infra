// The voice settings of the assistant (track TAS3, autobuild/SPEC.md Q46.77): whether this
// workspace keeps the sound of what its people say. Off until the workspace itself switches it on
// (`settings.module.set`), and off again after a restore of the workspace
// (packages/server-admin/src/restore/voice.ts). This file imports nothing but
// `@erp/settings-registry`.
import { defineModule, defineSetting, f } from '@erp/settings-registry';

/** The module and the key of its setting. */
export const ASSISTANT_MODULE = 'assistant';
export const VOICE_KEEP_RECORDINGS = 'voice.keep_recordings';

export const assistantSettings = defineModule(ASSISTANT_MODULE, [
  defineSetting({
    module: ASSISTANT_MODULE,
    key: VOICE_KEEP_RECORDINGS,
    field: f.boolean(),
    default: false,
    // The workspace's own choice: no staff preset may start recording its people.
    scopes: ['tenant'],
    tenantEditable: true,
    labelKey: 'assistant:voice.keepRecordings',
    helpKey: 'assistant:voice.keepRecordingsHelp',
  }),
]);
