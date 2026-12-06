// The authenticated layout of a workspace: sidebar from the resolved navigation, user menu with
// sign-out, and the content area into which the page renderer is mounted.
import { LanguageSwitch, text, useTranslation } from '@erp/i18n';
import { AppShell, type NavItem } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Outlet, useParams, useRouter } from '@tanstack/react-router';
import { brandingQuery, configQuery, meQuery, signOut } from '../api';
import { showSwitch } from './login';
import { NotFound } from './not-found';

/** The part of a resolved navigation item the sidebar needs. */
type NavNode = {
  id: string;
  label: Record<string, string>;
  pageId?: string | undefined;
  children: readonly NavNode[];
};

/** Nested navigation items as sidebar entries linking to `/p/<pageId>`; empty groups are left out. */
export function toNav(items: readonly NavNode[], lang: string, activePageId?: string): NavItem[] {
  const out: NavItem[] = [];
  for (const item of items) {
    const children = toNav(item.children, lang, activePageId);
    if (!item.pageId && children.length === 0) continue;
    out.push({
      key: item.id,
      label: text(item.label, lang),
      href: item.pageId ? `/p/${item.pageId}` : undefined,
      active: item.pageId !== undefined && item.pageId === activePageId,
      children: children.length > 0 ? children : undefined,
    });
  }
  return out;
}

export function TenantShell() {
  const { t, i18n } = useTranslation(['shell', 'auth']);
  const router = useRouter();
  const me = useQuery(meQuery());
  const config = useQuery(configQuery());
  const branding = useQuery(brandingQuery());
  const { pageId } = useParams({ strict: false }) as { pageId?: string };

  if (!me.data || !config.data) return null;
  const lang = i18n.language;
  const name = branding.data?.name ?? me.data.tenant.name;
  const logoUrl = branding.data?.logoUrl;

  return (
    <AppShell
      lang={lang}
      nav={[{ key: 'main', items: toNav(config.data.config.navigation, lang, pageId) }]}
      toggleLabel={t('shell:toggleSidebar')}
      brand={
        <div className="flex items-center gap-2 px-2 py-1">
          {logoUrl ? <img src={logoUrl} alt="" className="size-6 shrink-0" /> : null}
          <span className="truncate font-semibold">{name}</span>
        </div>
      }
      user={{ name: me.data.user.name || me.data.user.email, email: me.data.user.email }}
      userMenu={[
        {
          key: 'sign-out',
          label: t('auth:signOut'),
          onSelect: async () => {
            await signOut();
            await router.navigate({ to: '/login' });
          },
        },
      ]}
      headerStart={<LanguageSwitch appEnv={showSwitch} />}
    >
      <Outlet />
    </AppShell>
  );
}

/** `/` of a workspace. */
export function Welcome() {
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery());
  return <h1 className="text-xl font-semibold">{t('welcome', { name: me.data?.tenant.name })}</h1>;
}

/** Every page id the navigation links to, in any group. */
function linkedPages(items: readonly NavNode[]): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.pageId) ids.add(item.pageId);
    for (const id of linkedPages(item.children)) ids.add(id);
  }
  return ids;
}

/**
 * `/p/$pageId`: the title of the page. A page is opened only when the configuration holds it and
 * the user's navigation links to it: the navigation is what the user's roles show, so a page of
 * a group the roles hide (the gallery's "Admin area") is not found.
 */
export function PageView() {
  const { i18n } = useTranslation();
  const { pageId } = useParams({ strict: false }) as { pageId?: string };
  const config = useQuery(configQuery());
  const resolved = config.data?.config;
  const page = resolved?.pages.find((p) => p.id === pageId);
  if (!resolved || !page || !linkedPages(resolved.navigation).has(page.id)) return <NotFound />;
  return <h1 className="text-xl font-semibold">{text(page.title, i18n.language)}</h1>;
}
