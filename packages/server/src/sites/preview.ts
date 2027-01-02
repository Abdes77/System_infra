// Private links to one version of a website (track TWS1, docs/design/part-45.md 4;
// autobuild/SPEC.md Q45.109): `/_s/preview/<token>` on the site's own address, for seven days. Only
// the hash of the token is stored. A private link shows a version without a yes, so the look at
// suspicious websites is taken before each one is made, never when one is opened; a flagged version
// gets none, and one made before opens nothing until staff have cleared the version.
//
// A link ends after its seven days, with the withdrawal of a yes to its version (`withdrawApproval`),
// or when the company ends those of the version (`endPreviews`).
import { type Actor, getTenantDb, type SqlRunner, type TenantDb, ValidationError } from '@erp/db';
import type { SiteDoc } from '@erp/site';
import { isPortalToken, newPortalToken, portalTokenHash } from '../portal/session.ts';
import { siteOrigin } from './addresses.ts';
import type { SiteRef } from './host.ts';
import {
  changeSite,
  endLinks,
  lookAgain,
  SiteStoreError,
  siteRow,
  versionRow,
  WAITS_FOR_STAFF,
} from './store.ts';

/** How long a private link opens its version. */
export const PREVIEW_TTL_MS = 7 * 86_400_000;

/** How many private links of one site run at a time; past it one has to end first. */
export const PREVIEWS_PER_SITE = 20;

/** Where a private link lies on the site's address; the token follows. */
export const PREVIEW_PATH = '/_s/preview/';

/**
 * Refuses what gets no private link: a version of another site is none, one that waits for staff,
 * and one of a stopped site, which answers no address. With `lock` nobody else changes the site or makes
 * a link of it until the change ends.
 */
async function judgePreview(
  run: SqlRunner & { tenantId: string },
  { siteId, versionId }: { siteId: string; versionId: string },
  lock = false,
) {
  const site = await siteRow(run, siteId, lock);
  const version = await versionRow(run, siteId, versionId, lock);
  if (site.status === 'stopped') throw new SiteStoreError('site_stopped');
  if (version.waits) throw new SiteStoreError('site_waits_for_staff');
  return version;
}

/** The refusals of `makePreview`, for whoever needs something else before the link is made. */
export const assertPreviewable = (
  db: TenantDb,
  input: { siteId: string; versionId: string },
): Promise<void> =>
  db.read(async (tx) => {
    await judgePreview(tx, input);
  });

/**
 * Makes a private link to a version of the site that is named (`judgePreview`), after the look at it
 * (`lookAgain`): what that finds is stored and the link refused, `site_waits_for_staff`. When nobody
 * looks, or the look fails, there is no link. `PREVIEWS_PER_SITE` run at most (`too_many`). The token is
 * in the answer and nowhere else.
 */
export async function makePreview(
  db: TenantDb,
  actor: Actor,
  input: { siteId: string; versionId: string },
): Promise<{ token: string; expiresAt: Date }> {
  const { siteId, versionId } = input;
  await lookAgain(db, actor, input, (run) => judgePreview(run, input));
  const token = newPortalToken();
  const expiresAt = await changeSite(db, actor, siteId, {
    action: 'site.preview.make',
    apply: async (tx) => {
      await judgePreview(tx, input, true);
      const [running] = await tx.query<{ n: number }>(
        `select count(*)::int as n
           from tenant.site_previews p
           join tenant.site_versions v on v.tenant_id = p.tenant_id and v.id = p.version_id
          where p.tenant_id = $1::uuid and v.site_id = $2::uuid and p.expires_at > now()`,
        [tx.tenantId, siteId],
      );
      if (Number(running?.n ?? 0) >= PREVIEWS_PER_SITE) {
        throw new ValidationError([{ path: 'versionId', code: 'too_many' }]);
      }
      // The database's clock, which `openPreview` asks too.
      const [made] = await tx.query<{ expires_at: Date }>(
        `insert into tenant.site_previews
           (tenant_id, token_hash, version_id, expires_at, created_by)
         values ($1::uuid, $2, $3::uuid, now() + $4::bigint * '1 millisecond'::interval, $5::uuid)
         returning expires_at`,
        [tx.tenantId, portalTokenHash(token), versionId, PREVIEW_TTL_MS, actor.userId],
      );
      if (!made) throw new Error('sites: no preview was made');
      return new Date(made.expires_at);
    },
    audit: () => ({ versionId }),
    events: () => [{ topic: 'site.preview.made', payload: { siteId, versionId } }],
  });
  return { token, expiresAt };
}

/** No link runs: leaves the change without a trace. */
class NoLinks extends Error {}

/**
 * Ends every private link to a version of the site, whatever its state; how many ran. When none did
 * nothing is written, and those that are over are left to `sites.clean`. Support may do it too: it only
 * ends something.
 */
export async function endPreviews(
  db: TenantDb,
  actor: Actor,
  { siteId, versionId }: { siteId: string; versionId: string },
): Promise<number> {
  try {
    return await changeSite(db, actor, siteId, {
      action: 'site.preview.end',
      apply: async (tx) => {
        await siteRow(tx, siteId, true);
        await versionRow(tx, siteId, versionId);
        const links = await endLinks(tx, versionId);
        if (links === 0) throw new NoLinks();
        return links;
      },
      audit: (links) => ({ versionId, links }),
      events: () => [{ topic: 'site.preview.ended', payload: { siteId, versionId } }],
    });
  } catch (error) {
    if (error instanceof NoLinks) return 0;
    throw error;
  }
}

/**
 * The version a private link opens at this site, or null: no such link in the tenant of the host, a
 * version of another site, expired, deleted, or waiting for staff now, or staff stopped the site: the
 * gate's `open`, whose answer `site` is, keeps the status for some seconds. A paused site's opens.
 */
export async function openPreview(
  site: SiteRef,
  token: string,
): Promise<{ versionId: string; doc: SiteDoc } | null> {
  if (!isPortalToken(token)) return null;
  const [row] = await getTenantDb(site.tenantId).read((tx) =>
    tx.query<{ id: string; doc: SiteDoc }>(
      `select v.id::text as id, v.doc
         from tenant.site_previews p
         join tenant.site_versions v on v.tenant_id = p.tenant_id and v.id = p.version_id
         join tenant.sites s on s.tenant_id = v.tenant_id and s.id = v.site_id
        where p.tenant_id = $1::uuid and p.token_hash = $2 and p.expires_at > now()
          and v.site_id = $3::uuid and s.status <> 'stopped' and not ${WAITS_FOR_STAFF}`,
      [tx.tenantId, portalTokenHash(token), site.siteId],
    ),
  );
  return row ? { versionId: row.id, doc: row.doc } : null;
}

/**
 * The address of a private link: on the site's free address, which answers without an own domain.
 */
export const previewUrl = ({ freeHost }: { freeHost: string }, token: string): string =>
  `${siteOrigin(freeHost)}${PREVIEW_PATH}${token}`;
