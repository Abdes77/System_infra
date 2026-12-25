// `comments`: the comment store over the tenant API (docs/design/part-07.md 4.5 and 5, T07C). The
// request path has already checked the feature `records.comments` (else NOT_FOUND). Each handler
// builds the caller's `CommentCaller` from the request (the caller's record store, actor and
// features; `customize` from the published grants; the language of `Accept-Language`; member
// names from `listPeople` of the request's tenant) and calls the store, which reads the record
// with `store.get` before anything else: no comment, body or name leaves without it. The store's
// refusals map to NOT_FOUND, FORBIDDEN and VALIDATION through `mapped`.
import type { TimelineEntryOutput, timelineEntrySchema } from '@erp/api-contract';
import type { z } from 'zod';
import {
  type CommentCaller,
  createComment,
  deleteComment,
  editComment,
  listTimeline,
  type TimelineEntry,
} from '../comments/store.ts';
import { type RequestContext, tenantContext } from '../middleware/context.ts';
import { listPeople, PEOPLE_IDS_MAX } from '../notifications/people.ts';
import { impl } from './base.ts';
import { mapped } from './records.ts';

// The three definitions of an entry (the store's type, the contract's schema, the contract's
// exported type) must not drift: `pnpm typecheck` fails here when they differ either way.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const _sameAsSchema: Same<z.infer<typeof timelineEntrySchema>, TimelineEntry> = true;
const _sameAsOutput: Same<TimelineEntryOutput, TimelineEntry> = true;
void _sameAsSchema;
void _sameAsOutput;

/** A language tag as `notification_users.locale` holds it. */
const LOCALE = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/;

/** The first language of an `Accept-Language` header, or undefined (as `notifications.list`). */
function headerLocale(headers: Headers): string | undefined {
  const first = headers.get('accept-language')?.split(',')[0]?.split(';')[0]?.trim();
  return first && first !== '*' && LOCALE.test(first) ? first : undefined;
}

/** The names of those of `ids` who are members of the tenant now, asked in chunks of 100. */
async function peopleOf(tenantId: string, ids: readonly string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += PEOPLE_IDS_MAX) {
    const chunk = unique.slice(i, i + PEOPLE_IDS_MAX);
    for (const person of await listPeople(tenantId, { ids: chunk })) {
      names.set(person.id, person.name);
    }
  }
  return names;
}

/** The comment caller of the request: its store, actor, features, grant and language. */
export function callerOf(context: RequestContext): CommentCaller {
  const t = tenantContext(context);
  return {
    db: t.db,
    store: t.store,
    access: { schema: t.schema, policy: t.policy },
    actor: t.actor,
    features: t.features,
    lang: headerLocale(t.headers) ?? 'en',
    canRemoveAny: t.grants.customize === true,
    people: (ids) => peopleOf(t.tenant.id, ids),
  };
}

export const comments = {
  list: impl.comments.list.handler(({ input, context, errors }) =>
    mapped(errors, () => listTimeline(callerOf(context), input)),
  ),

  create: impl.comments.create.handler(({ input, context, errors }) =>
    mapped(errors, async () => ({ entry: await createComment(callerOf(context), input) })),
  ),

  edit: impl.comments.edit.handler(({ input, context, errors }) =>
    mapped(errors, async () => ({ entry: await editComment(callerOf(context), input) })),
  ),

  remove: impl.comments.remove.handler(({ input, context, errors }) =>
    mapped(errors, () => deleteComment(callerOf(context), input)),
  ),
};
