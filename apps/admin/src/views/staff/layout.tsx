// The Staff section: a heading and two links, Roles and Users, above the page of the chosen one.
import { useTranslation } from '@erp/i18n';
import { Link, Outlet } from '@tanstack/react-router';

const LINK = 'rounded-md px-3 py-1.5 text-sm font-medium hover:bg-muted';
const CURRENT = 'bg-muted';

export function StaffLayout() {
  const { t } = useTranslation('admin');
  return (
    <div className="flex flex-col gap-4" data-slot="staff-section">
      <h1 className="text-xl font-semibold">{t('staffPage.title')}</h1>
      <nav aria-label={t('staffPage.tabs.label')} className="flex gap-1">
        <Link to="/staff/roles" className={LINK} activeProps={{ className: `${LINK} ${CURRENT}` }}>
          {t('staffPage.tabs.roles')}
        </Link>
        <Link to="/staff/users" className={LINK} activeProps={{ className: `${LINK} ${CURRENT}` }}>
          {t('staffPage.tabs.users')}
        </Link>
      </nav>
      <Outlet />
    </div>
  );
}
