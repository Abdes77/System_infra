// Shared by the frozen configuration tests of this folder and of packages/server-admin/test/contract.
// Frozen with them. Fixtures, ids, published template versions written with raw SQL as erp_admin
// (so the tenant store is tested without the template store), test tenants and their traces.
import { readFileSync } from 'node:fs';
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { expect } from 'vitest';
import { inTenant } from '../../../db/test/contract/support.ts';
import type { ConfigDoc, Pin } from '../../src/contract.ts';
import { commitVersion } from '../../src/server/index.ts';

/** The ids of the fixtures of packages/config/fixtures/v1: `id('402')` is the page deal_list. */
export const id = (n: string): string => `0190f100-0000-7000-8000-${n.padStart(12, '0')}`;
/** Template ids of the fixtures. */
export const CRM = id('a001');
export const NAV = id('a002');

export interface TemplateFixture {
  about: string;
  templateId: string;
  version: number;
  doc: ConfigDoc;
}
export interface TenantFixture {
  about: string;
  on: string[];
  doc: ConfigDoc;
}
export const FIXTURES = new URL('../../fixtures/', import.meta.url);
/** A fresh copy of `fixtures/v1/<name>.json`. */
export function fixture<T = TemplateFixture & TenantFixture>(name: string, folder = 'v1'): T {
  return JSON.parse(readFileSync(new URL(`${folder}/${name}.json`, FIXTURES), 'utf8')) as T;
}
export const docOf = (name: string): ConfigDoc => fixture(name).doc;
/** A template fixture as a layer. */
export function layerOf(name: string): { templateId: string; version: number; doc: ConfigDoc } {
  const { templateId, version, doc } = fixture<TemplateFixture>(name);
  return { templateId, version, doc };
}

export const USER = '0190f1aa-0000-7000-8000-000000000001';
export const STAFF = '0190f1aa-0000-7000-8000-000000000002';
export const userActor = { userId: USER, staffId: null, requestId: 'config-contract-user' };
export const staffActor = { userId: null, staffId: STAFF, requestId: 'config-contract-staff' };

/** Inserts one published template version as erp_admin with raw SQL; a row already there stays. */
export async function publishVersion(templateId: string, version: number, doc: unknown) {
  await withConn('admin', 'platform', async (conn) => {
    await conn.query(
      `insert into platform.templates (id, key, name) values ($1::uuid, $2, $3)
       on conflict do nothing`,
      // The whole id: two made at random that end alike would share a key, which is unique, and the
      // second template would not be stored.
      [templateId, `fx_${templateId}`, `Fixture ${templateId}`],
    );
    await conn.query(
      `insert into platform.template_versions (template_id, version, status, doc, published_at)
       values ($1::uuid, $2, 'published', $3::jsonb, now()) on conflict do nothing`,
      [templateId, version, JSON.stringify(doc)],
    );
  });
}
/** The template fixtures as published versions; the rows are the same in every run. */
export async function publishFixtures(...names: string[]): Promise<void> {
  for (const name of names) {
    const { templateId, version, doc } = fixture<TemplateFixture>(name);
    await publishVersion(templateId, version, doc);
  }
}

export interface Tenant extends TestTenant {
  db: TenantDb;
}
const created: string[] = [];
/**
 * A tenant with its platform rows and, unless `doc` is null, version 1 on `pins`, stored in
 * `storage` (1 whole documents, 2 rows per object).
 */
export async function tenantWith(
  doc: ConfigDoc | null,
  pins: Pin[] = [{ templateId: CRM, version: 1 }],
  storage: 1 | 2 = 1,
): Promise<Tenant> {
  const tenant = await createTestTenant();
  created.push(tenant.tenantId);
  const db = getTenantDb(tenant.tenantId);
  if (doc) {
    await commitVersion(db, staffActor, {
      source: 'provision',
      expectedVersion: null,
      pins,
      doc,
      storage,
    });
  }
  return { ...tenant, db };
}
/** For `afterAll`: deletes every tenant `tenantWith` created. */
export async function purgeTenants(): Promise<void> {
  for (const tenantId of created.splice(0)) await purgeTenant(tenantId);
}

/** As erp_admin with the tenant set. */
export const asAdmin = (t: TestTenant, text: string, params: unknown[] = []) =>
  inTenant('admin', t.target, t.tenantId, (c) => c.query(text, params));
/** What the writes of §7.3 left: the config audit rows and the outbox events, oldest first. */
export async function traceOf(t: TestTenant): Promise<{ audit: unknown[]; events: unknown[] }> {
  const audit = await asAdmin(
    t,
    `select action, actor_user_id::text as user, actor_staff_id::text as staff, detail::text
       from tenant.audit_log where object_kind = 'config' and object_id = $1 order by at, id`,
    [t.tenantId],
  );
  const events = await asAdmin(
    t,
    `select topic, payload::text from tenant.outbox where topic like 'config.%'
      order by created_at, id`,
  );
  return {
    audit: audit.map((r) => ({ ...r, detail: JSON.parse(String(r.detail)) })),
    events: events.map((r) => ({ topic: r.topic, payload: JSON.parse(String(r.payload)) })),
  };
}
/** The trace a write adds, given the trace before it. */
export async function addedTrace(t: TestTenant, before: { audit: unknown[]; events: unknown[] }) {
  const after = await traceOf(t);
  return {
    audit: after.audit.slice(before.audit.length),
    events: after.events.slice(before.events.length),
  };
}

/** `{ code, reason?, issues? }` of the error `fn` rejects with, issues as `{ path, code }`. */
export async function refusal(fn: () => unknown): Promise<unknown> {
  try {
    await fn();
  } catch (error) {
    const { code, reason, issues } = error as {
      code?: string;
      reason?: string;
      issues?: { path: string; code: string }[];
    };
    return {
      code,
      ...(reason === undefined ? {} : { reason }),
      ...(issues === undefined
        ? {}
        : { issues: issues.map((i) => ({ path: i.path, code: i.code })) }),
    };
  }
  return 'no error was thrown';
}
/** Expects `fn` to be refused as `expected` says, in the form `refusal` gives. */
export async function refuses(fn: () => unknown, expected: unknown): Promise<void> {
  expect(await refusal(fn), String(fn)).toEqual(expected);
}
/** The refusal of a `ValidationError` with these `[path, code]` issues. */
export const invalid = (...issues: [string, string][]) => ({
  code: 'VALIDATION',
  issues: issues.map(([path, code]) => ({ path, code })),
});
export const conflict = (reason: string) => ({ code: 'CONFLICT', reason });
/** An ISO date-time in UTC, as the stores answer them. */
export const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
