// The makers of a `PersonalUser` (docs/design/part-47.md section 4): the only file beside tests
// that may import `personalUser` of `@erp/db`. Who holds a `PersonalUser` reads and writes that
// person's own things, and the database does not stop them: it separates tenants, not the users of
// one tenant. So each maker takes what its caller must already hold, has one reason to exist and
// one file that may import it:
//
// | Maker             | Why it may exist                                            | Its one importer |
// | ----------------- | ----------------------------------------------------------- | ---------------- |
// | `personalCaller`  | a request: the signed-in user, first line of each handler   | each `personal.` |
// |                   |                                                             | procedure        |
// | `personalReader`  | the answer of `config.resolved`: the signed-in user         | load.ts, TUP5S05 |
// | `sweepUser`       | the daily sweep goes through a tenant's rows, user by user  | sweep.ts         |
// | `forgetUser`      | a person who left, or is erased, is deleted whole           | forget.ts        |
// | `sharedPageOwner` | a shared page is its owner's: read once the share was found | nobody yet, TUP4 |
// | `resetUser`       | an admin sets a member's layout back, and reads nothing     | nobody yet, TUP1 |
// | `exportUser`      | the staff side's export of what the workspace holds         | nobody yet, TUP2 |
//
// The first two judge by themselves, with the rules of caller.ts, and take nothing but the request's
// context: the user is the one of its session, never one a request names. Of the other five the
// importers are files of this folder until a track adds its own; TUP5S08's check holds each maker
// to its one file. None of the five looks into the database or judges a right: that the row was
// read, the share found or the admin's right checked is the caller's part, and the ids never come
// from a request's input, but for the member an admin with that right names to `resetUser`.
//
// **A new maker, or a new importer of one, needs an independent review.**
//
// The statements of the part that do not go by one user stand in this file too, each with its
// reason beside it: the sweep's walk through `personal_users` and its stamp of `swept_at` there; a
// grantee's search in `personal_page_shares` and the deletion of the rows made **to** a person who
// is forgotten; `openShares`' test that the page of a share exists (it selects the id alone).
import { type PersonalUser, personalUser } from '@erp/db';
import type { RequestContext, TenantContext } from '../middleware/context.ts';
import {
  type AllowedParts,
  callingMember,
  logReaderFailed,
  type PersonalCallKind,
  type PersonalCallPart,
  readingMember,
} from './caller.ts';

/**
 * The user of a request, who may do `kind` with `part`: the first line of every procedure of the
 * group `personal`. Else it throws an error of the contract that says no reason: `FORBIDDEN` for
 * whoever is no member of the tenant (an API key too), for every preview and for a change in a
 * support session; `NOT_FOUND` when the feature, the stop, the tenant's setting or its list
 * `off_for` switches the part off. A read of the settings that fails is thrown. In a support
 * session the user is the member, never the staff member.
 */
export async function personalCaller(
  ctx: RequestContext,
  kind: PersonalCallKind,
  part: PersonalCallPart,
): Promise<PersonalUser> {
  const { tenant, user } = await callingMember(ctx, kind, part);
  return personalUser(tenant.id, user.id);
}

/**
 * The user whose layer the answer of `config.resolved` carries, with what of it is on (`can`), so
 * that the loader asks once. It never throws. Null for a preview, for whoever is no member (a
 * visitor of the portal, an API key), for a member in `off_for` and when nothing is on; also when
 * the settings cannot be read, which is logged.
 */
export async function personalReader(
  ctx: RequestContext,
): Promise<{ who: PersonalUser; can: AllowedParts } | null> {
  try {
    const found = await readingMember(ctx);
    if (found === null) return null;
    const { member, can } = found;
    return { who: personalUser(member.tenant.id, member.user.id), can };
  } catch (error) {
    logReaderFailed(ctx, error);
    return null;
  }
}

/** The user of a row the sweep's walk read from the tenant's `personal_users`. */
export function sweepUser(row: { tenantId: string; userId: string }): PersonalUser {
  return personalUser(row.tenantId, row.userId);
}

/** The person `forgetPersonal` deletes: no member any more, or erased. */
export function forgetUser(tenantId: string, userId: string): PersonalUser {
  return personalUser(tenantId, userId);
}

/** The owner of a shared page, from the row of a share that was found for the person who asks. */
export function sharedPageOwner(share: { tenantId: string; ownerId: string }): PersonalUser {
  return personalUser(share.tenantId, share.ownerId);
}

/**
 * The member whose layout an admin sets back. The tenant is the context's, never a parameter; the
 * caller has checked the admin's right. For the reset alone: it answers nothing of the member's.
 */
export function resetUser(ctx: TenantContext, userId: string): PersonalUser {
  return personalUser(ctx.tenant.id, userId);
}

/** A user whose own things the staff side exports with the rest of the tenant. */
export function exportUser(tenantId: string, userId: string): PersonalUser {
  return personalUser(tenantId, userId);
}
