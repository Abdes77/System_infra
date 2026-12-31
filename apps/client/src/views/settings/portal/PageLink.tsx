// A way from one settings page of the customer portal to another, in the app's own window.
import { useTranslation } from '@erp/i18n';
import { inAppHref } from '@erp/ui';
import { useRouter } from '@tanstack/react-router';
import type { PortalAccess } from './access';

export function PageLink({
  page: { path, labelKey },
  text,
}: {
  page: PortalAccess;
  /** The words of the link; the page's menu label when left out. */
  text?: string;
}) {
  const { t } = useTranslation('portalSettings');
  const router = useRouter();
  return (
    <a
      href={path}
      className="inline-flex items-center self-start rounded-sm text-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:min-h-11"
      onClick={(event) => {
        if (inAppHref(event) === null) return;
        event.preventDefault();
        router.history.push(path);
      }}
    >
      {text ?? t(labelKey)}
    </a>
  );
}
