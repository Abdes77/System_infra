// The staff member a workflow run names beside its starter (chain F repair F4; review R8 of
// repairs 8, L2). A support session acts as a person, so a staff id stands only beside a person:
// a run nobody started (a schedule, a webhook, a run as a role started by the system) names no
// staff member, whatever its caller hands over. `staffOf` is what the run's row and the audit rows
// of its start and of a skipped start take the staff id from.
import { describe, expect, it } from 'vitest';
import { staffOf } from '../../src/workflows/runs.ts';

const PERSON = '0190f800-0002-7000-8000-000000000001';
const STAFF = '0190f800-0002-7000-8000-000000000002';

describe('staffOf', () => {
  it('a person in a support session: the staff member', () => {
    expect(staffOf({ startedBy: PERSON, startedByStaff: STAFF })).toBe(STAFF);
  });

  it('a person in their own session: none', () => {
    expect(staffOf({ startedBy: PERSON, startedByStaff: null })).toBeNull();
    expect(staffOf({ startedBy: PERSON })).toBeNull();
  });

  it('nobody started the run: none, also when a staff id is handed over', () => {
    expect(staffOf({ startedBy: null, startedByStaff: STAFF })).toBeNull();
    expect(staffOf({ startedBy: null, startedByStaff: null })).toBeNull();
    expect(staffOf({ startedBy: null })).toBeNull();
  });
});
