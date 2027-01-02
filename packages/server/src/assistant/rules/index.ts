// Every row of the assistant (docs/HOWTO.md, "Tell the assistant about a new procedure"). A group
// file that is not imported here does not count: the check reports its procedures as without a row.
import './access.ts';
import './ai.ts';
import './aiBuilder.ts';
import './apiKeys.ts';
import './approvals.ts';
import './assistant.ts';
import './assistantFiles.ts';
import './audit.ts';
import './billing.ts';
import './branding.ts';
import './builder.ts';
import './changes.ts';
import './comments.ts';
import './config.ts';
import './connections.ts';
import './dataSources.ts';
import './design.ts';
import './device.ts';
import './domains.ts';
import './emailDomains.ts';
import './emailLog.ts';
import './emailSenders.ts';
import './emailSettings.ts';
import './emailSuppressions.ts';
import './files.ts';
import './finance.ts';
import './formulas.ts';
import './importSchedules.ts';
import './inbox.ts';
import './intake.ts';
import './invoicing.ts';
import './knowledge.ts';
import './limits.ts';
import './me.ts';
import './members.ts';
import './money.ts';
import './notifications.ts';
import './offline.ts';
import './org.ts';
import './payments.ts';
import './people.ts';
import './personal.ts';
import './portalDomains.ts';
import './portalLinks.ts';
import './portalSettings.ts';
import './portalUsers.ts';
import './print.ts';
import './publicApi.ts';
import './push.ts';
import './records.ts';
import './reports.ts';
import './schedule.ts';
import './screens.ts';
import './settings.ts';
import './shell.ts';
import './signin.ts';
import './signup.ts';
import './siteDomains.ts';
import './siteImages.ts';
import './siteVisitors.ts';
import './sites.ts';
import './staffAccess.ts';
import './tenants.ts';
import './views.ts';
import './voice.ts';
import './webhooks.ts';
import './workflowHooks.ts';
import './workflows.ts';

export { allRules, defineRules, ruleOf } from './registry.ts';
export type {
  ActionClass,
  ActionRule,
  CardOf,
  CardRow,
  CardTools,
  CardType,
  CardValue,
  CoversOf,
  Grounds,
  IdKind,
  IdMembers,
  Permit,
} from './types.ts';
