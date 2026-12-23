// Every row of the assistant (docs/HOWTO.md, "Tell the assistant about a new procedure"). A group
// file that is not imported here does not count: the check reports its procedures as without a row.
import './ai.ts';
import './aiBuilder.ts';
import './approvals.ts';
import './billing.ts';
import './branding.ts';
import './builder.ts';
import './changes.ts';
import './comments.ts';
import './config.ts';
import './connections.ts';
import './design.ts';
import './device.ts';
import './domains.ts';
import './emailDomains.ts';
import './emailLog.ts';
import './emailSenders.ts';
import './emailSettings.ts';
import './emailSuppressions.ts';
import './files.ts';
import './formulas.ts';
import './inbox.ts';
import './knowledge.ts';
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
