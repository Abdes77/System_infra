// What the tests of the site app (steps TWS1S08a1 and later) share: sites with whole documents that
// are online, a clock that only the test moves, and asking the app for an address.
import { createHash } from 'node:crypto';
import { newId } from '@erp/db/id';
import { createTestTenant, type TestTenant } from '@erp/db/testing';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import {
  decisionStatement,
  liveStatement,
  nameSite,
  setFeatures,
  siteStatement,
  tenantSql,
} from './support.ts';

const run = newId().replaceAll('-', '').slice(-10);
const label = (): string => `s${newId().replaceAll('-', '').slice(-12)}`;
/** The domain of the free addresses in a file that stubs `SITES_DOMAIN` with it. */
export const SITES = `sites${run}.example.test`;
export const freeName = (): string => `${label()}.${SITES}`;
export const ownName = (): string => `${label()}.own${run}.example.test`;

/** One of the three example sites. */
export function example(key: 'craftsman' | 'restaurant' | 'consultancy'): SiteDoc {
  const found = EXAMPLE_SITES.find((site) => site.key === key);
  if (!found) throw new Error('no such example');
  return structuredClone(found.doc) as SiteDoc;
}

/**
 * Adds a version with this document; with `yes` a person agreed to it, with `live` it is online.
 * Straight into the tables: the examples name pictures no tenant has, which the store refuses.
 */
export async function putVersion(
  t: TestTenant,
  siteId: string,
  doc: SiteDoc,
  opts: { versionId?: string; number?: number; yes?: boolean; live?: boolean } = {},
): Promise<{ versionId: string; approvalId: string }> {
  const { versionId = newId(), number = 1, yes = true, live = yes } = opts;
  const approvalId = newId();
  const sha256 = createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
  await tenantSql(t, 'client', [
    [
      `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
       values ($1::uuid, $2::uuid, $3::uuid, $4, 'person', $5::jsonb, $6)`,
      [t.tenantId, versionId, siteId, number, JSON.stringify(doc), sha256],
    ],
    ...(yes
      ? [decisionStatement(t.tenantId, siteId, versionId, approvalId, 'yes', { sha256 })]
      : []),
    ...(live ? [liveStatement(t.tenantId, siteId, approvalId)] : []),
  ]);
  return { versionId, approvalId };
}

export interface Online {
  t: TestTenant;
  siteId: string;
  versionId: string;
  approvalId: string;
  /** Its free address. */
  host: string;
}

/** A site with this document online at a free address, in a tenant of its own unless one is given. */
export async function onlineSite(
  doc: SiteDoc,
  opts: { t?: TestTenant; siteId?: string; versionId?: string } = {},
): Promise<Online> {
  const t = opts.t ?? (await createTestTenant());
  if (!opts.t) await setFeatures(t.tenantId, { 'sites.core': true, 'sites.domains': true });
  const siteId = opts.siteId ?? newId();
  await tenantSql(t, 'client', [siteStatement(t.tenantId, siteId)]);
  const version = await putVersion(
    t,
    siteId,
    doc,
    opts.versionId === undefined ? {} : { versionId: opts.versionId },
  );
  const host = await nameSite(t.tenantId, siteId, freeName());
  return { t, siteId, ...version, host };
}

/** A clock that stands still until the test moves it. */
export function stillClock(start = 5_000_000) {
  const clock = { now: start };
  return { clock, now: () => clock.now };
}

/** The app's answer to one address, `GET` unless `init` says otherwise; nothing is followed. */
export const ask = async (
  app: { fetch(request: Request): Response | Promise<Response> },
  url: string,
  init: RequestInit = {},
): Promise<Response> => app.fetch(new Request(url, { redirect: 'manual', ...init }));

/** Every header of an answer, by its name in lower case. */
export const headersOf = (answer: Response): Record<string, string> =>
  Object.fromEntries(answer.headers);
