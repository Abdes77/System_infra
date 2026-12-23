// Isolation input of `voice.transcribe`: the call carries no id. The tenant is the host's, the
// person the session's, and the names given to the provider come from the caller's own
// configuration (test/voice/transcribe.test.ts). The stand-in for the provider hears a WAV of a second.
import { base64, wav } from '../voice/support.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'voice.transcribe': {
    input: () => ({ audio: base64(wav(1)), contentType: 'audio/wav' }),
    swap: {},
  },
};
