import type { stripeClient } from './billing/index.ts';

export { type AppDeps, createApp } from './app.ts';
export { DEFAULT_GRACE_DAYS, daysLeft, lockAtOf } from './billing/grace.ts';
export { createStripeClient, customerOfTenant, stripeClient } from './billing/index.ts';
export { brandingOf, type TenantBranding } from './branding.ts';
export { JOB_MESSAGE_WITHHELD, registerServerJobs, withholdJobMessage } from './jobs/index.ts';
export type {
  AppEnv,
  HostInfo,
  RequestContext,
  TenantContext,
  TenantInfo,
  UserInfo,
} from './middleware/context.ts';
export { tenantContext, tenantOf } from './middleware/context.ts';
export { procedures } from './procedures/index.ts';
export {
  ProvisionError,
  type Provisioned,
  type ProvisionOptions,
  type ProvisionRefusal,
  provision,
} from './provision.ts';
export {
  type CronDrain,
  type CronDrainSummary,
  DRAIN_BUDGET_MS,
  givenSecret,
  secretMatches,
} from './routes/cron.ts';
export type { RouteModule } from './routes/index.ts';
export { routes } from './routes/index.ts';

/** The Stripe client of the product (`@erp/server-admin` uses this type: it has no `stripe` dependency). */
export type StripeClient = ReturnType<typeof stripeClient>;
