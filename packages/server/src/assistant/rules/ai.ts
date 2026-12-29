// The rows of `ai` (packages/api-contract/src/contract/ai.ts).
import { defineRules } from './registry.ts';

defineRules('ai', {
  ask: {
    class: 'never',
    why: 'It is the assistant itself: a question to it would ask a second model the same thing.',
  },
  actionConfirm: {
    class: 'never',
    why: 'It answers a question the assistant asked, which only the person may do.',
  },
  actionDismiss: {
    class: 'never',
    why: 'It answers a question the assistant asked, which only the person may do.',
  },
  conversationGet: {
    class: 'never',
    why: 'It is the assistant itself: its own conversations with the user.',
  },
  conversationList: {
    class: 'never',
    why: 'It is the assistant itself: its own conversations with the user.',
  },
  conversationRemove: {
    class: 'never',
    why: 'It is the assistant itself: its own conversations with the user.',
  },
  converse: {
    class: 'never',
    why: 'It is the assistant itself: its own conversations with the user.',
  },
});
