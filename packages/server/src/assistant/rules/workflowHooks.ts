// The rows of `workflowHooks` (packages/api-contract/src/contract/workflow-hooks.ts).
import { defineRules } from './registry.ts';

defineRules('workflowHooks', {
  list: {
    class: 'read',
    about: 'Lists the incoming web addresses of a webhook workflow, without their secrets.',
    words: ['incoming', 'endpoint', 'api', 'trigger'],
    grounds: 'none',
  },
  remove: {
    class: 'always',
    about: 'Removes an incoming web address of a workflow; calls to it stop working.',
    words: ['delete', 'endpoint', 'disable'],
    repeat: 'safe',
    ids: { id: 'webhook' },
  },
  create: {
    class: 'never',
    why: 'It returns a secret, which is shown once.',
  },
  rotate: {
    class: 'never',
    why: 'It returns a secret, which is shown once.',
  },
});
