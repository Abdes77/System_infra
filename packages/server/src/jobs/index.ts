// The jobs of the product API (docs/design/part-02.md sections 2.8 and 10). One file per job goes
// beside this one and is listed in `registerServerJobs()`. Every entry of `outboxHandlers`
// (`../cron.ts`) becomes the job `on.<key>` on queue `interactive`, called with the argument of
// docs/contracts/tenancy.md §5.4, so a handler written before or after the queue runs unchanged.
import { takeTenantWorkOver } from '@erp/db';
import { configureJobs, nameJobAccounts, nameJobDropped, registerOutboxHandlers } from '@erp/jobs';
import { registerFundsJobs } from '../advertising/funds/index.ts';
import { registerAutomationsResultsJob } from '../automations/results-job.ts';
import { outboxHandlers } from '../cron.ts';
import { registerExperimentsTenantTickJob } from '../experiments/tenant-tick.ts';
import { registerInboxJobs } from '../inbox/jobs.ts';
import { INBOX_SEND_JOB } from '../inbox/outbound.ts';
import { endUnsent } from '../inbox/send/unsent.ts';
import { registerIntakeJobs } from '../intake/jobs.ts';
import { registerInvoicingJobs } from '../invoicing/jobs.ts';
import { registerKnowledgeJobs } from '../knowledge/jobs.ts';
import { over } from '../limits/mode.ts';
import { reportError } from '../middleware/report.ts';
import { registerScheduleJobs } from '../schedule/jobs.ts';
import { cutForSender } from '../share/cut.ts';
import { defineScreensShareSend } from '../share/send.ts';
import { registerSiteEntryCleanJobs } from '../sites/entries/clean-job.ts';
import { registerSiteEntryJobs } from '../sites/entries/job.ts';
import { registerSiteEntryTellJob } from '../sites/entries/tell.ts';
import { registerSitesJobs } from '../sites/jobs.ts';
import { registerSiteLookJob } from '../sites/look-job.ts';
import { registerSites } from '../sites/register.ts';
import { registerSiteStateJobs } from '../sites/state-job.ts';
import { registerSiteTellJob } from '../sites/tell-job.ts';
import { registerPaymentJobs } from '../tenant-payments/jobs.ts';
import { registerWebhookJobs } from '../webhooks/jobs.ts';
import { registerWorkflowJobs } from '../workflows/index.ts';
import { SERVER_JOB_ACCOUNTS } from './accounts.ts';
import { registerAiConversationsExpireJob } from './ai-conversations-expire.ts';
import { registerApiKeysAuditJob } from './api-keys-audit.ts';
import { registerAssistantFilesSweepJob } from './assistant-files-sweep.ts';
import { registerAssistantTurnsExpireJob } from './assistant-turns-expire.ts';
import { registerBillingNoticeJob } from './billing-notice.ts';
import { registerBillingPriceNoticeJob } from './billing-price-notice.ts';
import { registerCommentsNotifyJob } from './comments-notify.ts';
import { registerConnectionsOAuthRefreshJob } from './connections-oauth-refresh.ts';
import { registerFileJobs } from './file-jobs.ts';
import { registerFormulaRecalcJob } from './formula-recalc.ts';
import { registerFormulaRecomputeJob } from './formula-recompute.ts';
import { registerFormulaReconcileJob } from './formula-reconcile.ts';
import { registerImportSchedulesArmJob } from './import-schedules-arm.ts';
import { registerImportSchedulesFireJob } from './import-schedules-fire.ts';
import { registerInvitationEmailJob } from './invitation-email.ts';
import { registerLifecycleSweepJob } from './lifecycle-sweep.ts';
import { registerLimitsMeasureJob } from './limits-measure.ts';
import { registerNotificationsCleanupJob } from './notifications-cleanup.ts';
import { registerNotificationsDeliverJob } from './notifications-deliver.ts';
import { registerNotificationsDigestJob } from './notifications-digest.ts';
import { registerPersonalSweepJob } from './personal-sweep.ts';
import { registerPrintOutputsCleanupJob } from './print-outputs-cleanup.ts';
import { registerPrintRenderJob } from './print-render.ts';
import { registerRecordJobs } from './record-jobs.ts';
import { registerRecordCountsJob } from './records-counts.ts';
import { registerRecordsImportJob } from './records-import.ts';
import { registerRecordsImportSweepJob } from './records-import-sweep.ts';
import { registerRecordIndexFillJob } from './records-index-fill.ts';
import { registerReportsExportJobs } from './reports-export.ts';
import { registerScreensShareExpireJob } from './screens-share-expire.ts';
import { registerSsoDomainsRecheckJob } from './sso-domains-recheck.ts';
import { registerTotalsCheckJob } from './totals-check.ts';
import { registerTotalsPlanJob } from './totals-plan.ts';
import { registerTotalsSyncJob } from './totals-sync.ts';
import { registerVoiceRecordingsSweepJob } from './voice-recordings-sweep.ts';

