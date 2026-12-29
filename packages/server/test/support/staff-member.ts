// A staff member a test's `support` hand-off can name. Since T12GS01 the tenant host redeems a
// support hand-off only while its staff member exists, is not disabled and holds `support.signin`
// (`platform_api.handoff_staff_allowed`), so a hand-off a test writes by hand names a real
// `staff."user"` row of the seeded `support` role (which holds `support.signin`). A test file that
// makes one, here or through a helper, registers `afterAll(removeSupportStaff)`: the database is
// shared, and nobody who holds `support.signin` stays in it (staff-member.test.ts checks this).
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';

/** The staff users made and not removed yet (files that share a worker run one after another). */
const made: string[] = [];

/**
 * Makes sure a staff user with id `staffId` exists (role `support`, active) and returns the id. A
 * row that exists already is left as it is.
 */
export async function supportStaffMember(staffId: string = newId()): Promise<string> {
  const rows = await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into staff."user" (id, name, email, role_key)
       values ($1::uuid, $2, $3, 'support')
       on conflict (id) do nothing
       returning id`,
      [staffId, `Test staff ${staffId.slice(-6)}`, `${staffId}@staff.test`],
    ),
  );
  if (rows.length > 0) made.push(staffId);
  return staffId;
}

/** Removes the staff users `supportStaffMember` made since the last call. */
export async function removeSupportStaff(): Promise<void> {
  const ids = made.splice(0);
  if (ids.length === 0) return;
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from staff."user" where id = any($1::uuid[])', [ids]),
  );
}
