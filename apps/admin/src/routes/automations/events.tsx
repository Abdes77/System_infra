// What happened to the automations, newest first, 20 at a time. Without `filter` all of them.
import type { AutomationEvent } from '@erp/api-contract-admin';
import { useTranslation } from '@erp/i18n';
import { Button, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@erp/ui';
import { useInfiniteQuery } from '@tanstack/react-query';
import { PageState, TableBox } from '../../views/page-parts';
import { useAutomationNames } from './names';
import { eventsQuery, when } from './queries';

/** What happened, in words. */
export function useEventWords() {
  const { t } = useTranslation('admin');
  return (event: AutomationEvent): string => {
    const name =
      event.event === 'switched'
        ? `automations.event.switched_${event.scope ?? 'automation'}`
        : `automations.event.${event.event}`;
    const words = [t(name, { defaultValue: t('automations.event.other', { event: event.event }) })];
    if (event.from !== null) words.push(t('automations.event.from', { number: event.from }));
    if (event.code !== null) {
      words.push(t(`automations.eventCode.${event.code}`, { defaultValue: event.code }));
    }
    if (event.reason !== null) {
      words.push(t('automations.event.reason', { reason: event.reason }));
    }
    return words.join(' ');
  };
}

export function Events({ filter }: { filter?: { key?: string; number?: number } }) {
  const { t, i18n } = useTranslation('admin');
  const names = useAutomationNames();
  const words = useEventWords();
  const events = useInfiniteQuery(eventsQuery(filter));
  return (
    <section
      aria-labelledby="automations-events"
      data-slot="automation-events"
      className="flex min-w-0 flex-col gap-3"
    >
      <h2 id="automations-events" className="m-0 text-lg font-bold">
        {t('automations.events.title')}
      </h2>
      <PageState
        query={events}
        loading={t('automations.events.loading')}
        failed={t('automations.events.failed')}
        empty={(data) =>
          data.pages[0]?.items.length
            ? null
            : { title: t('automations.events.none'), text: t('automations.events.noneText') }
        }
      >
        {(data) => (
          <>
            <TableBox label={t('automations.events.title')}>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('automations.events.time')}</TableHead>
                    <TableHead>{t('automations.events.automation')}</TableHead>
                    <TableHead>{t('automations.events.version')}</TableHead>
                    <TableHead>{t('automations.events.what')}</TableHead>
                    <TableHead>{t('automations.events.who')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.pages
                    .flatMap((page) => page.items)
                    .map((event) => (
                      <TableRow key={event.id} data-event={event.event}>
                        <TableCell>{when(event.at, i18n.language)}</TableCell>
                        <TableCell>
                          {event.key === '' ? t('automations.all') : names.name(event.key)}
                        </TableCell>
                        <TableCell>{event.number ?? t('automations.noVersion')}</TableCell>
                        <TableCell className="min-w-56 whitespace-normal">{words(event)}</TableCell>
                        <TableCell>
                          {event.staffId === null
                            ? t('automations.byItself')
                            : (event.staffName ?? t('automations.someone'))}
                        </TableCell>
                      </TableRow>
                    ))}
                </TableBody>
              </Table>
            </TableBox>
            {events.isFetchNextPageError ? (
              <p role="alert" className="m-0 text-sm text-destructive">
                {t('automations.events.failed')}
              </p>
            ) : null}
            {events.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                className="w-fit"
                aria-disabled={events.isFetchingNextPage || undefined}
                onClick={() => (events.isFetchingNextPage ? undefined : events.fetchNextPage())}
              >
                {t('automations.events.more')}
              </Button>
            ) : null}
          </>
        )}
      </PageState>
    </section>
  );
}
