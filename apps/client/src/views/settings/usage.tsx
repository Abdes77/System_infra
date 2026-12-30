// `/settings/usage`: how much of each allowance the workspace uses (TUI08, QU08.8). For a user
// who holds `manageMembers`; everyone else gets the not-found page and no call is made. The
// figures come from `api.limits.status`, the seats from `api.billing.status`. No amount of money
// is shown.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@erp/ui';
import { Meter, type MeterTone } from '@erp/ui/meter';
import { type QueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api, meQuery, queryClient } from '../../api';
import type { PageMe } from '../../page-chunk';
import { loadFresh } from '../../page-data';
import { billingStatusQuery } from '../billing/billing';
import { PlanPage, Refused } from '../plan-pages/parts';

type Status = Awaited<ReturnType<typeof api.limits.status>>;
type Item = Status['items'][number];
type Translate = ReturnType<typeof useTranslation>['t'];

const limitsQuery = () => ({
  queryKey: ['limits-status'] as const,
  queryFn: () => api.limits.status(),
});

/**
 * The data loader of the screen (`screens/settings.usage.tsx`; called once its chunk is in): fresh figures before the
 * page shows, for the user the page lets in (its check, copied) and nobody else.
 */
export async function loadData(me: PageMe, client: QueryClient): Promise<void> {
  if (me.grants.manageMembers !== true) return;
  const limits = limitsQuery();
  const billing = billingStatusQuery();
  await Promise.all([
    loadFresh(limits.queryKey, () => client.prefetchQuery(limits)),
    loadFresh(billing.queryKey, () => client.prefetchQuery(billing)),
  ]);
}

/** The catalog name of a limit key; a key without one is "Other limit". */
export function limitName(t: Translate, key: string): string {
  const name: unknown = t(`limits:names.${key}`, { defaultValue: '' });
  return typeof name === 'string' && name !== '' ? name : t('limits:names.other');
}

const BYTE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const;

/**
 * An amount of the limit `key`, as the user's language writes it; bytes in readable units, with at
 * most `digits` decimals.
 */
