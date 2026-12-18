// The authenticated layout of the admin app: the sidebar (Tenants, Templates, Upgrades, Email, Connectors,
// Operations for roles that hold `jobs.read`, Service credits for roles that hold `credits.read`, and
// Staff for staff holding `staff.manage`), the user menu with sign-out, and the content area. Staff
// roles are rows that staff edit, so a role may hold neither `jobs.read` nor `credits.read`.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AppShell, useDesign } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { meQuery, signOut } from '../api';

export function StaffShell() {
  const { t, i18n } = useTranslation('admin');
  const router = useRouter();
  // The layout of the design pack `Root` applies (the platform default); a new pack changes it in place.
  const { layout, sidebarVariant } = useDesign();
  const me = useQuery(meQuery());
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (!me.data) return null;
  const canManageStaff = me.data.permissions.includes('staff.manage');
  const section = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  return (
    <AppShell
      lang={i18n.language}
      layout={layout}
      sidebarVariant={sidebarVariant}
      toggleLabel={t('shell.toggleSidebar')}
      sidebarTitle={t('common:sidebarTitle')}
      sidebarDescription={t('common:sidebarDescription')}
      closeLabel={t('common:close')}
      brand={<span className="truncate px-2 py-1 font-semibold">{t('shell.brand')}</span>}
      nav={[
        {
          key: 'main',
          items: [
            { key: 'tenants', label: t('tenants'), href: '/tenants', active: section('/tenants') },
            {
              key: 'templates',
              label: t('templates'),
              href: '/templates',
              active: section('/templates'),
            },
            {
              key: 'upgrades',
              label: t('upgrades'),
              href: '/upgrades',
              active: section('/upgrades'),
            },
            { key: 'email', label: t('email.nav'), href: '/email', active: section('/email') },
            {
              key: 'connectors',
              label: t('connectors'),
              href: '/connectors',
              active: section('/connectors'),
            },
            ...(me.data.permissions.includes('jobs.read')
              ? [
                  {
                    key: 'operations',
                    label: t('operations.nav'),
                    href: '/operations',
                    active: section('/operations'),
                  },
                ]
              : []),
            ...(me.data.permissions.includes('credits.read')
              ? [
                  {
                    key: 'credits',
                    label: t('credits'),
                    href: '/credits',
                    active: section('/credits'),
                  },
                ]
              : []),
            ...(canManageStaff
              ? [{ key: 'staff', label: t('staff'), href: '/staff', active: section('/staff') }]
              : []),
          ],
        },
      ]}
      user={{ name: t(`roles.${me.data.roleKey}`, { defaultValue: me.data.roleKey }) }}
      userMenu={[
        {
          key: 'sign-out',
          label: t('shell.signOut'),
          onSelect: async () => {
            await signOut();
            await router.navigate({ to: '/login' });
          },
        },
      ]}
      headerStart={<LanguageSwitch appEnv={__APP_ENV__} />}
      // A sidebar click that stays in the app goes through the router: the shell stays mounted.
      onNavigate={(href) => router.history.push(href)}
    >
      <Outlet />
    </AppShell>
  );
}

/** What a section shows while a later step has not filled it. */
export function EmptyState({ title, text }: { title: string; text?: string }) {
  return (
    <section
      data-slot="empty-state"
      className="flex flex-col items-center gap-1 rounded-lg border border-dashed p-8 text-center"
    >
      <h2 className="font-medium">{title}</h2>
      {text ? <p className="text-sm text-muted-foreground">{text}</p> : null}
    </section>
  );
}
