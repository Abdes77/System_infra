// Isolation inputs of `voice.*`: speaking, listening and the list of recordings carry no id. The
// tenant is the host's, the person the session's, and the names given to the provider come from the caller's own
// configuration (test/voice/transcribe.test.ts). The stand-in for the provider hears a WAV of a second
// and speaks one word. `voice.recordingRemove` takes a recording of the owner: B's in its place is
// `NOT_FOUND`; the people of one tenant are in test/voice/recordings-isolation.test.ts.
import { base64, wav } from '../voice/support.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'voice.transcribe': {
    input: () => ({ audio: base64(wav(1)), contentType: 'audio/wav' }),
    swap: {},
  },
  'voice.speak': { input: () => ({ text: 'Hello' }), swap: {} },
  'voice.recordingList': { input: () => ({ limit: 100 }), swap: {} },
  'voice.recordingRemove': {
    input: (t) => ({ id: t.voiceRecordingId }),
    swap: { voiceRecordingId: 'voiceRecordingId' },
  },
};
