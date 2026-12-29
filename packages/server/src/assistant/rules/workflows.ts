// The rows of `workflows` (packages/api-contract/src/contract/workflows.ts).
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, mergeGrounds, refGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Workflows = TenantContract['workflows'];

defineRules('workflows', {
  // Paths and codes about the body the caller sent; the handler reads no record.
  check: {
    class: 'read',
    about:
      'Lists the problems of a workflow definition without saving it. Use it before publishing.',
    words: ['automation', 'validate', 'errors'],
    grounds: 'none',
  },
  list: {
    class: 'read',
    about:
      "Lists the workflows in use with their recent runs, failures and the month's usage against the limits.",
    words: ['automation', 'usage'],
    grounds: 'none',
  },
  runs: {
    class: 'read',
    about:
      'Lists workflow runs, newest first, of one workflow or status. Use it to find a failed or open run.',
    words: ['automation', 'history', 'failed'],
    grounds: groundsOf<Workflows['runs']>((output) =>
      mergeGrounds(...output.items.map((run) => refGrounds(run.record))),
    ),
  },
  // A step's output can hold the id of a record it created or changed, without the record's type.
  runGet: {
    class: 'read',
    about: 'Shows one workflow run with its steps. Use it to explain why a run failed or waits.',
    words: ['automation', 'steps', 'error'],
    grounds: 'overflow',
  },
  // By workflow it ends whatever runs are open then: a second call can end runs nobody was asked
  // about.
  cancel: {
    class: 'always',
    about:
      'Ends one workflow run, or every open run of a workflow, with its open approvals. It cannot be resumed.',
    words: ['automation', 'stop', 'abort'],
    repeat: 'once',
    ids: { runId: 'run', workflowId: 'workflow' },
  },
  retry: {
    class: 'always',
    about: 'Starts the failed step of a failed workflow run again. Use it once the cause is gone.',
    words: ['automation', 'again', 'resume'],
    repeat: 'once',
    ids: { runId: 'run' },
  },
  start: {
    class: 'always',
    about:
      'Starts a workflow that has a button, on a record if it needs one. It can send and change things.',
    words: ['automation', 'run', 'trigger', 'button'],
    repeat: 'command',
    ids: { workflowId: 'button', recordId: 'buttonRecord' },
  },
});
