// `/settings`: the settings this member may open, as the server answered them (`me.shell.settings`),
// each a link with its icon; a module the plan lacks has its lock and what it says. Its gate
// (`screens/settings.tsx`) is the menu entry "Settings", which is there only while the list is not
// empty.
import { useTranslation } from '@erp/i18n';
import { navIcon, useShellTexts } from '@erp/runtime';
import { inAppHref, NavLockIcon, PageHeader } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { meQuery, queryClient } from '../../api';
import { NotFound } from '../not-found';

export function SettingsPage() {
  const router = useRouter();
  const { t } = useTranslation('shell');
  const me = useQuery(meQuery(), queryClient).data;
  const texts = useShellTexts(me?.shell);
  const entries = me?.shell?.settings ?? [];
  if (!me) return null;
  if (entries.length === 0) return <NotFound />;
  return (
    <section className="flex max-w-xl flex-col gap-4" aria-labelledby="settings-title">
      <PageHeader titleId="settings-title" title={t('settings.menu')} />
      {/* Clipped, so that the ground of the row under the pointer keeps the round corners. */}
      <ul className="flex flex-col divide-y overflow-clip rounded-lg border bg-card">
        {entries.filter(texts.ready).map(({ key, labelKey, icon, to, locked }) => {
          const Icon = navIcon(icon);
          return (
            <li key={key}>
              <a
                href={to}
                data-setting={key}
                className="flex min-h-[2.75rem] items-center gap-3 px-3 py-2 outline-hidden hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                onClick={(event) => {
                  if (inAppHref(event) === null) return;
                  event.preventDefault();
                  router.history.push(to);
                }}
              >
                {Icon ? <Icon className="size-4 shrink-0" /> : null}
                <span data-slot="settings-label" className="min-w-0 flex-1">
                  {texts.t(labelKey)}
                </span>
                {locked ? (
                  <span className="flex items-center gap-1 text-sm text-muted-foreground in-[a:is(:hover,:focus)]:text-inherit">
                    <NavLockIcon aria-hidden="true" className="size-4 shrink-0" />
                    {t(locked === 'trial' ? 'modules.notInTrial' : 'modules.notInPlan')}
                  </span>
                ) : null}
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
