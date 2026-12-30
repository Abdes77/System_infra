// The company at the top of a page without a frame (sign-in, the page behind a link): its logo and
// the portal's title.
import { text, useTranslation } from '@erp/i18n';
import { useState } from 'react';
import type { Bootstrap } from './api';
import { usePortal } from './portal';

/** The portal's title in the page's language, else the company's name. */
export function portalTitle(portal: Bootstrap, lang: string): string {
  return (portal.title && text(portal.title, lang)) || portal.name;
}

export function PortalHead() {
  const { i18n } = useTranslation();
  const portal = usePortal();
  // A logo that does not load leaves the title, not a broken picture.
  const [failed, setFailed] = useState<string | null>(null);
  if (!portal) return null;
  const title = portalTitle(portal, i18n.language);
  return (
    <div data-slot="portal-head" className="flex min-w-0 flex-col items-center gap-3 text-center">
      {portal.logoUrl && portal.logoUrl !== failed ? (
        <img
          src={portal.logoUrl}
          // Said once: the title under it is the company's name when it has no title of its own.
          alt={title === portal.name ? '' : portal.name}
          className="h-12 w-auto max-w-full object-contain"
          onError={() => setFailed(portal.logoUrl)}
        />
      ) : null}
      <p className="max-w-full text-lg font-semibold wrap-break-word">{title}</p>
    </div>
  );
}
