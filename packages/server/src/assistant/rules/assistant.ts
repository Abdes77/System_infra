// The rows of `assistant` (packages/api-contract/src/contract/assistant.ts).
import { defineRules } from './registry.ts';

const ITSELF = 'It is the assistant itself: it does not send, go on with or end its own messages.';

defineRules('assistant', {
  send: { class: 'never', why: ITSELF },
  continue: { class: 'never', why: ITSELF },
  turn: { class: 'never', why: ITSELF },
  cancel: { class: 'never', why: ITSELF },
  settingsGet: { class: 'never', why: 'The assistant cannot change its own switch.' },
  settingsSet: { class: 'never', why: 'The assistant cannot change its own switch.' },
});
