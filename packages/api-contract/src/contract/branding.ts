// `branding`: what the sign-in page of a tenant host shows, before anyone is signed in.
import { z } from 'zod';
import { procedure } from '../meta.ts';

export const brandingSchema = z.object({
  name: z.string(),
  /** `/api/files/<id>` of the logo. */
  logoUrl: z.string().nullable(),
  /** The short name of the installed app; the name when the theme sets none. */
  shortName: z.string().optional(),
  /** `/api/files/<id>` of the 192 by 192 app icon, when the theme has icons. */
  iconUrl: z.string().optional(),
});

export const branding = {
  get: procedure({ feature: 'core', scope: 'public', effect: 'read' }).output(brandingSchema),
};
