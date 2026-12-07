// K1, the client database role: its real privileges equal the contract's list exactly
// (client-role.allow.json plus client-role.extras.json). The frozen client-role test refuses a
// privilege that is not listed; this one also refuses a listed privilege that does not exist, so
// the list can never claim less than the role holds nor promise what it does not.
import './faults.ts';
import { expect, it } from 'vitest';
import { listedPrivileges, realPrivileges } from './privileges.ts';

it('client role: the privileges of erp_client equal the allow list plus the extras, exactly', async () => {
  const real = new Set(await realPrivileges());
  const listed = new Set(listedPrivileges());
  expect([...real].filter((p) => !listed.has(p)).sort(), 'held but not listed').toEqual([]);
  expect([...listed].filter((p) => !real.has(p)).sort(), 'listed but not held').toEqual([]);
});
