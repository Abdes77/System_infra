// The makers of a `PersonalUser` (docs/design/part-47.md section 4): the only file beside tests
// that may import `personalUser` of `@erp/db`. Who holds a `PersonalUser` reads and writes that
// person's own things, and the database does not stop them: it separates tenants, not the users of
// one tenant. So each maker takes what its caller must already hold, has one reason to exist and
// one file that may import it:
//
// | Maker             | Why it may exist                                            | Its one importer |
// | ----------------- | ----------------------------------------------------------- | ---------------- |
// | `sweepUser`       | the daily sweep goes through a tenant's rows, user by user   | sweep.ts         |
// | `forgetUser`      | a person who left, or is erased, is deleted whole            | forget.ts        |
// | `sharedPageOwner` | a shared page is its owner's: read once the share was found  | nobody yet, TUP4 |
// | `resetUser`       | an admin sets a member's layout back, and reads nothing      | nobody yet, TUP1 |
// | `exportUser`      | the staff side's export of what the workspace holds          | nobody yet, TUP2 |
//
// The importers are files of this folder until a track adds its own; TUP5S08's check holds each
// maker to its one file. None of the five looks into the database or judges a right: that the row
// was read, the share found or the admin's right checked is the caller's part, and the ids never
// come from a request's input, but for the member an admin with that right names to `resetUser`.
//
// **A new maker, or a new importer of one, needs an independent review.**
//
// The statements of the part that do not go by one user stand in this file too, each with its
// reason beside it: the sweep's walk through `personal_users` and its stamp of `swept_at` there; a
// grantee's search in `personal_page_shares` and the deletion of the rows made **to** a person who
// is forgotten; `openShares`' test that the page of a share exists (it selects the id alone).
import { type PersonalUser, personalUser } from '@erp/db';
import type { TenantContext } from '../middleware/context.ts';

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
