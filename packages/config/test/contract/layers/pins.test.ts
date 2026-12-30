// configuration.md §3.1, §7.16: `pinIssues` of `@erp/config` against the frozen cases.
import { pinIssues } from '../../../src/index.ts';
import { describePinIssues } from './pins-cases.ts';

describePinIssues(pinIssues);
