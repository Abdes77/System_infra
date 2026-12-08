// `GET /api/manifest.webmanifest`: the install manifest of the host (design part 4, 2.12 and 4.5).
// A static file cannot differ per hostname, so the server answers it: the name, short name,
// colour and icons of the host's tenant (`brandingOf`: its published theme over its stored
// branding), else today's static values. It reads no cookie and sets none: a signed-in and a
// signed-out request get the same answer, which differs only by hostname. A cache keys it by the
// full address, hostname included; `vary: host` keeps that true for a cache in front that keys by
// path. Five minutes is the delay a published theme may take to show, as for the logo.
import { brandingOf, fileUrl } from '../branding.ts';
import type { RouteModule } from './types.ts';

/** The values of the static manifest (`apps/client/vite.config.ts`) a theme does not change. */
const STATIC = {
  id: '/',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  background_color: '#ffffff',
  description: 'Your workspace',
} as const;
const DEFAULT_NAME = 'Workspace';
const DEFAULT_THEME_COLOR = '#0f172a';

interface ManifestIcon {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
}
const STATIC_ICONS: readonly ManifestIcon[] = [
  { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
  { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
  { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];

export const MANIFEST_HEADERS = {
  'content-type': 'application/manifest+json',
  'cache-control': 'public, max-age=300',
  vary: 'host',
  'x-content-type-options': 'nosniff',
} as const;

export const manifestRoute: RouteModule = {
  name: 'manifest',
  stage: 'host',
  mount(app) {
    app.get('/api/manifest.webmanifest', async (c) => {
      const tenant = c.get('host').tenant;
      const b = tenant ? await brandingOf(tenant) : null;
      const icons: ManifestIcon[] = b?.icons
        ? [
            { src: fileUrl(b.icons.s192), sizes: '192x192', type: 'image/png' },
            { src: fileUrl(b.icons.s512), sizes: '512x512', type: 'image/png' },
            ...(b.icons.maskable512
              ? [
                  {
                    src: fileUrl(b.icons.maskable512),
                    sizes: '512x512',
                    type: 'image/png',
                    purpose: 'maskable',
                  },
                ]
              : []),
          ]
        : STATIC_ICONS.map((i) => ({ ...i }));
      const body = {
        ...STATIC,
        name: b?.name ?? DEFAULT_NAME,
        short_name: b?.shortName ?? DEFAULT_NAME,
        theme_color: b?.colors.primary ?? DEFAULT_THEME_COLOR,
        icons,
      };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { ...MANIFEST_HEADERS, 'x-request-id': c.get('requestId') },
      });
    });
  },
};
