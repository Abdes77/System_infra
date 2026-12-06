// @erp/records/system: the policy that allows everything (docs/contracts/records.md §3.5). Only
// the files listed in docs/contracts/permissions.md may import it.
import type { AccessPolicy } from './contract.ts';
import { notBuilt } from './pending.ts';

export function systemPolicy(): AccessPolicy {
  throw notBuilt('systemPolicy', 'S020');
}