function amount(key: string, value: number, lang: string, digits = 1): string {
  if (key !== 'storage.bytes') return new Intl.NumberFormat(lang).format(value);
  let size = value;
  let unit = 0;
  while (size >= 1000 && unit < BYTE_UNITS.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return new Intl.NumberFormat(lang, {
    style: 'unit',
    unit: BYTE_UNITS[unit],
    unitDisplay: unit === 0 ? 'long' : 'short',
    maximumFractionDigits: digits,
  }).format(size);
}

/**
 * Used and allowed of the limit `key`. Rounded, two different amounts of bytes can read the same
 * ("1.1 GB of 1.1 GB, nearly full"): they get as many decimals as tell them apart.
 */
function figures(key: string, used: number | null, limit: number | null, lang: string) {
  const text = (value: number, digits: number) => amount(key, value, lang, digits);
  let digits = 1;
  if (used !== null && limit !== null && used !== limit) {
    while (digits < 12 && text(used, digits) === text(limit, digits)) digits += 1;
  }
  const of = (value: number | null) =>
    value === null ? null : { value, text: text(value, digits) };
  return { used: of(used), limit: of(limit) };
}

/** `near` from 80 % of the limit, `over` from 100 %. Nothing used of nothing allowed is neither. */
function toneOf(used: number, limit: number): MeterTone {
  if (used === 0) return 'normal';
  if (used >= limit) return 'over';
  return used >= limit * 0.8 ? 'near' : 'normal';
}

function valueKey(used: number, limit: number): string {
  if (used > limit) return 'usage.valueOver';
  if (used === limit && used > 0) return 'usage.valueFull';
  return toneOf(used, limit) === 'near' ? 'usage.valueNear' : 'usage.value';
}

/** A speed limit: of a minute, or of the work at one moment. */
const isSpeed = (item: Item) => item.period === 'minute' || item.key === 'db.concurrent';

/** One amount: used against its allowance, or what is known of it. */
function Amount({
  id,
  name,
  used,
  limit,
  note,
  people = [],
}: {
  id: string;
  name: string;
  used: { value: number; text: string } | null;
  limit: { value: number; text: string } | null;
  note: string;
  people?: Item['people'];
}) {
  const { t, i18n } = useTranslation('limits');
  return (
    <Card data-limit={id} className="gap-0 py-4">
      <CardContent className="flex flex-col gap-2 px-4">
        {used && limit ? (
          <Meter
            label={name}
            value={used.value}
            max={limit.value}
            tone={toneOf(used.value, limit.value)}
            valueText={t(valueKey(used.value, limit.value), {
              used: used.text,
              limit: limit.text,
            })}
          />
        ) : (
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
            <span className="font-medium">{name}</span>
            <span className="text-muted-foreground tabular-nums">
              {used
                ? t('usage.noLimit', { used: used.text })
                : limit
                  ? t('usage.notMeasuredOf', { limit: limit.text })
                  : t('usage.notMeasured')}
            </span>
          </div>
        )}
        <p className="m-0 text-xs text-muted-foreground">{note}</p>
        {people.length > 0 ? (
          <div className="text-xs">
            <p className="m-0 text-muted-foreground">{t('usage.people')}</p>
            <ul aria-label={t('usage.people')} className="m-0 list-none p-0">
              {people.map((person, i) => (
                // Two people can have one name; the order is the answer's own.
                // biome-ignore lint/suspicious/noArrayIndexKey: the list is never edited
                <li key={i} className="flex justify-between gap-3">
                  <bdi className="min-w-0 break-words">
                    {person.name || t('usage.formerPerson')}
                  </bdi>
                  <span className="tabular-nums">{amount(id, person.used, i18n.language)}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function UsagePage() {
  const { t, i18n } = useTranslation('limits');
  // The shell's page runtime has a query client of its own: `me` and the figures are read from the
  // app's client, where the sign-in check and the route's loader put them (an error the loader met
  // is drawn as it is), so a page opened by its address shows them, or the refusal, at once.
  const me = useQuery(meQuery(), queryClient);
  const allowed = me.data?.grants.manageMembers === true;
  const once = { enabled: allowed, refetchOnMount: false, retryOnMount: false } as const;
  const limits = useQuery({ ...limitsQuery(), ...once }, queryClient);
  const billing = useQuery({ ...billingStatusQuery(), ...once }, queryClient);

  const failed = limits.isError || billing.isError;
  const ready = !failed && limits.data !== undefined && billing.data !== undefined;
  // "Try again" leaves the page while it loads: the focus goes back to it when it fails again,
  // and to the page's heading when the figures are there. A focus the user has moved elsewhere
  // meanwhile stays where it is.
  const retried = useRef(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!retried.current) return;
    const active = document.activeElement;
    const lost = !active?.isConnected || active === document.body;
    if (failed) {
      if (lost) retryButton.current?.focus();
    } else if (ready) {
      retried.current = false;
      if (lost) document.getElementById('usage-title')?.focus();
    }
  }, [failed, ready]);

  if (me.data && !allowed) return <Refused />;

  const lang = i18n.language;
  const retry = () => {
    retried.current = true;
    if (limits.isError) void limits.refetch();
    if (billing.isError) void billing.refetch();
  };
  const enforced = limits.data?.mode === 'enforce';
  const noteOf = (item: Item) => {
    const period =
      item.period === 'month'
        ? t('usage.periodMonth')
        : item.period === 'day'
          ? t('usage.periodDay')
          : t('usage.periodNow');
    // Refused in both modes: each question costs money.
    if (item.period === 'day') {
      return t('usage.noteEnforced', { period, rule: t('usage.enforce.day') });
    }
    // Such use is not refused: it goes on the bill, whatever the mode is.
    if (item.billedBeyond && item.limit !== null) {
      return t('usage.noteEnforced', { period, rule: t('usage.billedBeyond') });
    }
    return enforced && item.limit !== null
      ? t('usage.noteEnforced', { period, rule: t(`usage.enforce.${item.period}`) })
      : period;
  };
  const amounts = limits.data?.items.filter((item) => !isSpeed(item)) ?? [];
  const speed = limits.data?.items.filter(isSpeed) ?? [];

  return (
    <PlanPage page="usage" intro={t('usage.intro')}>
      {failed ? (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-2">
            {t('usage.loadFailed')}
            <Button ref={retryButton} type="button" variant="outline" onClick={retry}>
              {t('usage.retry')}
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {!failed && !ready ? (
        <p role="status" className="text-sm text-muted-foreground">
          {t('usage.loading')}
        </p>
      ) : null}
      {ready ? (
        <>
          {limits.data.mode === 'observe' ? (
            <p data-slot="usage-mode" className="m-0 text-sm">
              {t('usage.observe')}
            </p>
          ) : null}
          <div className="flex flex-col gap-3">
            <h2 className="m-0 text-base font-bold">{t('usage.allowances')}</h2>
            {amounts.length === 0 ? (
              <p className="m-0 text-sm text-muted-foreground">{t('usage.empty')}</p>
            ) : null}
            <div className="grid gap-4 md:grid-cols-2">
              <Amount
                id="seats"
                name={t('usage.seats')}
                {...figures('seats', billing.data.seats.used, billing.data.seats.limit, lang)}
                // Seats are refused in both modes, so the card says it itself.
                note={
                  billing.data.seats.limit === null
                    ? t('usage.seatsHelp')
                    : t('usage.seatsHelpLimited')
                }
              />
              {amounts.map((item) => (
                <Amount
                  key={item.key}
                  id={item.key}
                  name={limitName(t, item.key)}
                  {...figures(item.key, item.used, item.limit, lang)}
                  note={noteOf(item)}
                  people={item.people}
                />
              ))}
            </div>
          </div>
          {speed.length > 0 ? (
            <div className="flex flex-col gap-3">
              <h2 className="m-0 text-base font-bold">{t('usage.speed')}</h2>
              <Table aria-label={t('usage.speed')} className="text-xs">
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('usage.limit')}</TableHead>
                    <TableHead className="text-end">{t('usage.used')}</TableHead>
                    <TableHead className="text-end">{t('usage.allowed')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {speed.map((item) => (
                    <TableRow key={item.key} data-limit={item.key}>
                      <TableCell className="whitespace-normal">
                        {limitName(t, item.key)}
                        {enforced && item.limit !== null ? (
                          <span className="block text-muted-foreground">
                            {t(`usage.enforce.${item.period}`)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {item.used === null
                          ? t('usage.notMeasured')
                          : amount(item.key, item.used, lang)}
                      </TableCell>
                      <TableCell className="text-end tabular-nums">
                        {item.limit === null ? t('usage.none') : amount(item.key, item.limit, lang)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </>
      ) : null}
    </PlanPage>
  );
}
