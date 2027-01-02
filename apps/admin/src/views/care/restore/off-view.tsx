// The restore tab of a customer for whom restoring is switched off (QU19.7): past runs may exist
// and cannot be read, which is said first and always; what is last known of each stands in the
// customer's own audit log, and below is how staff get there. Everything comes by props (QU19.20).
import { useTranslation } from '@erp/i18n';
import { InWorkspace } from '../../tenants/in-workspace';
import { Link } from './link';

export interface OffViewProps {
  /** Whether the reader may read the audit log. */
  mayRead: boolean;
  auditHref: string;
  membersHref: string;
  onNavigate: (href: string) => void;
}

export function OffView({ mayRead, auditHref, membersHref, onNavigate }: OffViewProps) {
  const { t } = useTranslation('admin');
  return (
    <section
      data-slot="restore-off"
      aria-labelledby="restore-off-title"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2 id="restore-off-title" className="m-0 text-base font-bold">
        {t('restore.off.title')}
      </h2>
      <p className="m-0 text-sm">{t('restore.off.text')}</p>
      {mayRead ? (
        <>
          <InWorkspace what="audit" onMembers={() => onNavigate(membersHref)} />
          <p className="m-0 text-sm">
            <Link href={auditHref} onNavigate={onNavigate}>
              {t('restore.off.auditTab')}
            </Link>
          </p>
        </>
      ) : (
        <p className="m-0 text-sm text-muted-foreground">{t('restore.off.noPermission')}</p>
      )}
    </section>
  );
}
