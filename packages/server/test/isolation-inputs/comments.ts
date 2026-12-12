// Isolation inputs of `comments.*` (K1 of docs/design/part-07.md 5, T07C): B's record in place of
// A's for `list` and `create`, and B's comment in place of A's for `edit` and `remove`; each must
// answer NOT_FOUND, because the comment store reads the record through the caller's store first.
// `remove` comes last, so the calls before it (the valid `edit`) find A's comment as the world
// seeded it. The body holds the tenant's subdomain and a mention token of its member, as the
// world's comment does. `memberId` is not swapped: the valid call answers 200 with the body as
// sent, so B's member id would come back in the answer as text even though nothing of B is read
// (docs/DECISIONS.md, T07CS03); `isolation/comments.test.ts` covers a mention of B's member.
import type { ProcedureInputs, TenantIds } from './types.ts';

const body = (t: TenantIds) => `${t.subdomain} comment for @[${t.memberId}]`;

export const procedures: ProcedureInputs = {
  'comments.list': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.recordId }),
    swap: { recordId: 'recordId' },
  },
  'comments.create': {
    input: (t) => ({ typeId: t.sharedTypeId, recordId: t.recordId, body: body(t) }),
    swap: { recordId: 'recordId' },
  },
  'comments.edit': {
    input: (t) => ({ id: t.commentId, body: body(t) }),
    swap: { commentId: 'commentId' },
  },
  'comments.remove': {
    input: (t) => ({ id: t.commentId }),
    swap: { commentId: 'commentId' },
  },
};
