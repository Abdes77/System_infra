// `/automations`: what the platform does by itself. Every automation with the version in use, the
// one before and how it stands; the switches for all, one automation or one tenant; and what
// happened last. Reads need `automations.read`, switches `automations.manage`.
import type { AutomationSummary, AutomationVersionHead } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Badge, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { PageState, StaffPage, TableBox, useMay } from '../../views/page-parts';
import { Events } from './events';
import { useAutomationNames } from './names';
import { automationsQuery, when } from './queries';
import { AllSwitches, type DrawerTarget, SwitchDrawer, SwitchMenu, TenantCard } from './switches';

export function AutomationsPage() {
  const { t } = useTranslation('admin');
  const [said, setSaid] = useState('');
  return (
    <StaffPage
      title={t('automations.title')}
      intro={t('automations.intro')}
      permission="automations.read"
      said={said}
    >
      <Automations onSaid={setSaid} />
    </StaffPage>
  );
}

function Automations({ onSaid }: { onSaid: (said: string) => void }) {
  const { t } = useTranslation('admin');
  const mayManage = useMay('automations.manage');
  const list = useQuery(automationsQuery());
  // `opening` draws the drawer anew each time, so nothing typed before stands in it.
  const [drawer, setDrawer] = useState<{ target: DrawerTarget; opening: number } | null>(null);
  const [open, setOpen] = useState(false);
  const show = (target: DrawerTarget) => {
    onSaid('');
    setDrawer((last) => ({ target, opening: (last?.opening ?? 0) + 1 }));
    setOpen(true);
  };
  return (
    <PageState
      query={list}
      loading={t('automations.loading')}
      failed={t('automations.failed')}
      empty={(data) =>
        data.items.length === 0
          ? { title: t('automations.empty'), text: t('automations.emptyText') }
          : null
      }
    >
      {({ all, items }) => (
        <>
          {all.freeze || all.base ? (
            <div
              role="note"
              data-slot="switched-for-all"
              className="flex flex-col gap-1 rounded-xl border border-destructive bg-card p-4 text-sm font-semibold"
            >
              {all.base ? <p className="m-0">{t('automations.forAllBase')}</p> : null}
              {all.freeze ? <p className="m-0">{t('automations.forAllFreeze')}</p> : null}
            </div>
          ) : null}
          <AllSwitches
            all={all}
            mayManage={mayManage}
            onSaid={onSaid}
            onTenant={() => show({ kind: 'tenant', key: '' })}
          />
          <List items={items} mayManage={mayManage} onSwitches={show} />
          {mayManage ? null : <TenantCard keys={items.map((item) => item.key)} />}
          <Events />
          {drawer ? (
            <SwitchDrawer
              key={drawer.opening}
              open={open}
              target={drawer.target}
              all={all}
              items={items}
              onClose={() => setOpen(false)}
              onSaid={onSaid}
            />
          ) : null}
        </>
      )}
    </PageState>
  );
}

function List({
  items,
  mayManage,
  onSwitches,
}: {
  items: AutomationSummary[];
  mayManage: boolean;
  onSwitches: (target: DrawerTarget) => void;
}) {
  const { t, i18n } = useTranslation('admin');
  const names = useAutomationNames();
  const version = (head: AutomationVersionHead | null) =>
    head === null ? (
      t('automations.noVersion')
    ) : (
      <>
        <span className="block">{t('automations.version', { number: head.number })}</span>
        <span className="block text-muted-foreground">
          {t(`automations.origin.${head.origin}`)}
        </span>
      </>
    );
  return (
    <TableBox label={t('automations.list')}>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{t('automations.column.name')}</TableHead>
            <TableHead>{t('automations.column.inUse')}</TableHead>
            <TableHead>{t('automations.column.previous')}</TableHead>
            <TableHead>{t('automations.column.state')}</TableHead>
            <TableHead>{t('automations.column.since')}</TableHead>
            <TableHead>{t('automations.column.lastEvent')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {items.map((item) => (
            <TableRow key={item.key} data-automation={item.key}>
              <TableCell className="min-w-52 max-w-72 py-3 whitespace-normal">
                <div className="flex flex-col items-start gap-1.5">
                  {item.inUse ? (
                    <Link
                      to={`/automations/${item.key}/${item.inUse.number}` as string}
                      className="inline-flex items-center font-semibold break-all text-primary underline underline-offset-4 max-md:min-h-11"
                    >
                      {names.name(item.key)}
                    </Link>
                  ) : (
                    <span className="font-semibold break-all">{names.name(item.key)}</span>
                  )}
                  {names.purpose(item.key) ? (
                    <span className="text-muted-foreground">{names.purpose(item.key)}</span>
                  ) : null}
                  {item.inCode ? null : (
                    <span className="text-muted-foreground">{t('automations.notInCode')}</span>
                  )}
                  {mayManage ? (
                    <SwitchMenu
                      name={names.name(item.key)}
                      automationKey={item.key}
                      onOpen={onSwitches}
                    />
                  ) : null}
                </div>
              </TableCell>
              <TableCell>{version(item.inUse)}</TableCell>
              <TableCell>{version(item.previous)}</TableCell>
              <TableCell>
                <Stands item={item} />
              </TableCell>
              <TableCell>
                {item.replacedAt
                  ? when(item.replacedAt, i18n.language)
                  : t('automations.noVersion')}
              </TableCell>
              <TableCell className="min-w-44 whitespace-normal">
                {item.lastEvent ? (
                  <>
                    <span className="block">
                      {t(`automations.event.${item.lastEvent.event}`, {
                        defaultValue: t('automations.event.other', {
                          event: item.lastEvent.event,
                        }),
                      })}
                    </span>
                    <span className="block text-muted-foreground">
                      {when(item.lastEvent.at, i18n.language)}
                      {item.lastEvent.staffName ? ` · ${item.lastEvent.staffName}` : ''}
                    </span>
                  </>
                ) : (
                  t('automations.noVersion')
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableBox>
  );
}

/** How it stands: not registered, on the code's version, frozen; else in use. */
function Stands({ item }: { item: AutomationSummary }) {
  const { t } = useTranslation('admin');
  const unregistered = !item.registered || item.inUse === null;
  return (
    <div className="flex flex-col items-start gap-1">
      {unregistered ? <Badge variant="outline">{t('automations.state.unregistered')}</Badge> : null}
      {item.base ? <Badge>{t('automations.state.base')}</Badge> : null}
      {item.freeze ? <Badge variant="outline">{t('automations.state.frozen')}</Badge> : null}
      {unregistered || item.base || item.freeze ? null : (
        <Badge variant="secondary">{t('automations.state.inUse')}</Badge>
      )}
    </div>
  );
}
