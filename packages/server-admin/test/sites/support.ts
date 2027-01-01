// What the tests of `staff.sites.*` (TWS12S02) share: staff members, companies with websites, and the
// traces a call leaves. The websites are made through the store of TWS1 and its test helpers.
import { AUDIT_LOG_SOURCE, getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { approveVersion, readSite } from '@erp/server/sites';
import { expect } from 'vitest';
import { emptySite, person, rowsOf, save } from '../../../server/test/sites/store-support.ts';
import { platformSql, setFeatures } from '../../../server/test/sites/support.ts';
import { adminTestApp } from '../../src/testing.ts';

export const LIST = 'staff.sites.list';
export const GET = 'staff.sites.get';
export const STOP = 'staff.sites.stop';
export const END_STOP = 'staff.sites.endStop';
export const LOOK = 'staff.sites.look';
export const CLEAR = 'staff.sites.clear';
export const REPORTS_LIST = 'staff.sites.reports.list';
export const REPORTS_CLOSE = 'staff.sites.reports.close';
export const BUILD = 'staff.sites.build';
export const GET_SWITCH = 'staff.sites.getSwitch';
export const SWITCH = 'staff.sites.switch';
export const GIVE_MAIN = 'staff.sites.giveMainDomain';

export const NOT_FOUND = { status: 404, data: { code: 'NOT_FOUND' } };
export const FORBIDDEN = { status: 403, data: { code: 'FORBIDDEN' } };
export const conflict = (reason: string) => ({
  status: 409,
  data: { code: 'CONFLICT', data: { reason } },
});
export const invalid = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});

/**
 * A new staff member: of a seeded role, or of a role of its own that holds just `permissions`. Signed
 * in just now, unless `signedInAt` says when; null for a session that does not say it.
 */
export function member(
  roleKey: string,
  permissions?: readonly string[],
  signedInAt: Date | null = new Date(),
) {
  const staffId = newId();
  const app = adminTestApp({
    session: { staffId, roleKey, secondFactor: true, ...(signedInAt ? { signedInAt } : {}) },
    ...(permissions ? { rolePermissions: () => permissions } : {}),
  });
  return {
    staffId,
    call: app.call,
    /** The staff audit rows of this person, oldest first. */
    audit: () =>
      platformSql(
        `select action, target, detail from platform.staff_audit
          where staff_id = $1::uuid order by at, id`,
        [staffId],
      ) as Promise<{ action: string; target: string; detail: Record<string, unknown> }[]>,
  };
}
export type Member = ReturnType<typeof member>;

/** The answer of a call that must succeed. */
export async function answer<T>(
  who: Pick<Member, 'call'>,
  procedure: string,
  input?: unknown,
): Promise<T> {
  const res = await who.call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

const made: TestTenant[] = [];
/** A company that may have websites; gone after `removeCompanies`. */
export async function company(): Promise<TestTenant> {
  const one = await createTestTenant();
  made.push(one);
  await setFeatures(one.tenantId, { core: true, 'sites.core': true });
  return one;
}
export async function removeCompanies(): Promise<void> {
  const mine = made.splice(0);
  const ids = mine.map((one) => one.tenantId);
  for (const table of [
    ...['site_measures', 'site_reports', 'site_states', 'site_domains'],
    'tenant_operations',
  ]) {
    await platformSql(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
  }
  for (const id of ids) await purgeTenant(id);
}

/** Counts the documents. No ids: the real look takes one in some 2,000 for the name of a brand. */
let documents = 1_000;
/** A person's yes to go live with a new version; the site must not be stopped. */
export async function goLive(one: TestTenant, siteId: string, who = person()) {
  documents += 1;
  const version = await save(one, siteId, documents);
  const db = getTenantDb(one.tenantId);
  const { rev } = await readSite(db, siteId);
  const { approvalId } = await approveVersion(db, who, {
    siteId,
    versionId: version.versionId,
    sha256: version.sha256,
    purpose: 'go_live',
    expectedRev: rev,
  });
  return { ...version, approvalId };
}
/** A website with `versions` versions that all were online; the last one is. */
export async function liveSite(one: TestTenant, versions = 1): Promise<string> {
  const siteId = await emptySite(one);
  for (let n = 0; n < versions; n += 1) await goLive(one, siteId);
  return siteId;
}

/** The rows of access in the company's own log, oldest first. */
export const accessOf = (one: TestTenant) =>
  rowsOf<{ action: string; staff: string; detail: unknown }>(
    one,
    `select a.action, a.actor_staff_id::text as staff, a.detail from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.action like 'staff\\_access.%' order by a.at, a.id`,
    [one.tenantId],
  );
