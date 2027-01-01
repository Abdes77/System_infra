// `access.explain` (design part 12, 2.15): the request path has already checked the feature
// `access.explain` (else NOT_FOUND) and the grant `manageMembers` (else FORBIDDEN) from the
// procedure's `meta`. A user who is no member of this workspace is not found, nor is a type, a
// record or a field the caller cannot see; `../access-explain.ts` answers the rest, and
// `../access-viewers.ts` who can see one record.
import { VIEWERS_LIMIT } from '@erp/api-contract';
import { explainAccess, readersOf, settled } from '../access-explain.ts';
import { cursorPlace, membersNow, viewersPage } from '../access-viewers.ts';
import { findMember, MemberError } from '../auth/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

export const access = {
  explain: impl.access.explain.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    let member: Awaited<ReturnType<typeof findMember>>;
    try {
      member = await findMember(t.headers, t.tenant.id, input.userId, t.auth);
    } catch (error) {
      // The caller was removed while the request ran, as `members.*` answers it.
      if (error instanceof MemberError && error.reason === 'forbidden') throw errors.FORBIDDEN();
      if (error instanceof MemberError) throw errors.NOT_FOUND();
      throw error;
    }
    if (member === null) throw errors.NOT_FOUND();
    const answer = await explainAccess({
      tenantId: t.tenant.id,
      db: t.db,
      features: t.features,
      requestId: t.requestId,
      asker: { schema: t.schema, policy: t.policy, store: t.store },
      userId: member.userId,
      typeId: input.typeId,
      recordId: input.recordId,
      fieldId: input.fieldId,
    });
    if (answer === null) throw errors.NOT_FOUND();
    return answer;
  }),

  viewers: impl.access.viewers.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const about = { tenantId: t.tenant.id, typeId: input.typeId, recordId: input.recordId };
    // Before the record is looked up, so that this refusal says nothing of it.
    const after = input.cursor === undefined ? undefined : cursorPlace(input.cursor, about);
    if (after === null) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    }
    // One look at the record for all members of the page, and a new one when it changed meanwhile.
    const once = async () => {
      const judge = await readersOf({
        ...about,
        db: t.db,
        features: t.features,
        requestId: t.requestId,
        asker: { schema: t.schema, policy: t.policy, store: t.store },
      });
      if (judge === null) throw errors.NOT_FOUND();
      const answer = await viewersPage({
        about,
        after,
        limit: input.limit ?? VIEWERS_LIMIT,
        list: () => membersNow(t.headers, t.tenant.id, t.user.id, t.auth),
        judge,
      });
      return { answer, isCurrent: judge.isCurrent };
    };
    try {
      const page = await settled(once);
      if (page === null) throw errors.NOT_FOUND();
      return page;
    } catch (error) {
      // The caller was removed while the request ran.
      if (error instanceof MemberError && error.reason === 'forbidden') throw errors.FORBIDDEN();
      if (error instanceof MemberError) throw errors.NOT_FOUND();
      throw error;
    }
  }),
};
