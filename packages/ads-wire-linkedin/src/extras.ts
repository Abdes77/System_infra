// Q41.1586: what LinkedIn's binding needs beyond the shared contract. These stand beside `wire`, so
// the contract, `wire.operations` and `accountOf` stay as they are.
import { setGroupTotal } from './group-budget.ts';
import { readState, setRun } from './run.ts';

export const linkedinAds = Object.freeze({ readState, setRun, setGroupTotal });
