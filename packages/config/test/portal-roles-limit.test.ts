// T20BS06a (design part 20, 2.10): the most portal roles one portal user may hold, a limit of the
// plan or of a staff override that `portalUsers.invite` and `.update` ask.
import { describe, expect, it } from 'vitest';
import {
  PORTAL_ROLES_PER_USER_DEFAULT,
  PORTAL_ROLES_PER_USER_KEY,
  portalRolesPerUserLimit,
} from '../src/index.ts';

describe('portalRolesPerUserLimit', () => {
  it('is 20 by default, takes a whole number of 0 or more and ignores anything else', () => {
    expect(PORTAL_ROLES_PER_USER_KEY).toBe('portal.rolesPerUser');
    expect(PORTAL_ROLES_PER_USER_DEFAULT).toBe(20);
    expect(portalRolesPerUserLimit(undefined)).toBe(20);
    expect(portalRolesPerUserLimit({ 'roles.perUser': 3 })).toBe(20);
    for (const good of [0, 1, 3, 500]) {
      expect(portalRolesPerUserLimit({ 'portal.rolesPerUser': good })).toBe(good);
    }
    for (const bad of [-1, 2.5, Number.NaN, Number.POSITIVE_INFINITY, '5' as never]) {
      expect(portalRolesPerUserLimit({ 'portal.rolesPerUser': bad })).toBe(20);
    }
  });
});
