// What the tests of the site app (steps TWS1S08a1 and later) share: sites with whole documents that
// are online, a clock that only the test moves, and asking the app for an address.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, type TestTenant } from '@erp/db/testing';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { EXAMPLE_SITES } from '@erp/site/examples';
import { assetsIn, type SiteAssets } from '../../src/sites/assets.ts';
import type { DoorDeps } from '../../src/sites/door/index.ts';
import { addSiteImage, putSitePicture } from '../../src/sites/images.ts';
import { makePreview } from '../../src/sites/preview.ts';
import { inChange } from './seams-support.ts';
import { person, rowsOf } from './store-support.ts';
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

/**
 * A picture of the site, with a file of its own bytes for each width; the store must be a local one
 * (`useLocalStore`). Its bytes are `<name> <width>`: nothing here reads them as a picture.
 */
export async function addPicture(
  t: TestTenant,
  siteId: string,
  name: string,
  widths: readonly number[] = [480, 960],
  id?: string,
): Promise<string> {
  const stored = await putSitePicture(getTenantDb(t.tenantId), siteId, {
    sha256: createHash('sha256').update(`${name} ${newId()}`).digest('hex'),
    width: widths.at(-1) ?? 480,
    height: 320,
    files: widths.map((width) => ({
      width,
      bytes: new TextEncoder().encode(`${name} ${width}`),
    })),
  });
  const made = await inChange(t, (tx) =>
    addSiteImage(tx, siteId, stored, { source: 'upload', url: null }),
  );
  if (id === undefined) return made.id;
  await tenantSql(t, 'migrator', [
    [
      'update tenant.site_images set id = $3::uuid where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, made.id, id],
    ],
  ]);
  return id;
}

/** The craftsman (or the restaurant), pages of whose show pictures, each of them this one. */
export function withPicture(id: string, key: 'craftsman' | 'restaurant' = 'craftsman'): SiteDoc {
  const found = EXAMPLE_SITES.find((site) => site.key === key);
  if (!found || found.imageIds.length === 0) throw new Error('no such example');
  const text = found.imageIds.reduce(
    (now, word) => now.replaceAll(`"${word}"`, `"${id}"`),
    JSON.stringify(found.doc),
  );
  return JSON.parse(text) as SiteDoc;
}

/** A private link to the version: its token. */
export async function linkTo(t: TestTenant, versionId: string): Promise<string> {
  const [version] = await rowsOf<{ siteId: string }>(
    t,
    `select site_id::text as "siteId" from tenant.site_versions
      where tenant_id = $1::uuid and id = $2::uuid`,
    [t.tenantId, versionId],
  );
  if (!version) throw new Error('no such version');
  const { siteId } = version;
  return (await makePreview(getTenantDb(t.tenantId), person(), { siteId, versionId })).token;
}

/** A folder as it lies beside a bundle, with made-up files; without those named in `without`. */
export function madeAssets(script = 'script()', without: readonly string[] = []): SiteAssets {
  const dir = mkdtempSync(join(tmpdir(), 'erp-site-'));
  mkdirSync(join(dir, 'fonts'));
  for (const [file, text] of [
    ['site.js', script],
    ['fonts/manrope-wght.woff2', 'manrope'],
    ['fonts/alexandria-arabic-wght.woff2', 'alexandria'],
    ['secret.txt', 'secret'],
  ] as const) {
    if (!without.includes(file)) writeFileSync(join(dir, file), text);
  }
  return assetsIn(pathToFileURL(`${dir}/`));
}

/** A door that opens, for the made-up endpoint `made`. */
export const openDoorDeps = (over: Partial<DoorDeps> = {}): DoorDeps => ({
  env: { SITES_SIGNING_KEY: 'k'.repeat(43) } as unknown as NodeJS.ProcessEnv,
  rules: [
    {
      name: 'made',
      perAddress: { window: 60, max: 5 },
      perSite: { window: 60, max: 50 },
      proofAfter: 10,
      usedBy: 'door',
    },
  ],
  ...over,
});

/** The question of a page's script for a ticket. */
export const ticketFor = (versionId: string, door = 'made'): string =>
  `/_s/ticket?for=${door}&version=${versionId}&page=home&section=form`;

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
