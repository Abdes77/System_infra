// The rows of `voice` (packages/api-contract/src/contract/voice.ts): speaking to the assistant is
// part of the assistant itself (docs/design/part-46.md D4).
import { defineRules } from './registry.ts';

defineRules('voice', {
  transcribe: {
    class: 'never',
    why: 'It belongs to the assistant itself: it hears the user, and each second costs money.',
  },
  speak: {
    class: 'never',
    why: 'It belongs to the assistant itself: it speaks the answers, and each second costs money.',
  },
  recordingList: {
    class: 'never',
    why: 'It belongs to the assistant itself: the kept recordings of what the user said.',
    page: '/settings/voice',
  },
  recordingRemove: {
    class: 'never',
    why: 'It belongs to the assistant itself: the kept recordings of what the user said.',
    page: '/settings/voice',
  },
});
