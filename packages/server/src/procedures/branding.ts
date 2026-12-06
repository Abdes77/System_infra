// `branding.get`: what the sign-in page of a tenant host shows, before anyone is signed in.
import { tenantOf } from '../middleware/context.ts';
import { impl } from './base.ts';

export const branding = {
  get: impl.branding.get.handler(({ context }) => {
    const tenant = tenantOf(context);
    const logo = tenant.branding.logoFileId;
    return { name: tenant.name, logoUrl: logo ? `/api/files/${logo}` : null };
  }),
};
