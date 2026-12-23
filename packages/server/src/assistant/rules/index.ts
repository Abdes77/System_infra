// Every row of the assistant (docs/HOWTO.md, "Tell the assistant about a new procedure"). A group
// file that is not imported here does not count: the check reports its procedures as without a row.
import './approvals.ts';
import './comments.ts';
import './records.ts';
import './workflows.ts';

export { allRules, defineRules, ruleOf } from './registry.ts';
export type {
  ActionClass,
  ActionRule,
  CardOf,
  CardRow,
  CardValue,
  CoversOf,
  Grounds,
  Permit,
} from './types.ts';
