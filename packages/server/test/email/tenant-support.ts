// Shared set-up of the tenant path tests (T09CS05): tenants from `seedTenant`, limits through
// `platform.tenant_overrides.limits`, domains through the T09CS01 functions, rows of the tenant
// email tables written and read inside the tenant's context, and a fresh fake inbox per test.
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { platformApi, type UsageItem } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant, withConn } from '@erp/db/testing';
import { vi } from 'vitest';
import { heldConn } from '../../../db/test/held-conn.ts';
import { addressHash } from '../../src/email/hash.ts';
import { seedTenant } from '../../src/testing.ts';

export const RUN = newId().replaceAll('-', '').slice(-10);
let seq = 0;

/** A tenant of its own, with one owner. */
export async function tenant(label: string): Promise<{ tenantId: string; subdomain: string }> {
  seq += 1;
  const subdomain = `em${label}${RUN}${seq}`.toLowerCase().slice(0, 40);
  const t = await seedTenant({
    subdomain,
    plan: 'email-test',
    users: [`owner-${subdomain}@example.test`],
  });
  return { tenantId: t.tenantId, subdomain: t.subdomain };
}

/** Removes a tenant's email rows on both sides and its tenant rows. */
export async function dropTenant(tenantId: string | undefined): Promise<void> {
  if (!tenantId) return;
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['email_sends', 'email_domains', 'email_tenant_state']) {
      await c.query(`delete from platform.${table} where tenant_id = $1::uuid`, [tenantId]);
    }
  });
  await purgeTenant(tenantId);
}

/** Kept open between the changes: many cases set limits, and opening one costs more. */
const migrator = heldConn('migrator', 'platform');

/** Sets members of the tenant's override limits (`platform.tenant_overrides.limits`); null takes one out. */
export async function setLimits(
  tenantId: string,
  limits: Record<string, number | null>,
): Promise<void> {
  await migrator.run((c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, limits) values ($1, jsonb_strip_nulls($2::jsonb))
       on conflict (tenant_id) do update
         set limits = jsonb_strip_nulls(platform.tenant_overrides.limits || $2::jsonb)`,
      [tenantId, JSON.stringify(limits)],
    ),
  );
}

/** A sending domain of the tenant with the given status. */
export async function domainOf(
  tenantId: string,
  domain: string,
  status: 'pending' | 'verified' | 'failed',
): Promise<void> {
  await platformApi().email_domain_add(tenantId, domain, 'fake');
  if (status !== 'pending') {
    await platformApi().email_domain_set(tenantId, domain, {
      status,
      ...(status === 'verified' ? { verifiedAt: new Date() } : { failedSince: new Date() }),
    });
  }
}

/** Runs statements inside the tenant's context; `write` commits, otherwise rolls back. */
export async function inTenant<T>(
  tenantId: string,
  fn: (q: (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
  write = false,
): Promise<T> {
  return withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    try {
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const out = await fn((text, params = []) => c.query(text, params));
      await c.query(write ? 'commit' : 'rollback');
      return out;
    } catch (error) {
      await c.query('rollback');
      throw error;
    }
  });
}

/** A sender row of the tenant; its id. */
export async function addSender(
  tenantId: string,
  row: {
    localPart: string;
    domain: string;
    displayName: string;
    replyTo?: string | null;
    isDefault?: boolean;
  },
): Promise<string> {
  const id = newId();
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_senders
           (tenant_id, id, local_part, domain, display_name, reply_to, is_default)
         values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7)`,
        [
          tenantId,
          id,
          row.localPart,
          row.domain,
          row.displayName,
          row.replyTo ?? null,
          row.isDefault ?? false,
        ],
      ),
    true,
  );
  return id;
}

/** The tenant's reply address setting. */
export async function setReplyTo(tenantId: string, replyTo: string): Promise<void> {
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_settings (tenant_id, reply_to) values ($1::uuid, $2)
         on conflict (tenant_id) do update set reply_to = excluded.reply_to`,
        [tenantId, replyTo],
      ),
    true,
  );
}

/** Suppresses an address for the tenant, by its fingerprint. */
export async function suppress(tenantId: string, address: string): Promise<void> {
  await inTenant(
    tenantId,
    (q) =>
      q(
        `insert into tenant.email_suppressions (tenant_id, address_hash, reason)
         values ($1::uuid, $2, 'manual')`,
        [tenantId, addressHash(tenantId, address)],
      ),
    true,
  );
}

/** Every `email_messages` row of the tenant, oldest first. */
export function messageRows(tenantId: string): Promise<Record<string, unknown>[]> {
  return inTenant(tenantId, (q) =>
    q(`select * from tenant.email_messages where tenant_id = $1::uuid order by created_at, id`, [
      tenantId,
    ]),
  );
}

/** A fresh address. */
export const address = (label = 'to'): string => `${label}-${newId()}@example.test`;

/** A message body that no row may hold. */
export const content = (to: string) => ({
  to,
  subject: `Subject ${RUN} secret-subject`,
  html: `<p>Body ${RUN} secret-html</p>`,
  text: `Body ${RUN} secret-text`,
});

/** A usage writer that only records its calls. */
export const usageSpy = () => vi.fn(async (_batch: UsageItem[]) => {});

const savedEnv: Record<string, string | undefined> = {};
const ENV = [
  'RESEND_API_KEY',
  'FAKE_INBOX_DIR',
  'EMAIL_FROM',
  'FALLBACK_EMAIL_DOMAIN',
  'PLATFORM_NAME',
];

/** A fresh fake inbox, EMAIL_FROM set, no fallback domain or platform name. */
export async function freshEnv(): Promise<void> {
  for (const name of ENV) savedEnv[name] = process.env[name];
  vi.stubEnv('RESEND_API_KEY', undefined);
  vi.stubEnv('FALLBACK_EMAIL_DOMAIN', undefined);
  vi.stubEnv('PLATFORM_NAME', undefined);
  vi.stubEnv('EMAIL_FROM', 'Platform <platform@example.test>');
  vi.stubEnv('FAKE_INBOX_DIR', await mkdtemp(join(tmpdir(), 'inbox-tenant-')));
}

export function restoreEnv(): void {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  for (const name of ENV) {
    const value = savedEnv[name];
    vi.stubEnv(name, value);
  }
}
