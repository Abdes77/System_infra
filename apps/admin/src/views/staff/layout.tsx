// The Staff section: a heading and two links, Roles and Users, above the page of the chosen one.
// The Users page (`/staff/users`) is built by the step that adds the staff users screen; its link
// is a plain address until its route exists.
import { useTranslation } from '@erp/i18n';
import { Link, Outlet, useRouterState } from '@tanstack/react-router';

const LINK = 'rounded-md px-3 py-1.5 text-sm font-medium hover:bg-muted';
const CURRENT = 'bg-muted';

export function StaffLayout() {
  const { t } = useTranslation('admin');
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <div className="flex flex-col gap-4" data-slot="staff-section">
      <h1 className="text-xl font-semibold">{t('staffPage.title')}</h1>
      <nav aria-label={t('staffPage.tabs.label')} className="flex gap-1">
        <Link to="/staff/roles" className={LINK} activeProps={{ className: `${LINK} ${CURRENT}` }}>
          {t('staffPage.tabs.roles')}
        </Link>
        <a
          href="/staff/users"
          className={pathname.startsWith('/staff/users') ? `${LINK} ${CURRENT}` : LINK}
          aria-current={pathname.startsWith('/staff/users') ? 'page' : undefined}
        >
          {t('staffPage.tabs.users')}
        </a>
      </nav>
      <Outlet />
    </div>
  );
}
