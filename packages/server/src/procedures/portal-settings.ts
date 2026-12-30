// `portalSettings`: the tenant's customer portal on or off, its title and its session limits
// (docs/design/part-20.md 4.4, 4.6). The request path has checked the feature `portal` (else
// NOT_FOUND) and the grant `manageMembers` (else FORBIDDEN) before a handler runs. The row is
// `tenant.portal_settings` (one per tenant, none until the first write: `version` 0).
//
// A write is one `commitChange`: the row, the cut of the sessions that outlast a shorter limit and,
// when the portal goes off, the deletion of every session and every sign-in code of the tenant (a
// code issued before cannot be used after). After the commit `dropPortalSettings` makes every app
// of this process read the row again; the portal API of another process sees it within 30 s.
import { commitChange, platformApi } from '@erp/db';
import { tenantContext } from '../middleware/context.ts';
import { portalDomain, portalUrlFor } from '../portal/domain.ts';
import { dropPortalSettings, readPortalSettings } from '../portal/state.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { impl } from './base.ts';

registerShellEntries({
  key: 'portal',
  place: 'settings',
  labelKey: 'portalSettings:menu',
  icon: 'handshake',
  opens: { route: '/settings/portal' },
  feature: 'portal',
  right: 'manageMembers',
  order: 72,
  soldApart: { aboutKey: 'portalSettings:about' },
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;

/** What a tenant without a settings row has: off, the tenant's name as title, 12 hours, 30 days. */
export const PORTAL_DEFAULTS = {
  enabled: false,
  title: null,
  sessionHours: 12,
  rememberDays: 30,
} as const;

/** The longest text of a title in one language. */
export const PORTAL_TITLE_MAX = 100;

/**
 * The address of `path` on the tenant's own portal host (`<subdomain>.<portal domain>`). The
 * subdomain is the tenant's registered one (`email_tenant_info`), never the first label of the
 * request's host, which is wrong on a custom domain. Empty when no portal domain is configured.
 */
export async function tenantPortalUrl(tenantId: string, path: string): Promise<string> {
  if (portalDomain() === '') return '';
  const { subdomain } = await platformApi().email_tenant_info(tenantId);
  return portalUrlFor(subdomain, path);
}

/** The write found another version than the one the caller read. */
class StaleVersion extends Error {}

export const portalSettings = {
  get: impl.portalSettings.get.handler(async ({ context }) => {
    const t = tenantContext(context);
    const row = await readPortalSettings(t.db);
    const { version, ...settings } = row ?? { ...PORTAL_DEFAULTS, version: 0 };
    return { settings, version, portalUrl: await tenantPortalUrl(t.tenant.id, '/') };
  }),

  set: impl.portalSettings.set.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const raise = errors as unknown as Raise;
    if (input.title !== null) {
      const issues: { path: string; code: string }[] = [];
      if ((input.title.en ?? '').trim() === '') issues.push({ path: 'title', code: 'required' });
      if (Object.values(input.title).some((text) => text.length > PORTAL_TITLE_MAX)) {
        issues.push({ path: 'title', code: 'too_long' });
      }
      if (issues.length > 0) throw raise.VALIDATION?.({ data: { issues } });
    }
    // The limit of a "stay signed in" session; without one, remember sessions follow the hours.
    const rememberHours =
      input.rememberDays === null ? input.sessionHours : input.rememberDays * 24;
    let version: number;
    try {
      version = await commitChange(t.db, {
        actor: t.actor,
        action: 'portal.settings.set',
        object: { kind: 'portal_settings', id: t.tenant.id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const args = [
            tx.tenantId,
            input.enabled,
            input.title === null ? null : JSON.stringify(input.title),
            input.sessionHours,
            input.rememberDays,
            t.user.id,
          ];
          // Stored version 0 is no row: the first write inserts it (version 1), another write
          // finds the row and takes it over only while it still has the version the caller read.
          const rows =
            input.version === 0
              ? await tx.query<{ version: number }>(
                  `insert into tenant.portal_settings
                     (tenant_id, enabled, title, session_hours, remember_days, version, updated_at, updated_by)
                   values ($1::uuid, $2, $3::jsonb, $4, $5, 1, now(), $6::uuid)
                   on conflict (tenant_id) do nothing
                   returning version`,
                  args,
                )
              : await tx.query<{ version: number }>(
                  `update tenant.portal_settings
                      set enabled = $2, title = $3::jsonb, session_hours = $4, remember_days = $5,
                          version = version + 1, updated_at = now(), updated_by = $6::uuid
                    where tenant_id = $1::uuid and version = $7
                    returning version`,
                  [...args, input.version],
                );
          const [row] = rows;
          if (!row) throw new StaleVersion();
          if (input.enabled) {
            // A session never outlasts the new limit counted from its start.
            await tx.query(
              `update tenant.portal_sessions
                  set expires_at = least(expires_at,
                        created_at + make_interval(hours => case when remember then $3::int else $2::int end))
                where tenant_id = $1::uuid`,
              [tx.tenantId, input.sessionHours, rememberHours],
            );
          } else {
            await tx.query('delete from tenant.portal_sessions where tenant_id = $1::uuid', [
              tx.tenantId,
            ]);
            await tx.query('delete from tenant.portal_codes where tenant_id = $1::uuid', [
              tx.tenantId,
            ]);
          }
          return row.version;
        },
        // Never the title's text.
        audit: (next) => ({
          enabled: input.enabled,
          titleSet: input.title !== null,
          sessionHours: input.sessionHours,
          rememberDays: input.rememberDays,
          version: next,
        }),
        events: (next) => [{ topic: 'portal.settings.changed', payload: { version: next } }],
      });
    } catch (error) {
      if (error instanceof StaleVersion) throw raise.CONFLICT?.({ data: { reason: 'version' } });
      throw error;
    }
    dropPortalSettings(t.tenant.id);
    return { version };
  }),
};
