// What the tests of the store (step TWS1S07) share: documents to save, the people who act, and a
// judge of what is online that asks nothing of the store: it reads the rows as the migrator and
// hashes the stored document again.
import { createHash } from 'node:crypto';
import {
  type Actor,
  AUDIT_LOG_SOURCE,
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  type TestTenant,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { type SiteVersionOrigin, saveVersion } from '../../src/sites/index.ts';
import { siteStatement, tenantSql } from './support.ts';

export const person = (): Actor => ({ userId: newId(), staffId: null, requestId: `s-${newId()}` });
export const system = (): Actor => ({ userId: null, staffId: null, requestId: `s-${newId()}` });
export const staff = (): Actor => ({ userId: null, staffId: newId(), requestId: `s-${newId()}` });

type Tenant = Pick<TestTenant, 'tenantId' | 'target'>;

/**
 * The example without pictures, under a name of its own, so that every `n` has its own hash. Without
 * its forms: they need the feature `sites.forms`, and these tests save with no feature on. A document
 * with a form is in form-feature.test.ts.
 */
export function docOf(n: number | string): SiteDoc {
  const example = EXAMPLE_SITES.find((site) => site.imageIds.length === 0);
  if (!example) throw new Error('no example without pictures');
  const doc = structuredClone(example.doc);
  const pages = doc.pages.map((page) => ({
    ...page,
    sections: page.sections.filter(({ part }) => part !== 'form'),
  }));
  return { ...doc, pages, name: `Example Consulting ${n}` };
}

/** A site without a version. */
export async function emptySite(t: Tenant): Promise<string> {
  const siteId = newId();
  await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
  return siteId;
}

export const save = (
  t: Tenant,
  siteId: string,
  n: number | string,
  origin: SiteVersionOrigin = 'person',
) =>
  saveVersion(
    getTenantDb(t.tenantId),
    person(),
    { siteId, doc: docOf(n), origin, basedOn: null },
    [],
  );

/** Rows of the tenant, read past the store and past row security. */
export const rowsOf = <R extends Record<string, unknown>>(
  t: Tenant,
  text: string,
  params: readonly unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    const rows = await c.query<R>(text, params);
    await c.query('rollback');
    return rows;
  });

/** Staff's word on a flagged version: `staff_cleared`, as the role of staff writes it. */
export const clear = (t: Tenant, siteId: string, versionId: string): Promise<void> =>
  tenantSql(t, 'admin', [
    [
      `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, 'staff_cleared')`,
      [t.tenantId, newId(), siteId, versionId],
    ],
  ]);

const hashOf = (doc: SiteDoc): string =>
  createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');

/**
 * What is online, and what is wrong with it: null when the site is not live. A yes counts when it is
 * for exactly the stored content, not withdrawn as late or later, and the version has no flag that
 * was not cleared later.
 */
export async function online(
  t: Tenant,
  siteId: string,
): Promise<{ versionId: string; wrong: string[] } | null> {
  const [site] = await rowsOf<{ status: string; live: string | null }>(
    t,
    'select status, live_approval_id::text as live from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
    [t.tenantId, siteId],
  );
  if (site?.status !== 'live') return null;
  const approvals = await rowsOf<{
    id: string;
    version_id: string;
    decision: string;
    sha256: string | null;
    user_id: string | null;
    at: string;
  }>(
    t,
    `select id::text as id, version_id::text as version_id, decision, sha256,
            user_id::text as user_id, to_char(at, 'YYYYMMDDHH24MISSUS') as at
       from tenant.site_approvals where tenant_id = $1::uuid and site_id = $2::uuid`,
    [t.tenantId, siteId],
  );
  const yes = approvals.find((a) => a.id === site.live && a.decision === 'yes');
  if (!yes) return { versionId: '', wrong: ['no yes'] };
  const versionId = yes.version_id;
  const wrong: string[] = [];
  const [version] = await rowsOf<{ doc: SiteDoc; sha256: string }>(
    t,
    'select doc, sha256 from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid and site_id = $3::uuid',
    [t.tenantId, versionId, siteId],
  );
  if (!version || hashOf(version.doc) !== yes.sha256 || version.sha256 !== yes.sha256) {
    wrong.push('another content');
  }
  if (yes.user_id === null) wrong.push('nobody said yes');
  const of = approvals.filter((a) => a.version_id === versionId);
  if (of.some((a) => a.decision === 'withdrawn' && a.at >= yes.at)) wrong.push('withdrawn');
  const flags = await rowsOf<{ at: string }>(
    t,
    `select to_char(at, 'YYYYMMDDHH24MISSUS') as at from tenant.site_flags
      where tenant_id = $1::uuid and version_id = $2::uuid`,
    [t.tenantId, versionId],
  );
  if (flags.some((f) => !of.some((a) => a.decision === 'staff_cleared' && a.at > f.at))) {
    wrong.push('flagged');
  }
  return { versionId, wrong };
}

export interface Trace {
  action: string;
  detail: Json;
}

/** The site's audit rows and events, oldest first. */
export async function tracesOf(
  t: Tenant,
  siteId: string,
): Promise<{ audit: Trace[]; events: { topic: string; payload: Json }[] }> {
  const audit = await rowsOf<{ action: string; detail: Json }>(
    t,
    `select a.action, a.detail from ${AUDIT_LOG_SOURCE} a
      where a.tenant_id = $1::uuid and a.object_kind = 'site' and a.object_id = $2 order by a.id`,
    [t.tenantId, siteId],
  );
  const events = await rowsOf<{ topic: string; payload: Json }>(
    t,
    `select o.topic, o.payload from ${OUTBOX_SOURCE} o
      where o.tenant_id = $1::uuid and o.payload->>'siteId' = $2 order by o.id`,
    [t.tenantId, siteId],
  );
  return { audit, events };
}
