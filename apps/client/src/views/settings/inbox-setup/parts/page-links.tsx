// The way from one setup page to the others: only to those this member may open.
import { useTranslation } from '@erp/i18n';
import { Link } from '@tanstack/react-router';
import type { PageMe } from '../../../../page-chunk';
import type { SetupPageProps } from '../routes';
import { mayOpen } from './access';

export function PageLinks({ me, entry, pages }: SetupPageProps & { me: PageMe }) {
  const { t } = useTranslation('channels');
  const others = pages.filter((p) => p.path !== entry.path && mayOpen(me, p));
  if (others.length === 0) return null;
  return (
    <nav aria-label={t('menu.label')} className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {others.map((p) => (
        <Link
          key={p.path}
          to={p.path}
          className="inline-flex items-center font-semibold text-primary underline-offset-4 hover:underline max-md:min-h-11"
        >
          {t(p.labelKey)}
        </Link>
      ))}
    </nav>
  );
}