/** The message every job failure and every drain error keeps in place of the error's text. */
export const JOB_MESSAGE_WITHHELD = 'error message withheld';

/**
 * The scrubber of job failure messages: it keeps no text of the error. A handler's error may
 * hold a field value of its tenant, which no pattern tells from other text (`scrubSecrets` takes
 * out addresses, tokens and keys only), and the message would be kept in `jobs.failures`, in the
 * queue's job row and in log lines that staff read (T02A attack 5). The error's code is kept.
 */
export function withholdJobMessage(_text: string): string {
  return JOB_MESSAGE_WITHHELD;
}

/**
 * After each job run: what the tenant's cap on database work counted in observe since the last
 * time is added for the tenant and today as `over.db.concurrent` (design part 6, 2.9 and 2.10).
 */
export async function overAfterRun(tenantId: string): Promise<void> {
  const count = takeTenantWorkOver(tenantId);
  if (count > 0) await over({ tenantId }, 'db.concurrent', count);
}

/**
 * Registers the product's jobs in this process and sets the scrubber of failure messages, the
 * one error reporter and the hook after each run (`overAfterRun`). Safe to call again: a key of
 * `outboxHandlers` registered before with the same function is skipped, and one added since is
 * registered. A job defined here later is defined only when
 * `jobByName(name)` does not know it yet, so this stays true.
 */
export function registerServerJobs(): void {
  configureJobs({ scrub: withholdJobMessage, report: reportError, afterRun: overAfterRun });
  nameJobAccounts(SERVER_JOB_ACCOUNTS);
  // `inbox.send` is not changed for it (track TINB4 owns the file): its `dropped` is named here.
  nameJobDropped({ [INBOX_SEND_JOB]: endUnsent });
  registerInvitationEmailJob();
  registerBillingNoticeJob();
  registerBillingPriceNoticeJob();
  registerRecordCountsJob();
  registerLimitsMeasureJob();
  registerRecordIndexFillJob();
  registerRecordJobs();
  registerRecordsImportJob();
  registerRecordsImportSweepJob();
  registerImportSchedulesFireJob();
  registerImportSchedulesArmJob();
  registerFileJobs();
  registerAssistantFilesSweepJob();
  registerAssistantTurnsExpireJob();
  registerNotificationsDeliverJob();
  registerNotificationsDigestJob();
  registerNotificationsCleanupJob();
  registerWorkflowJobs();
  registerInboxJobs();
  registerScheduleJobs();
  registerKnowledgeJobs();
  registerInvoicingJobs();
  registerCommentsNotifyJob();
  registerFormulaReconcileJob();
  registerFormulaRecalcJob();
  registerFormulaRecomputeJob();
  registerPrintRenderJob();
  registerPrintOutputsCleanupJob();
  registerReportsExportJobs();
  registerConnectionsOAuthRefreshJob();
  registerLifecycleSweepJob();
  registerFundsJobs();
  registerIntakeJobs();
  registerAutomationsResultsJob();
  registerAiConversationsExpireJob();
  registerPersonalSweepJob();
  registerExperimentsTenantTickJob();
  registerApiKeysAuditJob();
  registerSsoDomainsRecheckJob();
  registerWebhookJobs();
  registerPaymentJobs();
  registerTotalsSyncJob();
  registerTotalsCheckJob();
  registerTotalsPlanJob();
  registerVoiceRecordingsSweepJob();
  defineScreensShareSend({ cut: cutForSender });
  registerScreensShareExpireJob();
  registerSites();
  registerSitesJobs();
  registerSiteEntryJobs();
  registerSiteEntryCleanJobs();
  registerSiteEntryTellJob();
  registerSiteStateJobs();
  registerSiteLookJob();
  registerSiteTellJob();
  registerOutboxHandlers(outboxHandlers);
}
