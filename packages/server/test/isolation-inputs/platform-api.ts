// Isolation inputs of the functions of schema `platform_api` that `erp_client` may execute
// (tenancy.md §3). Each argument that carries an id is swapped for ids of tenant B, among them
// its member, invitation and subscription ids, which name no tenant, signup or host anywhere.
import { newId } from '@erp/db/id';
import type { IdKind, PlatformInputs } from './types.ts';

/** Ids of tenant B that are not ids of the argument's kind: they must reach nothing. */
const FOREIGN: IdKind[] = ['memberRowId', 'invitationId', 'subscriptionId'];

export const functions: PlatformInputs = {
  resolve_host: {
    args: [{ type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] }],
    // A hostname is public: it resolves to its tenant for anyone (the sign-in page needs it).
    trusted: ['host'],
  },
  tenant_runtime: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  template_version: {
    args: [
      {
        type: 'uuid',
        value: (t) => t.sharedTypeId,
        id: 'sharedTypeId',
        swap: ['tenantId', ...FOREIGN],
      },
      { type: 'int', value: () => 1 },
    ],
  },
  latest_template: {
    args: [
      { type: 'text', value: (t) => t.subdomain, id: 'subdomain', swap: ['subdomain', ...FOREIGN] },
    ],
  },
  signup_create: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'text', value: () => `k1.${newId().slice(-12)}@example.test` },
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'text', value: () => 'K1 isolation' },
      { type: 'text', value: () => `k1p${newId().slice(-12)}` },
      { type: 'text', value: () => 'isolation' },
      { type: 'int', value: () => 1 },
    ],
  },
  signup_get: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: ['signupId', ...FOREIGN] },
    ],
    // The client app checks the signup's user itself (`signup.status`); the function trusts it.
    trusted: ['signupId'],
  },
  signup_mark_paid: {
    args: [{ type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN }],
  },
  provision_tenant: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'uuid', value: () => newId() },
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'text', value: () => `k1p${newId().slice(-12)}.erp.test` },
    ],
  },
  billing_set_past_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'timestamptz', value: () => null },
    ],
  },
  handoff_create: {
    args: [
      { type: 'uuid', value: (t) => t.ownerId },
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
    ],
  },
  handoff_redeem: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
  },
  branding_set: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'jsonb', value: () => ({ colors: { primary: '#123456' } }) },
    ],
  },
  usage_add: {
    args: [
      {
        type: 'jsonb',
        value: (t) => [{ tenantId: t.tenantId, day: '2026-01-01', metric: 'k1.calls', value: 1 }],
        id: 'tenantId',
        swap: FOREIGN,
      },
    ],
  },
  funnel_track: {
    args: [
      { type: 'uuid', value: (t) => t.signupId, id: 'signupId', swap: FOREIGN },
      { type: 'uuid', value: () => null },
      { type: 'text', value: () => 'signup_started' },
    ],
  },
  sweep_tenants: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: FOREIGN },
      { type: 'int', value: () => 5 },
    ],
    // It lists active tenant ids after the given one, for scheduled jobs, whatever that id is.
    trusted: FOREIGN,
  },
  job_cursor_get: {
    args: [
      {
        type: 'text',
        value: (t) => `k1:${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  job_cursor_set: {
    args: [
      { type: 'text', value: (t) => `k1:${t.tenantId}`, id: 'tenantId', swap: FOREIGN },
      { type: 'text', value: () => 'k1' },
    ],
  },
  billing_event_once: {
    args: [{ type: 'text', value: (t) => t.subscriptionId, id: 'subscriptionId', swap: FOREIGN }],
    // Event ids are Stripe's and global: the first call with any id answers true.
    trusted: FOREIGN,
  },
  // Both take A's own host: it is reserved or taken, so a swapped tenant id (B's) still changes
  // nothing of B; `domain_activate` answers the custom domains of the tenant named, none for B.
  domain_request: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  domain_activate: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: (t) => t.host, id: 'host', swap: ['host', ...FOREIGN] },
    ],
  },
  // Tenant mail (T09CS01). The world plants for each tenant the verified sending domain
  // `k1-<subdomain>.example.test` and the noted send `k1-send-<tenant id>` (of its record).
  // The reading functions trust the tenant id, as tenant_runtime does (tenancy.md §3), and the
  // events route looks a provider id up only after the event's signature was checked.
  email_domains_of: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_domains_due: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_tenant_info: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
    ],
    trusted: ['tenantId'],
  },
  email_send_find: {
    args: [
      {
        type: 'text',
        value: (t) => `k1-send-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
    trusted: ['tenantId'],
  },
  // The writing ones. B's tenant id comes with A's planted domain: B cannot add it (DOMAIN_TAKEN)
  // and set and remove find no row of B's with that name. B's domain comes with A's tenant id:
  // taken, and not A's to set or remove. An id of B that names no tenant is refused (unknown
  // tenant) or names a domain no tenant of B holds (A may add, set or remove it as its own).
  email_domain_add: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
      { type: 'text', value: () => 'resend' },
    ],
  },
  email_domain_set: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
      { type: 'jsonb', value: () => ({ status: 'failed', provider_id: 'k1', records: [] }) },
    ],
  },
  email_domain_remove: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      {
        type: 'text',
        value: (t) => `k1-${t.subdomain}.example.test`,
        id: 'subdomain',
        swap: ['subdomain', ...FOREIGN],
      },
    ],
  },
  // With B's tenant id the provider id stays A's already noted one, so the note is ignored; with
  // B's provider id (`k1-send-<B's tenant id>`) under A's tenant id, that note is ignored too. The
  // prune that follows deletes only rows older than 30 days; the planted ones are new.
  email_send_note: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'uuid', value: (t) => t.recordId },
      {
        type: 'text',
        value: (t) => `k1-send-${t.tenantId}`,
        id: 'tenantId',
        swap: ['tenantId', ...FOREIGN],
      },
    ],
  },
  // A reason the table's check refuses: with B's tenant id the call fails and B stays unpaused
  // (a valid reason would pause B, which the function trusts the caller to name).
  email_tenant_pause: {
    args: [
      { type: 'uuid', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'text', value: () => 'k1_refused' },
    ],
  },
  // The reference rates take no tenant id and store public data only. A's tenant id rides in the
  // provider argument, which both refuse for anything but `ecb` (fx_rates_put: INVALID_BATCH,
  // fx_rates_on: UNKNOWN_PROVIDER), so each swap proves a call carrying B's id changes and
  // answers nothing of B. The valid calls are part 14 case 1 (isolation/part-14.test.ts).
  fx_rates_put: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'jsonb', value: () => [] },
    ],
  },
  fx_rates_on: {
    args: [
      { type: 'text', value: (t) => t.tenantId, id: 'tenantId', swap: ['tenantId', ...FOREIGN] },
      { type: 'date', value: () => '2026-01-02' },
    ],
  },
};
