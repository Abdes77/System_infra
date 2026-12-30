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

/** The company's logo; nothing when it has none or it does not load. */
export function PortalLogo({ alt, className }: { alt: string; className: string }) {
  const logoUrl = usePortal()?.logoUrl;
  const [failed, setFailed] = useState<string | null>(null);
  if (!logoUrl || logoUrl === failed) return null;
  return <img src={logoUrl} alt={alt} className={className} onError={() => setFailed(logoUrl)} />;
}

export function PortalHead() {
  const { i18n } = useTranslation();
  const portal = usePortal();
  if (!portal) return null;
  const title = portalTitle(portal, i18n.language);
  return (
    <div data-slot="portal-head" className="flex min-w-0 flex-col items-center gap-3 text-center">
      <PortalLogo
        // Said once: the title under it is the company's name when it has no title of its own.
        alt={title === portal.name ? '' : portal.name}
        className="h-12 w-auto max-w-full object-contain"
      />
      <p className="max-w-full text-lg font-semibold wrap-break-word">{title}</p>
    </div>
  );
}
