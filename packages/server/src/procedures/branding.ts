// `branding.get`: what the sign-in page of a tenant host shows, before anyone is signed in: the
// name, short name, logo and app icon of the host's tenant (`brandingOf`: its published theme over
// its stored branding).
import { brandingOf, fileUrl } from '../branding.ts';
import { tenantOf } from '../middleware/context.ts';
import { impl } from './base.ts';

export const branding = {
  get: impl.branding.get.handler(async ({ context }) => {
    const b = await brandingOf(tenantOf(context));
    return {
      name: b.name,
      logoUrl: b.logoFileId ? fileUrl(b.logoFileId) : null,
      shortName: b.shortName,
      ...(b.icons ? { iconUrl: fileUrl(b.icons.s192) } : {}),
    };
  }),
};
