// The rows of `approvals` (packages/api-contract/src/contract/approvals.ts). A title holds the name
// of the record only when `record` names it.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, mergeGrounds, refGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

type Approvals = TenantContract['approvals'];

defineRules('approvals', {
  list: {
    class: 'read',
    about:
      'Lists the approvals asked of the user, open or decided. Use it for what waits for their decision.',
    words: ['requests', 'pending', 'sign off', 'tasks'],
    grounds: groundsOf<Approvals['list']>((output) =>
      mergeGrounds(...output.items.map((item) => refGrounds(item.record))),
    ),
  },
  get: {
    class: 'read',
    about: 'Shows one approval asked of the user, with who else decides and what they decided.',
    words: ['request', 'sign off'],
    grounds: groundsOf<Approvals['get']>((output) => refGrounds(output.record)),
  },
  decide: {
    class: 'always',
    about:
      "Approves or rejects in the user's name, with a comment if given. A decision cannot be taken back.",
    words: ['approve', 'reject', 'accept', 'refuse', 'sign off'],
    repeat: 'command',
    ids: { id: 'approval' },
  },
});
