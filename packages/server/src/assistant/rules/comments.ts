// The rows of `comments` (packages/api-contract/src/contract/comments.ts). Every change speaks in
// the user's name, so each is asked.
import type { TenantContract } from '@erp/api-contract';
import { groundsOf, idsOf } from './grounds.ts';
import { defineRules } from './registry.ts';

type Comments = TenantContract['comments'];

defineRules('comments', {
  // The entries belong to the record of the input, an empty page included.
  list: {
    class: 'read',
    about:
      'Reads the comments and the activity on one record, newest first. Use it for what was said or done.',
    words: ['timeline', 'notes', 'activity', 'discussion'],
    grounds: groundsOf<Comments['list']>((_output, input) => idsOf(input.typeId, [input.recordId])),
  },
  create: {
    class: 'always',
    about:
      "Posts a comment on a record, or a reply, in the user's name. It can notify the people it mentions.",
    words: ['note', 'reply', 'mention', 'write'],
    repeat: 'command',
    ids: { typeId: 'type', recordId: 'record', parentId: 'comment', body: 'mentions' },
  },
  edit: {
    class: 'always',
    about: "Replaces the text of one of the user's own comments. Use it to correct a comment.",
    words: ['note', 'change', 'correct'],
    repeat: 'safe',
    ids: { id: 'comment', body: 'mentions' },
  },
  remove: {
    class: 'always',
    about: 'Deletes a comment; its text cannot be brought back. Use it only when the user asks.',
    words: ['note', 'delete', 'erase'],
    repeat: 'safe',
    ids: { id: 'comment' },
  },
});
