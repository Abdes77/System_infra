// The staff members tests make (`staff-member.ts`) leave the shared test database again: the helper
// removes those it made, and every test file that makes one, itself or through a helper, registers
// `afterAll(removeSupportStaff)` (T12GS06b, review A SHOULD 4).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import { removeSupportStaff, supportStaffMember } from './staff-member.ts';

afterAll(removeSupportStaff);

const TESTS = new URL('../', import.meta.url).pathname;
/** A call that makes a staff member: the helper's, or one of the two helpers built on it. */
const MAKES =
  /\bsupportStaffMember\(|\bhandoffTicket\(\s*(?!'self')|\bsupportSession\((?=\s*app\b)/;
const REMOVES = /^afterAll\(removeSupportStaff\);$/m;

const staffRows = async (ids: string[]): Promise<number> =>
  (
    await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from staff."user" where id = any($1::uuid[])', [ids]),
    )
  ).length;

describe('the staff members of the tests', () => {
  it('are removed, and only those the helper made', async () => {
    const theirs = newId();
    const insert = `insert into staff."user" (id, name, email, role_key)
                    values ($1::uuid, 'Theirs', $2, 'support')`;
    await withConn('migrator', 'platform', (c) =>
      c.query(insert, [theirs, `${theirs}@staff.test`]),
    );
    try {
      const made = [await supportStaffMember(), await supportStaffMember(newId())];
      expect(await supportStaffMember(theirs)).toBe(theirs);
      expect(await staffRows([...made, theirs])).toBe(3);
      await removeSupportStaff();
      expect(await staffRows(made)).toBe(0);
      expect(await staffRows([theirs])).toBe(1);
      // Nothing left to remove: a second call does nothing.
      await removeSupportStaff();
      expect(await staffRows([theirs])).toBe(1);
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from staff."user" where id = $1::uuid', [theirs]),
      );
    }
  });

  it('every test file that makes one removes them at its end', () => {
    const makers = readdirSync(TESTS, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.test.ts'))
      .map((f) => ({
        file: relative(TESTS, join(TESTS, f)),
        text: readFileSync(join(TESTS, f), 'utf8'),
      }))
      .filter(({ text }) => MAKES.test(text));
    // The scan sees the direct calls and those through the helpers of `device` and `workspace`.
    const names = makers.map((m) => m.file);
    for (const known of [
      'procedures/audit.test.ts',
      'workspace/session.test.ts',
      'offline/devices.test.ts',
    ]) {
      expect(names).toContain(known);
    }
    expect(makers.filter(({ text }) => !REMOVES.test(text)).map((m) => m.file)).toEqual([]);
  });
});
