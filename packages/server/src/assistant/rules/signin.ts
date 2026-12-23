// The rows of `signin` (packages/api-contract/src/contract/signin.ts).
import { defineRules } from './registry.ts';

defineRules('signin', {
  account: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  deviceEnd: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  devices: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  devicesEndOthers: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  policyGet: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  policySet: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
  sessionsEnd: {
    class: 'never',
    why: 'It concerns how people sign in, their sessions or the rules for them.',
  },
});
