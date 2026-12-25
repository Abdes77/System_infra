// The rows of `access` (packages/api-contract/src/contract/access.ts).
import { defineRules } from './registry.ts';

defineRules('access', {
  // A condition can compare a link with the id of a record, whose type the answer does not say.
  explain: {
    class: 'read',
    about: 'Tells why a member can or cannot see or change a type or one record, role by role.',
    words: ['permission', 'rights', 'hidden', 'roles', 'why'],
    grounds: 'overflow',
  },
});
