// What the tests of a website's visitors (track TWS3) make: the row of a visitor with the token its
// browser holds, the visits of one, a request that carries the cookie, and what staff chose for the
// own domains of a company.
import { randomBytes } from 'node:crypto';
import { newId } from '@erp/db/id';
import type { TestTenant } from '@erp/db/testing';
import { VISITOR_COOKIE } from '@erp/site';
import { tokenHash } from '../../../src/sites/consent/visitors.ts';
import { ownDomainsDirect, SITES_MODULE } from '../../../src/sites/settings.ts';
import { assignPreset, putPreset } from '../../settings-module/rows.ts';
import { platformSql, tenantSql } from '../support.ts';

type Tenant = Pick<TestTenant, 'tenantId' | 'target'>;

export const newToken = (): string => randomBytes(32).toString('base64url');

/** A visitor of a site, who said yes to everything unless told otherwise. */
export async function addVisitor(
  t: Tenant,
  siteId: string,
  over: {
    id?: string;
    token?: string;
    basis?: 'yes' | 'yes_over_signal' | 'not_asked';
    marketing?: boolean;
    landing?: string | null;
  } = {},
): Promise<{ id: string; token: string }> {
  const made = { id: over.id ?? newId(), token: over.token ?? newToken() };
  await tenantSql(t, 'client', [
    [
      `insert into tenant.site_visitors
         (tenant_id, id, site_id, token_hash, basis, scripted, marketing, landing)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, true, $6, $7)`,
      [
        t.tenantId,
        made.id,
        siteId,
        tokenHash(made.token),
        over.basis ?? 'yes',
        over.marketing ?? true,
        over.landing ?? null,
      ],
    ],
  ]);
  return made;
}

export const dropVisitor = (t: Tenant, id: string): Promise<void> =>
  tenantSql(t, 'client', [
    [
      'delete from tenant.site_visitors where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, id],
    ],
  ]);

/** A visit that began at `at`. */
export const addVisit = (
  t: Tenant,
  siteId: string,
  visitorId: string,
  at: string,
  landing: string | null,
): Promise<void> =>
  tenantSql(t, 'client', [
    [
      `insert into tenant.site_visits
         (tenant_id, id, site_id, visitor_id, started_at, ended_at, first_page, version_id, landing)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $5, 'home', $6::uuid, $7)`,
      [t.tenantId, newId(), siteId, visitorId, at, newId(), landing],
    ],
  ]);

/** A request of a browser that holds this token. */
export const requestWith = (token: string | null, headers: Record<string, string> = {}): Request =>
  new Request('https://www.example.test/', {
    headers: { ...(token === null ? {} : { cookie: `${VISITOR_COOKIE}=${token}` }), ...headers },
  });

const presets = new Set<string>();

/** What staff chose for this company's own domains, stored as it is; undefined takes it away. */
export async function chooseDirect(tenantId: string, value: unknown): Promise<void> {
  const preset = `v${tenantId.replaceAll('-', '')}`;
  presets.add(preset);
  if (value !== undefined) await putPreset(preset, SITES_MODULE, { [ownDomainsDirect.key]: value });
  await assignPreset(tenantId, value === undefined ? null : preset);
}

/** Removes the presets of `chooseDirect`, by their names; register it with `afterAll`. */
export async function removeDirectChoices(): Promise<void> {
  const mine = [...presets];
  presets.clear();
  await platformSql(
    'update platform.tenant_overrides set setting_preset = null where setting_preset = any($1::text[])',
    [mine],
  );
  await platformSql('delete from platform.module_setting_presets where preset = any($1::text[])', [
    mine,
  ]);
}
