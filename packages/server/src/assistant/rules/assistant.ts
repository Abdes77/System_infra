// The rows of `assistant` (packages/api-contract/src/contract/assistant.ts).
import { defineRules } from './registry.ts';

defineRules('assistant', {
  settingsGet: { class: 'never', why: 'The assistant cannot change its own switch.' },
  settingsSet: { class: 'never', why: 'The assistant cannot change its own switch.' },
});
