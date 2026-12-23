// Isolation inputs of `voice.*`: the calls carry no id. The tenant is the host's, the
// person the session's, and the names given to the provider come from the caller's own
// configuration (test/voice/transcribe.test.ts). The stand-in for the provider hears a WAV of a second
// and speaks one word.
import { base64, wav } from '../voice/support.ts';
import type { ProcedureInputs } from './types.ts';

export const procedures: ProcedureInputs = {
  'voice.transcribe': {
    input: () => ({ audio: base64(wav(1)), contentType: 'audio/wav' }),
    swap: {},
  },
  'voice.speak': { input: () => ({ text: 'Hello' }), swap: {} },
};
