// The handlers of the tenant API. A later step adds its procedures here, next to these.
import { access } from './access.ts';
import { ai } from './ai.ts';
import { aiBuilder } from './ai-builder.ts';
import { apiKeys } from './api-keys.ts';
import { approvals } from './approvals.ts';
import { assistant } from './assistant.ts';
import { assistantFiles } from './assistant-files.ts';
import { audit } from './audit.ts';
import { billing } from './billing.ts';
import { branding } from './branding.ts';
import { builder } from './builder.ts';
import { changes } from './changes.ts';
import { comments } from './comments.ts';
import { config } from './config.ts';
import { connections } from './connections.ts';
import { csvProcedures } from './csv.ts';
import { dataSources } from './data-sources.ts';
import { design } from './design.ts';
import { device } from './device.ts';
import { domains } from './domains.ts';
import { emailDomains, emailLog, emailSenders, emailSettings, emailSuppressions } from './email.ts';
import { files } from './files.ts';
import { finance } from './finance.ts';
import { formulas } from './formulas.ts';
import { importSchedules } from './import-schedules.ts';
import { inbox } from './inbox.ts';
import { intake } from './intake/index.ts';
import { invoicing } from './invoicing.ts';
import { knowledge } from './knowledge.ts';
import { limits } from './limits.ts';
import { me } from './me.ts';
import { members } from './members.ts';
import { money } from './money.ts';
import { notifications } from './notifications.ts';
import { offline } from './offline.ts';
import { org } from './org.ts';
import { payments } from './payments.ts';
import { people } from './people.ts';
import { personal } from './personal/index.ts';
import { portalDomains } from './portal-domains.ts';
import { portalLinks } from './portal-links.ts';
import { portalSettings } from './portal-settings.ts';
import { portalUsers } from './portal-users.ts';
import { print } from './print.ts';
import { publicApi } from './public-api.ts';
import { publishing } from './publishing.ts';
import { push } from './push.ts';
import { records } from './records.ts';
import { uniqueProcedures } from './records-unique.ts';
import { reports } from './reports.ts';
import { schedule } from './schedule.ts';
import { screens } from './screens.ts';
import { sharedScreens } from './screens-shared.ts';
import { searchProcedures } from './search.ts';
import { serveProcedures } from './served.ts';
import { settings } from './settings.ts';
import { shell } from './shell.ts';
import { signin } from './signin.ts';
import { signinNetwork } from './signin-network.ts';
import { signinCompany } from './signin-sso.ts';
import { signup } from './signup.ts';
import { siteDomains } from './site-domains.ts';
import { siteEntries } from './site-entries.ts';
import { siteImages, sites } from './sites.ts';
import { staffAccess } from './staff-access.ts';
import { tenants } from './tenants.ts';
import { views } from './views/index.ts';
import { voice } from './voice.ts';
import { webhooks } from './webhooks.ts';
import { workflowHooks } from './workflow-hooks.ts';
import { workflows } from './workflows.ts';

export { impl } from './base.ts';
export const procedures = {
  access,
  ai,
  aiBuilder,
  apiKeys,
  screens: { ...screens, ...sharedScreens },
  approvals,
  assistant,
  audit,
  me,
  billing,
  branding,
  builder: { ...builder, ...publishing },
  changes,
  comments,
  config,
  connections,
  dataSources,
  importSchedules,
  domains,
  emailDomains,
  emailSenders,
  emailSettings,
  emailLog,
  emailSuppressions,
  device,
  design,
  offline,
  files,
  assistantFiles,
  formulas,
  inbox,
  invoicing,
  limits,
  schedule,
  knowledge,
  intake,
  records: { ...records, ...csvProcedures, ...searchProcedures, ...uniqueProcedures },
  members,
  money,
  finance,
  org,
  payments,
  people,
  personal,
  portalDomains,
  sites: { ...sites, entries: siteEntries },
  siteImages,
  siteDomains,
  portalLinks,
  portalSettings,
  portalUsers,
  print,
  publicApi,
  reports,
  settings,
  shell,
  notifications,
  push,
  signin: { ...signin, ...signinNetwork, ...signinCompany },
  signup,
  staffAccess,
  tenants,
  voice,
  workflows,
  workflowHooks,
  webhooks,
  views,
};

serveProcedures(procedures);
