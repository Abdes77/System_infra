// What every job of the server does for an account that is not open: billing stage `restricted`
// (unpaid after the grace, or a trial that ended) or `shut` (`@erp/jobs` `account.ts`; review I,
// autobuild/reviews/chain-f/I-unpaid-accounts.md; docs/DECISIONS.md "Chain F repairs 5").
// The one list of the jobs defined before `defineJob` took `account`; a new job names its own at
// `defineJob` (check `job-account`), and `test/jobs/accounts.test.ts` fails for a registered job
// that names none and for a name here that no job has.
//
// - `records`: goes on in every stage.
// - `waits`: a schedule passes the tenant by; a job from an event comes again every hour until the
//   account is open, then does its work.
// - `drops`: a schedule passes the tenant by; a job from an event is recorded done without
//   running. Nothing of it is made up for later.
import type { JobAccount } from '@erp/jobs';

export const SERVER_JOB_ACCOUNTS: Readonly<Record<string, JobAccount>> = {
  // Billing and security mail always goes.
  'billing.notice': 'records',
  'sso.domains.recheck': 'records',
  // Messages of the company's customers are received and stored: they cannot be fetched later.
  'inbox.ingest': 'records',
  'inbox.media.fetch': 'records',
  'inbox.email.poll': 'records',
  'inbox.sweep': 'records',
  'inbox.routes.reconcile': 'records',
  // What happened outside is recorded: a booking made at Calendly, a scanner's verdict on a file.
  'schedule.calendly.sync': 'records',
  'schedule.holds.sweep': 'records',
  'files.scan': 'records',
  // Connections stay alive, so that paying restores them all.
  'connections.oauth.refresh': 'records',
  // Usage and limits are measured in every stage.
  'limits.measure': 'records',
  'api_keys.audit': 'records',
  // Derived values stay true to the records (the inbox still writes records).
  'records.counts': 'records',
  'records.index.fill': 'records',
  'records.links.apply': 'records',
  'records.unique.build': 'records',
  'records.number.fill': 'records',
  'records.fields.reconcile': 'records',
  'formula.recalc': 'records',
  'formula.recompute': 'records',
  'formula.reconcile': 'records',
  'totals.check': 'records',
  'totals.plan': 'records',
  'totals.sync': 'records',
  // Retention by date goes on (the owner's default, order of 25 December 2026).
  'lifecycle.sweep': 'records',
  'files.sweep': 'records',
  'assistant.files.sweep': 'records',
  'ai.conversations.expire': 'records',
  'notifications.cleanup': 'records',
  'print.outputs.cleanup': 'records',
  'records.commands.sweep': 'records',
  'records.import.sweep': 'records',
  'webhooks.cleanup': 'records',
  'workflows.cleanup': 'records',
  // Deletes who got which variant 30 days after a test ended, and writes index rows again: a
  // promise about personal data, kept for a shut account too (review R5, MUST 1). A later step
  // that applies a result must ask `accountOpen` itself (`experiments/tenant-tick.ts`).
  'experiments.tenant-tick': 'records',
  // Their own handlers ask the stage and wait or refuse there; the runner lets them through.
  'records.import': 'records',
  'workflows.arm': 'records',
  'workflows.fire': 'records',
  'workflows.trigger': 'records',
  'workflows.step': 'records',
  'workflows.escalate': 'records',
  'import_schedules.arm': 'records',
  'import_schedules.fire': 'records',
  'webhooks.fanout': 'records',
  'webhooks.deliver': 'records',
  'knowledge.extract': 'records',
  // A member who can still read asked for the file (no request comes from a shut account).
  'print.render': 'records',
  'reports.export.pdf': 'records',
  'reports.export.xlsx': 'records',

  // Wait until the account is open, then go on.
  // Only these two: a waiting event stays open in the outbox as long as the account is shut,
  // and an open row keeps its day's part of the outbox for every tenant (review R5, SHOULD 2).
  'auth.invitation.email': 'waits',
  'knowledge.crawl': 'waits',

  // Worth nothing later: an AI answer to an old message, its sending, an instant e-mail or push.
  // The summary's rows stay pending, so the first summary after the account opens holds them.
  'inbox.reply': 'drops',
  // Its `dropped` ends the message `failed` (`inbox/send/unsent.ts`): nothing sends it late.
  'inbox.send': 'drops',
  // A schedule finds the same work again, or it is news of an old comment: nothing waits open
  // in the outbox (review R5, SHOULD 2).
  'schedule.calendars.sync': 'drops',
  'inbox.whatsapp.templates.sync': 'drops',
  'comments.notify': 'drops',
  'notifications.deliver': 'drops',
  'notifications.digest': 'drops',
};
