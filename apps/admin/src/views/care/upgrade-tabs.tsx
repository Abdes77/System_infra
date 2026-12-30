// The tabs above the pages of "Upgrades" (track TUI19): one customer after the other at
// `/upgrades`, in waves at `/upgrades/waves`, and the change sets of templates at
// `/upgrades/change-sets`. Each tab is a link. "In waves" is offered with `upgrades.run`, "Change
// sets" with `templates.read`; the page that is shown keeps its own tab. `TOUCH` comes from its
// own module: `/upgrades` is in the first load and must not bring `page-parts.tsx` with it.
import { useTranslation } from '@erp/i18n';
import { Button, cn } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { meQuery } from '../../api';
import { TOUCH } from '../touch';

export type UpgradeTab = 'single' | 'waves' | 'changeSets';

export function UpgradeTabs({ current }: { current: UpgradeTab }) {
  const { t } = useTranslation('admin');
  const me = useQuery(meQuery());
  const tabs = [
    { key: 'single', to: '/upgrades', offered: true },
    {
      key: 'waves',
      to: '/upgrades/waves',
      offered: me.data?.permissions.includes('upgrades.run') ?? false,
    },
    {
      key: 'changeSets',
      to: '/upgrades/change-sets',
      offered: me.data?.permissions.includes('templates.read') ?? false,
    },
  ] as const;
  return (
    <nav aria-label={t('waves.tabs.label')} className={cn('flex flex-wrap gap-2', TOUCH)}>
      {tabs
        .filter((tab) => tab.offered || tab.key === current)
        .map((tab) => (
          <Button key={tab.key} asChild variant={tab.key === current ? 'default' : 'outline'}>
            <Link to={tab.to} activeOptions={{ exact: true, includeSearch: false }}>
              {t(tab.key === 'changeSets' ? 'changeSets.tab' : `waves.tabs.${tab.key}`)}
            </Link>
          </Button>
        ))}
    </nav>
  );
}
