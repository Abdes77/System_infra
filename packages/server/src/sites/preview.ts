// Private links to one version of a website (track TWS1, docs/design/part-45.md 4;
// autobuild/SPEC.md Q45.109): `/_s/preview/<token>` on the site's own address, for seven days. Only
// the hash of the token is stored. A private link is enough for a false bank page, so a flagged
// version gets none, and one made before opens nothing until staff have cleared the version.
import { type Actor, getTenantDb, type TenantDb } from '@erp/db';
import { NotFoundError } from '@erp/records';
import type { SiteDoc } from '@erp/site';
import { isPortalToken, newPortalToken, portalTokenHash } from '../portal/session.ts';
import type { SiteRef } from './host.ts';
import { changeSite, SiteStoreError, WAITS_FOR_STAFF } from './store.ts';

/** How long a private link opens its version. */
export const PREVIEW_TTL_MS = 7 * 86_400_000;

/** Where a private link lies on the site's address; the token follows. */
export const PREVIEW_PATH = '/_s/preview/';

/**
 * Makes a private link to a version. The token is in the answer and nowhere else. Refused for a
 * version that waits for staff, and on a stopped site, which answers no address.
 */
export async function makePreview(
  db: TenantDb,
  actor: Actor,
  versionId: string,
): Promise<{ token: string; expiresAt: Date }> {
  const version = await db.read(async (tx) => {
    const [row] = await tx.query<{ site_id: string }>(
      `select site_id::text as site_id from tenant.site_versions
        where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, versionId],
    );
    return row;
  });
  if (!version) throw new NotFoundError();
  const siteId = version.site_id;
  const token = newPortalToken();
  const expiresAt = await changeSite(db, actor, siteId, {
    action: 'site.preview.make',
    apply: async (tx) => {
      const [now] = await tx.query<{ waits: boolean; status: string }>(
        `select ${WAITS_FOR_STAFF} as waits, s.status
           from tenant.site_versions v
           join tenant.sites s on s.tenant_id = v.tenant_id and s.id = v.site_id
          where v.tenant_id = $1::uuid and v.id = $2::uuid`,
        [tx.tenantId, versionId],
      );
      if (!now) throw new NotFoundError();
      if (now.status === 'stopped') throw new SiteStoreError('site_stopped');
      if (now.waits) throw new SiteStoreError('site_waits_for_staff');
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
 * `https`; on a local stack (`localhost`) `http` with the port of `SITES_DOMAIN`, as `portalUrlFor`.
 */
export function previewUrl(site: { freeHost: string }, token: string): string {
  const { freeHost } = site;
  const path = `${PREVIEW_PATH}${token}`;
  if (!freeHost.endsWith('.localhost')) return `https://${freeHost}${path}`;
  const port = (process.env.SITES_DOMAIN ?? '').trim().match(/:\d+$/)?.[0] ?? '';
  return `http://${freeHost}${port}${path}`;
}
