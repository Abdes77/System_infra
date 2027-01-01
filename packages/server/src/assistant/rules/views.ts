// The rows of `views` (packages/api-contract/src/contract/views.ts), by `<module>.<name>`. A view
// has the class of the procedure it stands for, and the words of both may not make the model use both.
import { toldGrounds } from './grounds.ts';
import { defineRules } from './registry.ts';

defineRules('views', {
  'audit.entries': {
    class: 'never',
    why: 'It shows the rows of the log that `audit.list` keeps from the assistant.',
  },
  'inbox.leads': {
    class: 'read',
    about:
      'Leads of the inbox, sorted by name if asked, or of one person or channel. Never beside `inbox.leads.list`, which alone filters the unread.',
    words: ['inbox', 'contacts'],
    grounds: toldGrounds,
  },
  'members.all': {
    class: 'read',
    about:
      'One page of the members, sorted or filtered by name, email or date. Use it instead of `members.list` in a large workspace, never after it.',
    words: ['users', 'team', 'joined'],
    grounds: 'none',
  },
  'members.invitations': {
    class: 'read',
    about:
      'One page of the open invitations alone, newest first. Not needed once `members.list` was read.',
    words: ['pending', 'invited'],
    grounds: 'none',
  },
  'members.seats': {
    class: 'read',
    about:
      'The seats used and their limit, and nothing else. Not needed once `members.list` was read.',
    words: ['licences', 'limit'],
    grounds: 'none',
  },
  'people.all': {
    class: 'read',
    about:
      'The answer of `people.list` as rows of a view. Use one of the two, never both: they know the same people.',
    words: ['colleague'],
    grounds: 'none',
  },
  'roles.all': {
    class: 'never',
    why: 'Its rows are a part of the configuration, which `config.resolved` keeps from the assistant.',
  },
});
