// `branding`: what the sign-in page of a tenant host shows, before anyone is signed in.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const brandingSchema = z.object({
  name: z.string(),
  /** `/api/files/<id>` of the logo. */
  logoUrl: z.string().nullable(),
});

export const branding = {
  get: procedure({ feature: 'core', scope: 'public', effect: 'read' }).output(brandingSchema),
};
