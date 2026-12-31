// configuration.md §3.1, §7.16, §10.1: `pinIssues` and `pinsAfter` of `@erp/config` against the
// frozen cases.
import { pinIssues, pinsAfter } from '../../../src/index.ts';
import { describePinIssues, describePins } from './pins-cases.ts';

describePinIssues(pinIssues);
describePins(pinsAfter);
