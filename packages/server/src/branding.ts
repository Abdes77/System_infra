// What a tenant's host shows before anyone signs in (design part 4, 2.11 and 4.5): the published
// theme's members where present, else the tenant's name and `platform.tenants.branding`. Read by
// `branding.get`, by the manifest route and by the client server's `/api/branding/colors`. The
// theme is read for the tenant the host stage resolved and from its published version only
// (`loadTheme`); nothing here writes `platform.tenants.branding`.
import { loadTheme } from '@erp/config/server';
import type { TenantInfo } from './middleware/context.ts';

export interface TenantBranding {
  name: string;
  /** The theme's `shortName`, else the name. */
  shortName: string;
  logoFileId?: string;
  /** `primary` and `accent` of the theme where it sets them, over the tenant's stored colours. */
  colors: Record<string, string>;
  /** The file ids of the theme's app icons; absent without them. */
  icons?: { s192: string; s512: string; maskable512?: string };
}

/** The branding of the host's tenant: its published theme over its stored name and branding. */
export async function brandingOf(tenant: TenantInfo): Promise<TenantBranding> {
  const theme = await loadTheme(tenant.id);
  const name = theme?.appName ?? tenant.name;
  const colors: Record<string, string> = { ...(tenant.branding.colors ?? {}) };
  if (theme?.colors?.primary !== undefined) colors.primary = theme.colors.primary;
  if (theme?.colors?.accent !== undefined) colors.accent = theme.colors.accent;
  const logoFileId = theme?.logoFileId ?? tenant.branding.logoFileId;
  const icons = theme?.icons;
  return {
    name,
    shortName: theme?.shortName ?? name,
    ...(logoFileId !== undefined ? { logoFileId } : {}),
    colors,
    ...(icons !== undefined
      ? {
          icons: {
            s192: icons.s192,
            s512: icons.s512,
            ...(icons.maskable512 !== undefined ? { maskable512: icons.maskable512 } : {}),
          },
        }
      : {}),
  };
}

/** The address a stored file of the host's tenant is served at (`GET /api/files/:id`). */
export const fileUrl = (id: string): string => `/api/files/${id}`;
