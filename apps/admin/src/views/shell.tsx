// The authenticated layout of the admin app: the sidebar (Tenants, Templates, Upgrades, Email, Connectors,
// Plans, Billing policies, Trials, Setting presets and Design for roles that hold `tenants.read`, Limits for roles that hold `usage.read`, the entries of `care/nav.ts` (Personal changes among them), Operations for roles that hold `jobs.read`, Service credits for roles that hold `credits.read`,
// Automations for roles that hold `automations.read`, Money for roles that hold `advertising.read`, and Staff for staff holding `staff.manage`), the user menu with "Your passkeys" and sign-out, and the content area. Staff
// roles are rows that staff edit, so a role may hold neither `jobs.read` nor `credits.read`.
import { LanguageSwitch, useTranslation } from '@erp/i18n';
import { AppShell, BrandWordmark, useDesign } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useRouter, useRouterState } from '@tanstack/react-router';
import { meQuery, signOut } from '../api';
import { careNav, useOpenAlerts } from './care/nav';

export function StaffShell() {
  const { t, i18n } = useTranslation('admin');
  const router = useRouter();
  // The layout of the design pack `Root` applies (the platform default); a new pack changes it in place.
  const { layout, sidebarVariant } = useDesign();
  const me = useQuery(meQuery());
  const openAlerts = useOpenAlerts(me.data?.permissions ?? []);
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
      // The platform's lockup and a badge that says this is the staff console (mockup 27).
      brand={
        <div className="flex min-w-0 items-center gap-2 px-2 py-1">
          <BrandWordmark name={t('common:brand')} className="text-xl" />
          <span
            data-slot="staff-badge"
            className="ms-auto shrink-0 rounded-full bg-sidebar-primary px-2 py-0.5 text-xs font-semibold text-sidebar-primary-foreground"
          >
            {t('shell.brand')}
          </span>
        </div>
      }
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
            ...(me.data.permissions.includes('tenants.read')
              ? [{ key: 'plans', label: t('plans'), href: '/plans', active: section('/plans') }]
              : []),
            ...(me.data.permissions.includes('tenants.read')
              ? [
                  {
                    key: 'billing-policies',
                    label: t('billingPolicies'),
                    href: '/billing-policies',
                    active: section('/billing-policies'),
                  },
                ]
              : []),
            ...(me.data.permissions.includes('tenants.read')
              ? [{ key: 'trials', label: t('trials'), href: '/trials', active: section('/trials') }]
              : []),
            ...(me.data.permissions.includes('usage.read')
              ? [{ key: 'limits', label: t('limits'), href: '/limits', active: section('/limits') }]
              : []),
            ...(me.data.permissions.includes('tenants.read')
              ? [
                  {
                    key: 'setting-presets',
                    label: t('presets'),
                    href: '/setting-presets',
                    active: section('/setting-presets'),
                  },
                ]
              : []),
            ...(me.data.permissions.includes('tenants.read')
              ? [{ key: 'design', label: t('design'), href: '/design', active: section('/design') }]
              : []),
            ...careNav.flatMap(({ to, labelKey, countKey, permission }) => {
              if (!me.data.permissions.includes(permission)) return [];
              const label =
                countKey && openAlerts > 0 ? t(countKey, { count: openAlerts }) : t(labelKey);
              return [{ key: to, label, href: to, active: section(to) }];
            }),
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
            ...(me.data.permissions.includes('advertising.read')
              ? [{ key: 'money', label: t('money'), href: '/money', active: section('/money') }]
              : []),
            ...(me.data.permissions.includes('automations.read')
              ? [
                  {
                    key: 'automations',
                    label: t('automations.nav'),
                    href: '/automations',
                    active: section('/automations'),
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
          key: 'passkeys',
          label: t('shell.passkeys'),
          onSelect: () => void router.navigate({ to: '/passkeys' }),
        },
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
