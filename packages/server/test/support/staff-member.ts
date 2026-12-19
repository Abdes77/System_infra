// A staff member a test's `support` hand-off can name. Since T12GS01 the tenant host redeems a
// support hand-off only while its staff member exists, is not disabled and holds `support.signin`
// (`platform_api.handoff_staff_allowed`), so a hand-off a test writes by hand names a real
// `staff."user"` row of the seeded `support` role (which holds `support.signin`).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

/**
 * Makes sure a staff user with id `staffId` exists (role `support`, active) and returns the id. A
 * row that exists already is left as it is.
 */
export async function supportStaffMember(staffId: string = newId()): Promise<string> {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into staff."user" (id, name, email, role_key)
       values ($1::uuid, $2, $3, 'support')
       on conflict (id) do nothing`,
      [staffId, `Test staff ${staffId.slice(-6)}`, `${staffId}@staff.test`],
    ),
  );
  return staffId;
}
