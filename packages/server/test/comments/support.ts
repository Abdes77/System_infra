// Helpers of the comment and timeline suites: a tenant with `records.comments` given by an
// override, and changes that run a function inside one `commitChange`. They reuse the helpers of
// the notification suites.
// T07CS02b: a tenant on the CRM template (`commentWorkspace`) whose member `mover` holds a role
// that reads no record type, and a `CommentCaller` of any member built the way a request builds
// it: the member's record store from `accessFor`, the tenant's features, and a `people` lookup
// given by the test (the names of "members now").
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import type { CommentCaller } from '../../src/comments/store.ts';
import { accessFor } from '../../src/context.ts';
import { type NotificationTenant, notificationTenant } from '../notifications/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

export { changeOf, inChange, rowsOf } from '../notifications/support.ts';

/** A tenant on the plan `standard` with `records.comments` switched on. */
export const commentsTenant = (
  features: readonly string[] = ['records.comments'],
): Promise<NotificationTenant> => notificationTenant(features);

// ---------- the comment store (T07CS02b) ----------
/** A role that reads nothing: its member's store answers no record. */
export const NONE_ROLE = '0190f300-0000-7000-8000-00000000c001';
const noneRole = {
  id: NONE_ROLE,
  kind: 'role',
  key: 'x_none',
  rev: 1,
  body: { name: { en: 'None' }, grants: {}, rules: {} },
} as unknown as ConfigObject;

const commentSeedActor = { userId: null, staffId: null, requestId: 'comments-test-seed' };

export interface CommentWorkspace extends Workspace {
  /** The tenant's features with `records.comments`. */
  features: string[];
}

/** `crmWorkspace` with `mover` holding `NONE_ROLE` only. */
export async function commentWorkspace(): Promise<CommentWorkspace> {
  const ws = await crmWorkspace('standard', [noneRole]);
  await setUserRoles(ws.db, commentSeedActor, ws.mover.userId, [NONE_ROLE]);
  resetLoaderCaches();
  const runtime = await platformApi().tenant_runtime(ws.tenantId);
  const features = [...new Set([...(runtime?.features ?? []), 'records.comments'])];
  return { ...ws, features };
}

/** A `people` lookup over `members` (id to name); it counts its calls in `calls`. */
export function peopleOf(members: ReadonlyMap<string, string>): CommentCaller['people'] & {
  calls: number;
} {
  const fn = Object.assign(
    async (ids: readonly string[]) => {
      fn.calls += 1;
      const found = new Map<string, string>();
      for (const id of ids) {
        const name = members.get(id);
        if (name !== undefined) found.set(id, name);
      }
      return found;
    },
    { calls: 0 },
  );
  return fn;
}

export interface CallerOptions {
  people: CommentCaller['people'];
  /** A support session: the actor carries a staff id. */
  staff?: boolean;
  canRemoveAny?: boolean;
  features?: readonly string[];
  lang?: string;
}

/** The `CommentCaller` of member `userId`, with their record store from `accessFor`. */
export async function commentCaller(
  ws: CommentWorkspace,
  userId: string,
  options: CallerOptions,
): Promise<CommentCaller> {
  const actor = {
    userId,
    staffId: options.staff ? newId() : null,
    requestId: `comments-test-${newId()}`,
  };
  const features = options.features ?? ws.features;
  const { store, schema, policy } = await accessFor({
    tenantId: ws.tenantId,
    user: { id: userId },
    features,
    db: ws.db,
    actor,
  });
  return {
    db: ws.db,
    store,
    access: { schema, policy },
    actor,
    features,
    lang: options.lang ?? 'en',
    canRemoveAny: options.canRemoveAny ?? false,
    people: options.people,
  };
}
